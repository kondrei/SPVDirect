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
  FiscalObligationCode,
  FiscalObligationRecurrence,
} from '../dto/fiscal-calendar.enums.js';
import type { AccountantNotificationSettingsRepository } from '../repositories/accountant-notification-settings.repository.js';
import type { CompanyObligationCompletionRepository } from '../repositories/company-obligation-completion.repository.js';
import { FiscalCalendarService } from './fiscal-calendar.service.js';
import type { FiscalEligibilityService } from './fiscal-eligibility.service.js';

function makeService() {
  const manager = { txManager: true };
  const dataSource = {
    transaction: vi.fn((work: (m: unknown) => Promise<unknown>) => work(manager)),
  } as unknown as DataSource;
  const eligibility = {
    deadlinesForMonth: vi.fn().mockResolvedValue([]),
    deadlinesInDateRange: vi.fn().mockResolvedValue([]),
    evaluateDeadlines: vi.fn().mockResolvedValue({
      totalCompanies: 2,
      unconfirmedCompanies: 1,
      deadlines: [
        {
          obligationCode: FiscalObligationCode.D300Monthly,
          formCode: 'Formularul 300',
          title: 'TVA lunar',
          taxpayerCategory: '',
          legalBasis: '',
          recurrence: FiscalObligationRecurrence.Monthly,
          dueDate: '2026-03-25',
          overriddenByAnaf: false,
          anafVerifiedAt: null,
          companies: [],
          pendingCount: 2,
          completedCount: 0,
        },
      ],
    }),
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
  };
}

describe('FiscalCalendarService', () => {
  it('answers 404 when filtering month calendar by a foreign companyId', async () => {
    const { service } = makeService();
    await expect(
      service.getMonthCalendar(1, { companyId: 999 }),
    ).rejects.toBeInstanceOf(NotFoundException);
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
