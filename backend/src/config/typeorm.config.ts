import type { DataSourceOptions } from 'typeorm';
import { Accountant } from '../accountants/accountant.entity.js';
import { AccountantMfa } from '../auth/accountant-mfa.entity.js';
import { AnafConnection } from '../anaf/anaf-connection.entity.js';
import { AuthorizationLink } from '../anaf/authorization-links/authorization-link.entity.js';
import { SpvMessage } from '../anaf/spv/spv-message.entity.js';
import { ApiLog } from '../api-logs/api-log.entity.js';
import { SlowQueryLogger } from '../api-logs/slow-query-logger.js';
import { BannedEmail } from '../auth/banned-email.entity.js';
import { Company } from '../companies/company.entity.js';
import { EfacturaUpload } from '../efactura/efactura-upload.entity.js';
import { EfacturaInvoice } from '../efactura/efactura-invoice.entity.js';
import { AccountantNotificationSettings } from '../fiscal-calendar/accountant-notification-settings.entity.js';
import { CompanyFiscalProfile } from '../fiscal-calendar/company-fiscal-profile.entity.js';
import { CompanyObligationCompletion } from '../fiscal-calendar/company-obligation-completion.entity.js';
import { FiscalCalendarOverride } from '../fiscal-calendar/fiscal-calendar-override.entity.js';
import { FiscalNotificationDelivery } from '../fiscal-calendar/fiscal-notification-delivery.entity.js';
import { Invoice } from '../invoices/invoice.entity.js';
import { LawAdvisorMessage } from '../law-advisor/law-advisor-message.entity.js';
import { LawAdvisorSession } from '../law-advisor/law-advisor-session.entity.js';
import { LawChunk } from '../law-advisor/law-chunk.entity.js';
import { LawDocument } from '../law-advisor/law-document.entity.js';
import { LawIngestionRun } from '../law-advisor/law-ingestion-run.entity.js';
import { migrations } from '../database/migrations/index.js';

export const entities = [
  Accountant,
  AccountantMfa,
  AccountantNotificationSettings,
  AnafConnection,
  AuthorizationLink,
  ApiLog,
  BannedEmail,
  Company,
  CompanyFiscalProfile,
  CompanyObligationCompletion,
  EfacturaUpload,
  EfacturaInvoice,
  FiscalCalendarOverride,
  FiscalNotificationDelivery,
  Invoice,
  LawAdvisorMessage,
  LawAdvisorSession,
  LawChunk,
  LawDocument,
  LawIngestionRun,
  SpvMessage,
];

export function buildTypeOrmOptions(env: {
  DATABASE_URL: string;
  DATABASE_SSL: boolean | string;
  DB_SLOW_QUERY_MS?: number;
}): DataSourceOptions {
  const ssl = env.DATABASE_SSL === true || env.DATABASE_SSL === 'true';
  const slowQueryMs = env.DB_SLOW_QUERY_MS ?? 0;
  return {
    type: 'postgres',
    url: env.DATABASE_URL,
    ssl: ssl ? { rejectUnauthorized: false } : false,
    entities,
    migrations,
    synchronize: false,
    migrationsRun: false,
    ...(slowQueryMs > 0
      ? { maxQueryExecutionTime: slowQueryMs, logger: new SlowQueryLogger() }
      : {}),
  };
}
