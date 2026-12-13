import Joi from 'joi';
import { NodeEnv, FileStorage, LogLevel } from './dto/env.enums.js';
import { AnafEnvironment } from '../anaf/dto/anaf.enums.js';
import {
  DEFAULT_ANAF_COD_FISCAL_URL,
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  DEFAULT_GEMINI_MODEL,
} from '../law-advisor/dto/law-advisor.constants.js';
import {
  EmbeddingProviderName,
  LlmProvider,
} from '../law-advisor/dto/law-advisor.enums.js';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid(...Object.values(NodeEnv))
    .default(NodeEnv.Development),
  PORT: Joi.number().port().default(3000),
  LOG_LEVEL: Joi.string()
    .valid(...Object.values(LogLevel))
    .default(LogLevel.Info),
  API_URL: Joi.string().uri().pattern(/[^/]$/, 'no trailing slash').required(),
  FRONTEND_URL: Joi.string()
    .uri()
    .pattern(/[^/]$/, 'no trailing slash')
    .required(),

  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required(),
  DATABASE_SSL: Joi.boolean().default(true),
  DB_SLOW_QUERY_MS: Joi.number().integer().min(0).default(1000),

  JWT_SECRET: Joi.string().min(32).required(),
  TOKEN_ENCRYPTION_KEY: Joi.string().base64().required(),

  ANAF_CLIENT_ID: Joi.string().required(),
  ANAF_CLIENT_SECRET: Joi.string().required(),
  ANAF_REDIRECT_URI: Joi.string().uri().required(),
  ANAF_AUTH_ENDPOINT: Joi.string()
    .uri()
    .default('https://logincert.anaf.ro/anaf-oauth2/v1/authorize'),
  ANAF_TOKEN_ENDPOINT: Joi.string()
    .uri()
    .default('https://logincert.anaf.ro/anaf-oauth2/v1/token'),
  ANAF_REVOKE_ENDPOINT: Joi.string()
    .uri()
    .default('https://logincert.anaf.ro/anaf-oauth2/v1/revoke'),
  ANAF_API_ENDPOINT: Joi.string().uri().default('https://api.anaf.ro'),
  ANAF_ENV: Joi.string()
    .valid(...Object.values(AnafEnvironment))
    .default(AnafEnvironment.Test),
  ANAF_SPV_ENDPOINT: Joi.string()
    .uri()
    .default('https://webserviced.anaf.ro/SPVWS2/rest'),
  ANAF_TVA_ENDPOINT: Joi.string()
    .uri()
    .default('https://webservicesp.anaf.ro/api/PlatitorTvaRest/v9/tva'),
  ANAF_EFACTURA_VALIDATE_ENDPOINT: Joi.string()
    .uri()
    .default('https://webservicesp.anaf.ro/prod/FCTEL/rest'),
  ANAF_REG_AGRIC_ENDPOINT: Joi.string()
    .uri()
    .default('https://webservicesp.anaf.ro/RegAgric/api/v2/ws/agric'),
  ANAF_REG_CULT_ENDPOINT: Joi.string()
    .uri()
    .default('https://webservicesp.anaf.ro/RegCult/api/v2/ws/cult'),
  ANAF_BILANT_ENDPOINT: Joi.string()
    .uri()
    .default('https://webservicesp.anaf.ro/bilant'),
  ANAF_CALENDAR_BASE_URL: Joi.string()
    .uri()
    .pattern(/[^/]$/, 'no trailing slash')
    .default(
      'https://static.anaf.ro/static/10/Anaf/AsistentaContribuabili_r/Calendar',
    ),
  SPV_STORAGE: Joi.string()
    .valid(...Object.values(FileStorage))
    .default(FileStorage.Database),
  SUPABASE_URL: Joi.string().uri().empty(''),
  SUPABASE_SERVICE_KEY: Joi.string().empty(''),
  SUPABASE_SPV_BUCKET: Joi.string()
    .pattern(/^[a-z0-9][a-z0-9-]{1,62}$/)
    .default('spv-messages'),
  SUPABASE_INVOICE_BUCKET: Joi.string()
    .pattern(/^[a-z0-9][a-z0-9-]{1,62}$/)
    .default('invoices'),
  EFACTURA_STORAGE: Joi.string()
    .valid(...Object.values(FileStorage))
    .default(FileStorage.Database),
  SUPABASE_EFACTURA_BUCKET: Joi.string()
    .pattern(/^[a-z0-9][a-z0-9-]{1,62}$/)
    .default('efactura'),
  EFACTURA_ARCHIVE_SYNC: Joi.boolean().default(false),
  DATA_GOV_RO_API_URL: Joi.string()
    .uri()
    .default('https://data.gov.ro/api/3/action'),

  LAW_ADVISOR_LLM_PROVIDER: Joi.string()
    .valid(...Object.values(LlmProvider))
    .default(LlmProvider.Gemini),
  LAW_ADVISOR_EMBEDDING_PROVIDER: Joi.string()
    .valid(...Object.values(EmbeddingProviderName))
    .default(EmbeddingProviderName.Gemini),
  LAW_ADVISOR_WEB_SEARCH_ENABLED: Joi.boolean().default(false),
  GEMINI_API_KEY: Joi.string().empty(''),
  GEMINI_MODEL: Joi.string().default(DEFAULT_GEMINI_MODEL),
  GEMINI_EMBEDDING_MODEL: Joi.string().default(DEFAULT_GEMINI_EMBEDDING_MODEL),
  ANAF_COD_FISCAL_URL: Joi.string()
    .uri()
    .default(DEFAULT_ANAF_COD_FISCAL_URL),
  FISCAL_NOTIFICATIONS_ENABLED: Joi.boolean().default(false),
  FISCAL_CALENDAR_SYNC_ENABLED: Joi.boolean().default(false),
  AWS_SNS_REGION: Joi.string()
    .pattern(/^[a-z]{2}-[a-z-]+-\d$/)
    .default('eu-central-1'),
  AWS_SNS_TOPIC_ARN: Joi.string()
    .pattern(/^arn:aws[a-z-]*:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]{1,256}$/)
    .empty(''),
  AWS_ACCESS_KEY_ID: Joi.string().empty(''),
  AWS_SECRET_ACCESS_KEY: Joi.string().empty(''),

  RECAPTCHA_SECRET_KEY: Joi.string().required(),
  RECAPTCHA_MIN_SCORE: Joi.number().min(0).max(1).default(0.5),
  RECAPTCHA_VERIFY_URL: Joi.string()
    .uri()
    .default('https://www.google.com/recaptcha/api/siteverify'),

  ADMIN_EMAIL: Joi.string().email().required(),
  MAIL_FROM: Joi.string().required(),
  SMTP_HOST: Joi.string().hostname().required(),
  SMTP_PORT: Joi.number().port().default(587),
  SMTP_SECURE: Joi.boolean().default(false),
  SMTP_USER: Joi.string().allow(''),
  SMTP_PASS: Joi.string().allow(''),

  HTTPS_KEY_FILE: Joi.string(),
  HTTPS_CERT_FILE: Joi.string(),
})
  .and('HTTPS_KEY_FILE', 'HTTPS_CERT_FILE')
  .and('AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY')
  .custom((env: Record<string, unknown>, helpers) => {
    const callback = `${String(env.API_URL)}/anaf/callback`;
    if (env.ANAF_REDIRECT_URI === callback) return env;
    return helpers.message({
      custom: `"ANAF_REDIRECT_URI" must be ${callback}, on the API_URL host, so the OAuth state cookie reaches the callback`,
    });
  })
  .custom((env: Record<string, unknown>, helpers) => {
    const mode = ['SPV_STORAGE', 'EFACTURA_STORAGE'].find(
      (name) => env[name] === FileStorage.Supabase,
    );
    if (!mode) return env;
    for (const key of ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY']) {
      if (!env[key]) {
        return helpers.message({
          custom: `"${key}" is required when ${mode} is supabase`,
        });
      }
    }
    return env;
  })
  .custom((env: Record<string, unknown>, helpers) => {
    if (env.FISCAL_NOTIFICATIONS_ENABLED !== true || env.AWS_SNS_TOPIC_ARN) {
      return env;
    }
    return helpers.message({
      custom:
        '"AWS_SNS_TOPIC_ARN" is required when FISCAL_NOTIFICATIONS_ENABLED is true',
    });
  });

