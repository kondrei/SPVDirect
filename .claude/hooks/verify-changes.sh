#!/usr/bin/env bash
# Thin wrapper delegating to the cross-vendor verification script.
set -euo pipefail
root="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
exec node "$root/scripts/verify-changes.mjs" --mode=claude
