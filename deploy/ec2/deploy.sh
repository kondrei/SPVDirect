#!/usr/bin/env bash
# Usage: sudo /opt/spvdirect/deploy.sh <tag>
set -euo pipefail
cd /opt/spvdirect
TAG="${1:?usage: deploy.sh <tag>}"
REGION=eu-central-1
REGISTRY=351440894063.dkr.ecr.$REGION.amazonaws.com
DOMAIN=borsa.ro   

aws ecr get-login-password --region "$REGION" \
  | docker login --username AWS --password-stdin "$REGISTRY"

# App config from Parameter Store into a root-only env file
umask 077
aws ssm get-parameters-by-path --region "$REGION" \
  --path /spvdirect/prod --with-decryption \
  --query 'Parameters[].[Name,Value]' --output text \
  | awk -F'\t' '{ n = $1; sub(/.*\//, "", n); print n "=" $2 }' > app.env.new
mv app.env.new app.env

# Which images Compose should run
cat > .env <<EOF
API_IMAGE=$REGISTRY/spvdirect-api:$TAG
WEB_IMAGE=$REGISTRY/spvdirect-web:$TAG
DOMAIN=$DOMAIN
EOF

docker compose pull
docker compose run --rm --no-deps api \
  npx typeorm migration:run -d dist/database/data-source.js
docker compose up -d --remove-orphans
docker image prune -af --filter "until=168h"
echo "$TAG" > deployed-tag