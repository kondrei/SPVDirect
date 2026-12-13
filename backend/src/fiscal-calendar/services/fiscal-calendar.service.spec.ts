import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import { ActivityAction } from '../../api-logs/dto/api-log.enums.js';
import { SnsSubscriptionStatus } from '../../common/dto/common.enums.js';
import type { SnsNotificationService } from '../../common/sns/sns-notification.service.js';
import type { CompanyRepository } from '../../companies/repositories/company.repository.js';
import type { CompaniesService } from '../../companies/services/companies.service.js';
import { fakeActivityLogs } from '../../testing/activity-logs.js';
import {
  FiscalMatchStatus,
  FiscalObligationCode,
  FiscalObligationRecurrence,
  FiscalProfileSource,
} from '../dto/fiscal-calendar.enums.js';
import type { FiscalCalendarDeadlineItem } from '../dto/fiscal-calendar.types.js';
import type { AccountantNotificationSettingsRepository } from '../repositories/accountant-notification-settings.repository.js';
import type { CompanyObligationCompletionRepository } from '../repositories/company-obligation-completion.repository.js';
import { FiscalCalendarService } from './fiscal-calendar.service.js';
import type { FiscalEligibilityService } from './fiscal-eligibility.service.js';

function makeDeadlineItem(
  overrides: Partial<FiscalCalendarDeadlineItem> = {},
): FiscalCalendarDeadlineItem {
  return {
    obligationCode: FiscalObligationCode.D300Monthly,
    formCode: 'Formularul 300',
    title: 'Decont de taxă pe valoarea adăugată (lunar)',
    taxpayerCategory: 'Plătitori de TVA',
    legalBasis: 'Art. 323 Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Monthly,
    dueDate: '2026-03-25',
    overriddenByAnaf: false,
    anafVerifiedAt: null,
    companies: [
      {
        companyId: 7,
        companyName: 'ALFA PROD SRL',
        cui: '12345678',
        completed: false,
        completedAt: null,
        notifyClientByEmail: false,
        hasCompanyEmail: true,
        source: FiscalProfileSource.Confirmed,
        wouldAutoNotify: true,
      },
    ],
    pendingCount: 1,
    completedCount: 0,
    ...overrides,
  };
}

function makeService() {
  const manager = { txManager: true };
  const dataSource = {
    transaction: vi.fn((work: (m: unknown) => Promise<unknown>) => work(manager)),
  } as unknown as DataSource;
  const deadlinesInDateRange = vi.fn().mockResolvedValue([]);
  const evaluateDeadlines = vi.fn().mockResolvedValue({
    totalCompanies: 2,
    unconfirmedCompanies: 1,
    deadlines: [
      makeDeadlineItem({
        companies: [],
        pendingCount: 2,
        completedCount: 0,
      }),
    ],
  });
  const eligibility = {
    deadlinesInDateRange,
    evaluateDeadlines,
  } as unknown as FiscalEligibilityService;
  const settingsRepo = {
    findByAccountantId: vi.fn().mockResolvedValue({
      snsEmailEnabled: true,
      snsSubscriptionArn: 'arn:aws:sns:eu-central-1:123:topic:sub-1',
      autoNotifyUnconfirmedCompanies: true,
    }),
  } as unknown as AccountantNotificationSettingsRepository;
  const completionRepo = {
    markCompleted: vi.fn().mockResolvedValue(undefined),
    removeCompleted: vi.fn().mockResolvedValue(true),
  };
  const lockLive = vi.fn((_m: unknown, _aid: number, cid?: number) =>
    Promise.resolve(cid === 7 ? [7] : []),
  );
  const companyRepo = {
    lockLive,
  } as unknown as CompanyRepository;
  const companies = {
    get: vi.fn((aid: number, cid: number) => {
      if (aid !== 1 || cid !== 7) throw new NotFoundException();
      return Promise.resolve({ id: 7, accountantId: 1, name: 'ALFA', cui: '123' });
    }),
  } as unknown as CompaniesService;
  const sns = {
    getSubscriptionStatus: vi
      .fn()
      .mockResolvedValue(SnsSubscriptionStatus.Confirmed),
  } as unknown as SnsNotificationService;
  const activity = fakeActivityLogs();

  return {
    service: new FiscalCalendarService(
      dataSource,
      eligibility,
      settingsRepo,
      completionRepo as unknown as CompanyObligationCompletionRepository,
      companyRepo,
      companies,
      sns,
      activity as unknown as ActivityLogsService,
    ),
    manager,
    lockLive,
    completionRepo,
    activity,
    deadlinesInDateRange,
    evaluateDeadlines,
  };
}