export interface Env {
  NODE_ENV: NodeEnv;
  PORT: number;
  LOG_LEVEL: LogLevel;
  API_URL: string;
  FRONTEND_URL: string;
  DATABASE_URL: string;
  DATABASE_SSL: boolean;
  DB_SLOW_QUERY_MS: number;
  JWT_SECRET: string;
  TOKEN_ENCRYPTION_KEY: string;
  ANAF_CLIENT_ID: string;
  ANAF_CLIENT_SECRET: string;
  ANAF_REDIRECT_URI: string;
  ANAF_AUTH_ENDPOINT: string;
  ANAF_TOKEN_ENDPOINT: string;
  ANAF_REVOKE_ENDPOINT: string;
  ANAF_API_ENDPOINT: string;
  ANAF_ENV: AnafEnvironment;
  ANAF_SPV_ENDPOINT: string;
  ANAF_TVA_ENDPOINT: string;
  ANAF_EFACTURA_VALIDATE_ENDPOINT: string;
  ANAF_REG_AGRIC_ENDPOINT: string;
  ANAF_REG_CULT_ENDPOINT: string;
  ANAF_BILANT_ENDPOINT: string;
  ANAF_CALENDAR_BASE_URL: string;
  SPV_STORAGE: FileStorage;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_KEY?: string;
  SUPABASE_SPV_BUCKET: string;
  SUPABASE_INVOICE_BUCKET: string;
  EFACTURA_STORAGE: FileStorage;
  SUPABASE_EFACTURA_BUCKET: string;
  EFACTURA_ARCHIVE_SYNC: boolean;
  DATA_GOV_RO_API_URL: string;
  LAW_ADVISOR_LLM_PROVIDER: LlmProvider;
  LAW_ADVISOR_EMBEDDING_PROVIDER: EmbeddingProviderName;
  LAW_ADVISOR_WEB_SEARCH_ENABLED: boolean;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL: string;
  GEMINI_EMBEDDING_MODEL: string;
  ANAF_COD_FISCAL_URL: string;
  FISCAL_NOTIFICATIONS_ENABLED: boolean;
  FISCAL_CALENDAR_SYNC_ENABLED: boolean;
  AWS_SNS_REGION: string;
  AWS_SNS_TOPIC_ARN?: string;
  AWS_ACCESS_KEY_ID?: string;
  AWS_SECRET_ACCESS_KEY?: string;
  RECAPTCHA_SECRET_KEY: string;
  RECAPTCHA_MIN_SCORE: number;
  RECAPTCHA_VERIFY_URL: string;
  ADMIN_EMAIL: string;
  MAIL_FROM: string;
  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_SECURE: boolean;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  HTTPS_KEY_FILE?: string;
  HTTPS_CERT_FILE?: string;
}
