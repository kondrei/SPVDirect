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
import {
  DEFAULT_UPCOMING_DAYS,
  FISCAL_CALENDAR_DEFAULT_LIMIT,
  FISCAL_CALENDAR_DEFAULT_PAGE,
  FISCAL_CALENDAR_HORIZON_MONTHS,
} from '../dto/fiscal-calendar.constants.js';
import type { FiscalCalendarQueryDto } from '../dto/fiscal-calendar.dto.js';
import {
  FiscalMatchStatus,
  FiscalObligationCode,
} from '../dto/fiscal-calendar.enums.js';
import type {
  FiscalCalendarCompanyMatch,
  FiscalCalendarDeadlineItem,
  FiscalCalendarResponse,
  UpcomingDeadlinesResponse,
} from '../dto/fiscal-calendar.types.js';
import {
  addDaysIso,
  addMonthsIso,
  formatRoDate,
  todayInBucharest,
} from '../helpers/romanian-holidays.js';
import { AccountantNotificationSettingsRepository } from '../repositories/accountant-notification-settings.repository.js';
import { CompanyObligationCompletionRepository } from '../repositories/company-obligation-completion.repository.js';
import { FiscalEligibilityService } from './fiscal-eligibility.service.js';

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function deadlineMatchesSearch(
  item: FiscalCalendarDeadlineItem,
  needle: string,
): boolean {
  const fields = [
    item.formCode,
    item.title,
    item.obligationCode,
    item.taxpayerCategory,
    item.legalBasis,
    item.dueDate,
    formatRoDate(item.dueDate),
  ];
  return fields.some((field) => normalizeSearchText(field).includes(needle));
}

function companyMatchesSearch(
  company: FiscalCalendarCompanyMatch,
  needle: string,
  cuiNeedle: string,
): boolean {
  if (normalizeSearchText(company.companyName).includes(needle)) {
    return true;
  }
  const normalizedCui = normalizeSearchText(company.cui);
  return (
    normalizedCui.includes(needle) ||
    `ro${normalizedCui}`.includes(needle) ||
    (cuiNeedle.length > 0 && normalizedCui.includes(cuiNeedle))
  );
}

function filterDeadlines(
  deadlines: FiscalCalendarDeadlineItem[],
  rawSearch: string | undefined,
  totalCompanies: number,
  hasCompanyOrStatusFilter: boolean,
): FiscalCalendarDeadlineItem[] {
  const needle = rawSearch ? normalizeSearchText(rawSearch) : '';
  const showEmptyPortfolioPreview =
    !hasCompanyOrStatusFilter && totalCompanies === 0;

  if (!needle) {
    return deadlines.filter(
      (item) => item.companies.length > 0 || showEmptyPortfolioPreview,
    );
  }

  const cuiNeedle = needle.replace(/^ro\s*/, '').replaceAll(/\s+/g, '');
  const filtered: FiscalCalendarDeadlineItem[] = [];

  for (const item of deadlines) {
    if (item.companies.length === 0) {
      if (showEmptyPortfolioPreview && deadlineMatchesSearch(item, needle)) {
        filtered.push(item);
      }
      continue;
    }

    if (deadlineMatchesSearch(item, needle)) {
      filtered.push(item);
      continue;
    }

    const matchingCompanies = item.companies.filter((company) =>
      companyMatchesSearch(company, needle, cuiNeedle),
    );
    if (matchingCompanies.length === 0) {
      continue;
    }

    const completedCount = matchingCompanies.filter((c) => c.completed).length;
    filtered.push({
      ...item,
      companies: matchingCompanies,
      pendingCount: matchingCompanies.length - completedCount,
      completedCount,
    });
  }

  return filtered;
}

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

  async getCalendar(
    accountantId: number,
    query: FiscalCalendarQueryDto,
    now = new Date(),
  ): Promise<FiscalCalendarResponse> {
    if (query.companyId) {
      await this.companiesService.get(accountantId, query.companyId);
    }

    const fromDate = todayInBucharest(now);
    const toDate = addMonthsIso(fromDate, FISCAL_CALENDAR_HORIZON_MONTHS);
    const page = query.page ?? FISCAL_CALENDAR_DEFAULT_PAGE;
    const limit = query.limit ?? FISCAL_CALENDAR_DEFAULT_LIMIT;

    const [materialized, settings] = await Promise.all([
      this.fiscalEligibilityService.deadlinesInDateRange(fromDate, toDate),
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

    const filtered = filterDeadlines(
      evaluated.deadlines,
      query.search,
      evaluated.totalCompanies,
      Boolean(query.companyId || query.status),
    );
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const currentPage = Math.min(page, totalPages);
    const start = (currentPage - 1) * limit;
    const deadlines = filtered.slice(start, start + limit);

    return {
      fromDate,
      toDate,
      page: currentPage,
      limit,
      total,
      totalPages,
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