describe('FiscalCalendarService', () => {
  it('answers 404 when filtering calendar by a foreign companyId', async () => {
    const { service } = makeService();
    await expect(
      service.getCalendar(1, { companyId: 999 }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('queries a 12-month Bucharest window and paginates grouped deadlines', async () => {
    const { service, deadlinesInDateRange, evaluateDeadlines } = makeService();
    const items = Array.from({ length: 12 }, (_, idx) =>
      makeDeadlineItem({
        dueDate: `2026-${String((idx % 12) + 1).padStart(2, '0')}-25`,
        formCode: `Formularul ${300 + idx}`,
      }),
    );
    evaluateDeadlines.mockResolvedValueOnce({
      totalCompanies: 1,
      unconfirmedCompanies: 0,
      deadlines: items,
    });

    const page2 = await service.getCalendar(
      1,
      { page: 2, limit: 10 },
      new Date('2026-03-20T09:00:00Z'),
    );

    expect(deadlinesInDateRange).toHaveBeenCalledWith(
      '2026-03-20',
      '2027-03-20',
    );
    expect(page2.fromDate).toBe('2026-03-20');
    expect(page2.toDate).toBe('2027-03-20');
    expect(page2.page).toBe(2);
    expect(page2.limit).toBe(10);
    expect(page2.total).toBe(12);
    expect(page2.totalPages).toBe(2);
    expect(page2.deadlines).toHaveLength(2);
    expect(page2.deadlines[0].formCode).toBe('Formularul 310');

    // Out-of-range page clamps back to totalPages so callers never get an empty trailing page
    evaluateDeadlines.mockResolvedValueOnce({
      totalCompanies: 1,
      unconfirmedCompanies: 0,
      deadlines: items,
    });
    const clamped = await service.getCalendar(
      1,
      { page: 9, limit: 10 },
      new Date('2026-03-20T09:00:00Z'),
    );
    expect(clamped.page).toBe(2);
    expect(clamped.deadlines).toHaveLength(2);
  });

  it('filters by search across form code, diacritic-insensitive title, company name, and RO-prefixed CUI', async () => {
    const { service, evaluateDeadlines } = makeService();
    const d300 = makeDeadlineItem({
      obligationCode: FiscalObligationCode.D300Monthly,
      formCode: 'Formularul 300',
      title: 'Decont de taxă pe valoarea adăugată (lunar)',
      companies: [
        {
          companyId: 7,
          companyName: 'ALFA PROD SRL',
          cui: '12345678',
          completed: false,
          completedAt: null,
          notifyClientByEmail: false,
          hasCompanyEmail: true,
          source: FiscalProfileSource.Confirmed,
          wouldAutoNotify: true,
        },
        {
          companyId: 8,
          companyName: 'BETA SERV SRL',
          cui: '87654321',
          completed: true,
          completedAt: '2026-03-20T10:00:00Z',
          notifyClientByEmail: false,
          hasCompanyEmail: false,
          source: FiscalProfileSource.Estimated,
          wouldAutoNotify: true,
        },
      ],
      pendingCount: 1,
      completedCount: 1,
    });
    const d112 = makeDeadlineItem({
      obligationCode: FiscalObligationCode.D112Monthly,
      formCode: 'Formularul 112',
      title: 'Declarație privind obligațiile de plată a contribuțiilor sociale',
      companies: [d300.companies[0]],
      pendingCount: 1,
      completedCount: 0,
    });

    evaluateDeadlines.mockResolvedValue({
      totalCompanies: 2,
      unconfirmedCompanies: 1,
      deadlines: [d300, d112],
    });

    // Diacritic-insensitive title match keeps all companies on the matching deadline
    const byTitle = await service.getCalendar(1, { search: 'contributiilor' });
    expect(byTitle.total).toBe(1);
    expect(byTitle.deadlines[0].obligationCode).toBe(
      FiscalObligationCode.D112Monthly,
    );

    // Company CUI match (with RO prefix) narrows companies and recomputes counts
    const byCui = await service.getCalendar(1, { search: 'RO 87654321' });
    expect(byCui.total).toBe(1);
    expect(byCui.deadlines[0].obligationCode).toBe(
      FiscalObligationCode.D300Monthly,
    );
    expect(byCui.deadlines[0].companies).toHaveLength(1);
    expect(byCui.deadlines[0].companies[0].companyId).toBe(8);
    expect(byCui.deadlines[0].pendingCount).toBe(0);
    expect(byCui.deadlines[0].completedCount).toBe(1);
  });

  it('filters empty-portfolio preview deadlines by search term', async () => {
    const { service, evaluateDeadlines } = makeService();
    evaluateDeadlines.mockResolvedValueOnce({
      totalCompanies: 0,
      unconfirmedCompanies: 0,
      deadlines: [
        makeDeadlineItem({
          formCode: 'Formularul 300',
          companies: [],
          pendingCount: 0,
          completedCount: 0,
        }),
        makeDeadlineItem({
          obligationCode: FiscalObligationCode.D112Monthly,
          formCode: 'Formularul 112',
          title: 'Contribuții sociale',
          companies: [],
          pendingCount: 0,
          completedCount: 0,
        }),
      ],
    });

    const res = await service.getCalendar(1, { search: '112' });
    expect(res.total).toBe(1);
    expect(res.totalPages).toBe(1);
    expect(res.deadlines[0].formCode).toBe('Formularul 112');

    // Status filter suppresses empty-portfolio preview when there are no companies
    evaluateDeadlines.mockResolvedValueOnce({
      totalCompanies: 0,
      unconfirmedCompanies: 0,
      deadlines: [
        makeDeadlineItem({
          formCode: 'Formularul 300',
          companies: [],
          pendingCount: 0,
          completedCount: 0,
        }),
      ],
    });
    const withStatus = await service.getCalendar(1, {
      status: FiscalMatchStatus.Completed,
    });
    expect(withStatus.total).toBe(0);
    expect(withStatus.deadlines).toEqual([]);
  });

  it('aggregates upcoming pending obligations and SNS subscription status', async () => {
    const { service } = makeService();
    const res = await service.getUpcoming(
      1,
      7,
      new Date('2026-03-20T09:00:00Z'),
    );

    expect(res.fromDate).toBe('2026-03-20');
    expect(res.toDate).toBe('2026-03-27');
    expect(res.totalPendingObligations).toBe(2);
    expect(res.snsStatus).toBe(SnsSubscriptionStatus.Confirmed);
    expect(res.deadlines).toHaveLength(1);
  });

  it('marks and unmarks obligations with tx lock on owned companies and logs activity', async () => {
    const { service, manager, lockLive, completionRepo, activity } =
      makeService();

    await service.markCompleted(1, FiscalObligationCode.D300Monthly, '2026-03-25', 7);
    expect(lockLive).toHaveBeenCalledWith(manager, 1, 7);
    expect(completionRepo.markCompleted).toHaveBeenCalledWith(
      7,
      FiscalObligationCode.D300Monthly,
      '2026-03-25',
      expect.any(Date),
      manager,
    );
    expect(activity.record).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ action: ActivityAction.FiscalObligationCompleted }),
    );

    await service.unmarkCompleted(1, FiscalObligationCode.D300Monthly, '2026-03-25', 7);
    expect(completionRepo.removeCompleted).toHaveBeenCalledWith(
      7,
      FiscalObligationCode.D300Monthly,
      '2026-03-25',
    );
    expect(activity.record).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ action: ActivityAction.FiscalObligationReopened }),
    );
  });

  it('throws 404 without writing completion if company disappears before lockLive', async () => {
    const { service, lockLive, completionRepo } = makeService();
    lockLive.mockResolvedValueOnce([]);

    await expect(
      service.markCompleted(1, FiscalObligationCode.D300Monthly, '2026-03-25', 7),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(completionRepo.markCompleted).not.toHaveBeenCalled();
  });
});
