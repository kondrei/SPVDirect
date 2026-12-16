import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Accountant } from '../accountants/accountant.entity.js';
import { AccountantRepository } from '../accountants/repositories/accountant.repository.js';
import { AnafConnection } from '../anaf/anaf-connection.entity.js';
import { AuthorizationLink } from '../anaf/authorization-links/authorization-link.entity.js';
import { AuthorizationLinkRepository } from '../anaf/authorization-links/repositories/authorization-link.repository.js';
import { AnafConnectionRepository } from '../anaf/repositories/anaf-connection.repository.js';
import { SpvMessageRepository } from '../anaf/spv/repositories/spv-message.repository.js';
import { SpvMessage } from '../anaf/spv/spv-message.entity.js';
import { ApiLog } from '../api-logs/api-log.entity.js';
import { ApiLogRepository } from '../api-logs/repositories/api-log.repository.js';
import { AccountantMfa } from '../auth/accountant-mfa.entity.js';
import { BannedEmail } from '../auth/banned-email.entity.js';
import { AccountantMfaRepository } from '../auth/repositories/accountant-mfa.repository.js';
import { BannedEmailRepository } from '../auth/repositories/banned-email.repository.js';
import { Company } from '../companies/company.entity.js';
import { CompanyRepository } from '../companies/repositories/company.repository.js';
import { EfacturaInvoice } from '../efactura/efactura-invoice.entity.js';
import { EfacturaUpload } from '../efactura/efactura-upload.entity.js';
import { EfacturaInvoiceRepository } from '../efactura/repositories/efactura-invoice.repository.js';
import { EfacturaUploadRepository } from '../efactura/repositories/efactura-upload.repository.js';
import { AccountantNotificationSettings } from '../fiscal-calendar/accountant-notification-settings.entity.js';
import { CompanyFiscalProfile } from '../fiscal-calendar/company-fiscal-profile.entity.js';
import { CompanyObligationCompletion } from '../fiscal-calendar/company-obligation-completion.entity.js';
import { FiscalCalendarOverride } from '../fiscal-calendar/fiscal-calendar-override.entity.js';
import { FiscalNotificationDelivery } from '../fiscal-calendar/fiscal-notification-delivery.entity.js';
import { AccountantNotificationSettingsRepository } from '../fiscal-calendar/repositories/accountant-notification-settings.repository.js';
import { CompanyFiscalProfileRepository } from '../fiscal-calendar/repositories/company-fiscal-profile.repository.js';
import { CompanyObligationCompletionRepository } from '../fiscal-calendar/repositories/company-obligation-completion.repository.js';
import { FiscalCalendarOverrideRepository } from '../fiscal-calendar/repositories/fiscal-calendar-override.repository.js';
import { FiscalNotificationDeliveryRepository } from '../fiscal-calendar/repositories/fiscal-notification-delivery.repository.js';
import { Invoice } from '../invoices/invoice.entity.js';
import { InvoiceRepository } from '../invoices/repositories/invoice.repository.js';
import { LawAdvisorMessage } from '../law-advisor/law-advisor-message.entity.js';
import { LawAdvisorSession } from '../law-advisor/law-advisor-session.entity.js';
import { LawChunk } from '../law-advisor/law-chunk.entity.js';
import { LawDocument } from '../law-advisor/law-document.entity.js';
import { LawIngestionRun } from '../law-advisor/law-ingestion-run.entity.js';
import { LawAdvisorMessageRepository } from '../law-advisor/repositories/law-advisor-message.repository.js';
import { LawAdvisorSessionRepository } from '../law-advisor/repositories/law-advisor-session.repository.js';
import { LawChunkRepository } from '../law-advisor/repositories/law-chunk.repository.js';
import { LawDocumentRepository } from '../law-advisor/repositories/law-document.repository.js';
import { LawIngestionRunRepository } from '../law-advisor/repositories/law-ingestion-run.repository.js';
import { AdvisoryLockRepository } from './repositories/advisory-lock.repository.js';

const REPOSITORIES = [
  AccountantRepository,
  AccountantMfaRepository,
  AccountantNotificationSettingsRepository,
  AnafConnectionRepository,
  AuthorizationLinkRepository,
  SpvMessageRepository,
  ApiLogRepository,
  BannedEmailRepository,
  CompanyRepository,
  CompanyFiscalProfileRepository,
  CompanyObligationCompletionRepository,
  EfacturaInvoiceRepository,
  EfacturaUploadRepository,
  FiscalCalendarOverrideRepository,
  FiscalNotificationDeliveryRepository,
  InvoiceRepository,
  LawAdvisorMessageRepository,
  LawAdvisorSessionRepository,
  LawDocumentRepository,
  LawChunkRepository,
  LawIngestionRunRepository,
  AdvisoryLockRepository,
];

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Accountant,
      AccountantMfa,
      AccountantNotificationSettings,
      AnafConnection,
      AuthorizationLink,
      SpvMessage,
      ApiLog,
      BannedEmail,
      Company,
      CompanyFiscalProfile,
      CompanyObligationCompletion,
      EfacturaInvoice,
      EfacturaUpload,
      FiscalCalendarOverride,
      FiscalNotificationDelivery,
      Invoice,
      LawAdvisorMessage,
      LawAdvisorSession,
      LawDocument,
      LawChunk,
      LawIngestionRun,
    ]),
  ],
  providers: REPOSITORIES,
  exports: REPOSITORIES,
})
export class RepositoriesModule {}
