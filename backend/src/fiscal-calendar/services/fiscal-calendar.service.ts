import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import {
  fiscalObligationCompleted,
  fiscalObligationReopened,
} from '../../api-logs/activity-entries.js';
import { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import { SnsSubscriptionStatus } from '../../common/dto/common.enums.js';
import { SnsNotificationService } from '../../common/sns/sns-notification.service.js';
import { lockLiveCompany } from '../../companies/company-lock.js';
import { CompanyRepository } from '../../companies/repositories/company.repository.js';
import { CompaniesService } from '../../companies/services/companies.service.js';
import { DEFAULT_UPCOMING_DAYS } from '../dto/fiscal-calendar.constants.js';
import type { FiscalCalendarQueryDto } from '../dto/fiscal-calendar.dto.js';
import {
  FiscalMatchStatus,
  FiscalObligationCode,
} from '../dto/fiscal-calendar.enums.js';
import type {
  FiscalCalendarResponse,
  UpcomingDeadlinesResponse,
} from '../dto/fiscal-calendar.types.js';
import {
  addDaysIso,
  currentMonthInBucharest,
  todayInBucharest,
} from '../helpers/romanian-holidays.js';
import { AccountantNotificationSettingsRepository } from '../repositories/accountant-notification-settings.repository.js';
import { CompanyObligationCompletionRepository } from '../repositories/company-obligation-completion.repository.js';
import { FiscalEligibilityService } from './fiscal-eligibility.service.js';

@Injectable()
export class FiscalCalendarService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly fiscalEligibilityService: FiscalEligibilityService,
    private readonly accountantNotificationSettingsRepository: AccountantNotificationSettingsRepository,
    private readonly companyObligationCompletionRepository: CompanyObligationCompletionRepository,
    private readonly companyRepository: CompanyRepository,
    private readonly companiesService: CompaniesService,
    private readonly snsNotificationService: SnsNotificationService,
    private readonly activityLogsService: ActivityLogsService,
  ) {}

  async getMonthCalendar(
    accountantId: number,
    query: FiscalCalendarQueryDto,
    now = new Date(),
  ): Promise<FiscalCalendarResponse> {
    if (query.companyId) {
      await this.companiesService.get(accountantId, query.companyId);
    }

    const current = currentMonthInBucharest(now);
    const year = query.year ?? current.year;
    const month = query.month ?? current.month;

    const [materialized, settings] = await Promise.all([
      this.fiscalEligibilityService.deadlinesForMonth(year, month),
      this.accountantNotificationSettingsRepository.findByAccountantId(
        accountantId,
      ),
    ]);

    const autoNotifyUnconfirmedCompanies =
      settings?.autoNotifyUnconfirmedCompanies ?? false;

    const evaluated = await this.fiscalEligibilityService.evaluateDeadlines(
      accountantId,
      materialized,
      autoNotifyUnconfirmedCompanies,
      { companyId: query.companyId, status: query.status },
    );

    const hasFilters = Boolean(query.companyId || query.status);
    const deadlines = evaluated.deadlines.filter(
      (item) =>
        item.companies.length > 0 ||
        (!hasFilters && evaluated.totalCompanies === 0),
    );

    return {
      year,
      month,
      totalCompanies: evaluated.totalCompanies,
      unconfirmedCompanies: evaluated.unconfirmedCompanies,
      autoNotifyUnconfirmedCompanies,
      deadlines,
    };
  }

  async getUpcoming(
    accountantId: number,
    days = DEFAULT_UPCOMING_DAYS,
    now = new Date(),
  ): Promise<UpcomingDeadlinesResponse> {
    const fromDate = todayInBucharest(now);
    const toDate = addDaysIso(fromDate, days);

    const [materialized, settings] = await Promise.all([
      this.fiscalEligibilityService.deadlinesInDateRange(fromDate, toDate),
      this.accountantNotificationSettingsRepository.findByAccountantId(
        accountantId,
      ),
    ]);

    const autoNotifyUnconfirmedCompanies =
      settings?.autoNotifyUnconfirmedCompanies ?? false;
    const snsEmailEnabled = settings?.snsEmailEnabled ?? false;

    const [evaluated, snsStatus] = await Promise.all([
      this.fiscalEligibilityService.evaluateDeadlines(
        accountantId,
        materialized,
        autoNotifyUnconfirmedCompanies,
        { status: FiscalMatchStatus.Pending },
      ),
      snsEmailEnabled
        ? this.snsNotificationService
            .getSubscriptionStatus(accountantId, settings?.snsSubscriptionArn)
            .catch(() => SnsSubscriptionStatus.PendingConfirmation)
        : Promise.resolve(SnsSubscriptionStatus.NotSubscribed),
    ]);

    const deadlines = evaluated.deadlines.filter((item) => item.pendingCount > 0);
    const totalPendingObligations = deadlines.reduce(
      (sum, item) => sum + item.pendingCount,
      0,
    );

    return {
      fromDate,
      toDate,
      totalPendingObligations,
      unconfirmedCompanies: evaluated.unconfirmedCompanies,
      autoNotifyUnconfirmedCompanies,
      snsEmailEnabled,
      snsStatus,
      deadlines,
    };
  }

  async markCompleted(
    accountantId: number,
    obligationCode: FiscalObligationCode,
    dueDate: string,
    companyId: number,
  ): Promise<void> {
    const company = await this.companiesService.get(accountantId, companyId);
    await this.dataSource.transaction(async (manager) => {
      await lockLiveCompany(
        this.companyRepository,
        manager,
        accountantId,
        company.id,
      );
      await this.companyObligationCompletionRepository.markCompleted(
        company.id,
        obligationCode,
        dueDate,
        new Date(),
        manager,
      );
    });
    await this.activityLogsService.record(
      accountantId,
      fiscalObligationCompleted(company, obligationCode, dueDate),
    );
  }

  async unmarkCompleted(
    accountantId: number,
    obligationCode: FiscalObligationCode,
    dueDate: string,
    companyId: number,
  ): Promise<void> {
    const company = await this.companiesService.get(accountantId, companyId);
    const removed =
      await this.companyObligationCompletionRepository.removeCompleted(
        company.id,
        obligationCode,
        dueDate,
      );
    if (removed) {
      await this.activityLogsService.record(
        accountantId,
        fiscalObligationReopened(company, obligationCode, dueDate),
      );
    }
  }
}
