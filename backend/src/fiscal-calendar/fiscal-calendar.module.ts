import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ApiLogsModule } from '../api-logs/api-logs.module.js';
import { CompaniesModule } from '../companies/companies.module.js';
import { CompanyFiscalProfilesController } from './controllers/company-fiscal-profiles.controller.js';
import { FiscalCalendarController } from './controllers/fiscal-calendar.controller.js';
import { NotificationSettingsController } from './controllers/notification-settings.controller.js';
import { FiscalCalendarNotifyJob } from './jobs/fiscal-calendar-notify.job.js';
import { FiscalCalendarSyncJob } from './jobs/fiscal-calendar-sync.job.js';
import { AnafCalendarSyncService } from './services/anaf-calendar-sync.service.js';
import { AnafFiscalEnrichmentService } from './services/anaf-fiscal-enrichment.service.js';
import { CompanyFiscalProfileService } from './services/company-fiscal-profile.service.js';
import { FiscalCalendarService } from './services/fiscal-calendar.service.js';
import { FiscalEligibilityService } from './services/fiscal-eligibility.service.js';
import { FiscalNotificationDispatchService } from './services/fiscal-notification-dispatch.service.js';
import { NotificationSettingsService } from './services/notification-settings.service.js';

@Module({
  imports: [HttpModule, ApiLogsModule, CompaniesModule],
  controllers: [
    FiscalCalendarController,
    CompanyFiscalProfilesController,
    NotificationSettingsController,
  ],
  providers: [
    AnafCalendarSyncService,
    AnafFiscalEnrichmentService,
    CompanyFiscalProfileService,
    FiscalCalendarService,
    FiscalEligibilityService,
    FiscalNotificationDispatchService,
    NotificationSettingsService,
    FiscalCalendarNotifyJob,
    FiscalCalendarSyncJob,
  ],
  exports: [
    CompanyFiscalProfileService,
    FiscalCalendarService,
    FiscalEligibilityService,
    NotificationSettingsService,
  ],
})
export class FiscalCalendarModule {}
