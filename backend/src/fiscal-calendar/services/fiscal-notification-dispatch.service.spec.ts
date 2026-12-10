import type { ConfigService } from '@nestjs/config';
import type { AccountantRepository } from '../../accountants/repositories/accountant.repository.js';
import type { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import { UNEXPECTED_JOB_ERROR } from '../../api-logs/dto/api-log.constants.js';
import {
  ActivityAction,
  ScheduledJob,
} from '../../api-logs/dto/api-log.enums.js';
import { MailKind, SnsSubscriptionStatus } from '../../common/dto/common.enums.js';
import type { MailService } from '../../common/mail/mail.service.js';
import type { SnsNotificationService } from '../../common/sns/sns-notification.service.js';
import type { Env } from '../../config/env.validation.js';
import { fakeActivityLogs } from '../../testing/activity-logs.js';
import { FiscalObligationCode } from '../dto/fiscal-calendar.enums.js';
import type { AccountantNotificationSettingsRepository } from '../repositories/accountant-notification-settings.repository.js';
import type { FiscalNotificationDeliveryRepository } from '../repositories/fiscal-notification-delivery.repository.js';
import type { FiscalEligibilityService } from './fiscal-eligibility.service.js';
import { FiscalNotificationDispatchService } from './fiscal-notification-dispatch.service.js';

function makeService() {
  const configService = {
    get: vi.fn((key: keyof Env) =>
      key === 'FRONTEND_URL' ? 'https://spvdirect.ro' : undefined,
    ),
  } as unknown as ConfigService<Env, true>;
  const accountantRepo = {
    findActivePage: vi
      .fn()
      .mockResolvedValueOnce([
        { id: 5, email: 'contabil@spv.ro', name: 'Ana Contabil' },
      ])
      .mockResolvedValueOnce([]),
  } as unknown as AccountantRepository;
  const settingsRepo = {
    findByAccountantIds: vi.fn().mockResolvedValue([
      {
        accountantId: 5,
        snsEmailEnabled: true,
        snsSubscriptionArn: 'arn:aws:sns:eu-central-1:123:topic:sub-5',
        autoNotifyUnconfirmedCompanies: false,
        leadDays: [7],
      },
    ]),
  } as unknown as AccountantNotificationSettingsRepository;
  const deliveryRepo = {
    claimAccountantDigest: vi.fn().mockResolvedValue({ id: 101 }),
    claimClientEmail: vi.fn().mockResolvedValue({ id: 202 }),
    markSent: vi.fn().mockResolvedValue(undefined),
    markFailed: vi.fn().mockResolvedValue(undefined),
  };
  const eligibility = {
    matchDueDatePortfolio: vi.fn().mockResolvedValue({
      dueDate: '2026-03-25',
      digest: {
        accountantId: 5,
        accountantName: 'Ana Contabil',
        dueDate: '2026-03-25',
        leadDays: 7,
        portalUrl: 'https://spvdirect.ro/accountants/5/calendar',
        groups: [
          {
            obligationCode: FiscalObligationCode.D300Monthly,
            formCode: 'Formularul 300',
            title: 'Decont de TVA',
            companies: Array.from({ length: 50 }, (_, i) => ({
              companyId: i + 1,
              name: `Firma ${i + 1}`,
              cui: String(1000 + i),
            })),
          },
        ],
        totalCompanies: 50,
        totalObligations: 50,
      },
      clientReminders: [
        {
          accountantName: 'Ana Contabil',
          accountantEmail: 'contabil@spv.ro',
          companyId: 12,
          companyName: 'SELECTED CLIENT SRL',
          companyCui: '998877',
          companyEmail: 'client@selected.ro',
          dueDate: '2026-03-25',
          leadDays: 7,
          obligations: [
            {
              obligationCode: FiscalObligationCode.D300Monthly,
              formCode: 'Formularul 300',
              title: 'Decont de TVA',
              legalBasis: 'Art. 323 Cod fiscal',
            },
          ],
        },
      ],
    }),
  } as unknown as FiscalEligibilityService;
  const sns = {
    isEnabled: vi.fn().mockReturnValue(true),
    getSubscriptionStatus: vi
      .fn()
      .mockResolvedValue(SnsSubscriptionStatus.Confirmed),
    publishAccountantDigest: vi.fn().mockResolvedValue({ messageId: 'sns-1' }),
  };
  const mail = {
    send: vi.fn().mockResolvedValue(512),
  };
  const activity = fakeActivityLogs();

  return {
    service: new FiscalNotificationDispatchService(
      configService,
      accountantRepo,
      settingsRepo,
      deliveryRepo as unknown as FiscalNotificationDeliveryRepository,
      eligibility,
      sns as unknown as SnsNotificationService,
      mail as unknown as MailService,
      activity as unknown as ActivityLogsService,
    ),
    accountantRepo,
    eligibility,
    deliveryRepo,
    sns,
    mail,
    activity,
  };
}

describe('FiscalNotificationDispatchService', () => {
  it('sends 1 grouped SNS digest for 50 companies and 1 tailored client email with replyTo', async () => {
    const { service, sns, mail, deliveryRepo, activity } = makeService();
    const counts = await service.runDailyDispatch(
      new Date('2026-03-18T08:00:00Z'),
    );

    expect(counts).toEqual({
      accountants: 1,
      snsSent: 1,
      clientEmailsSent: 1,
      failed: 0,
    });
    expect(sns.publishAccountantDigest).toHaveBeenCalledOnce();
    expect(sns.publishAccountantDigest).toHaveBeenCalledWith(
      5,
      'SPVDirect: Termene fiscale scadente pe 25.03.2026',
      expect.stringContaining('50 obligații pentru 50 firme'),
    );
    expect(mail.send).toHaveBeenCalledOnce();
    expect(mail.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'client@selected.ro',
        replyTo: 'contabil@spv.ro',
      }),
      {
        kind: MailKind.FiscalDeadlineClientReminder,
        accountantId: 5,
        companyId: 12,
      },
    );
    expect(deliveryRepo.markSent).toHaveBeenCalledWith(101, 'sns-1');
    expect(deliveryRepo.markSent).toHaveBeenCalledWith(202, '512');
    expect(activity.record).toHaveBeenCalledWith(
      5,
      expect.objectContaining({
        action: ActivityAction.FiscalNotificationSent,
        details: expect.objectContaining({
          job: ScheduledJob.FiscalCalendarNotify,
        }),
      }),
    );
  });

  it('skips duplicate sends, stores raw provider error, and sanitizes activity log on non-HttpException', async () => {
    const { service, deliveryRepo, sns, mail, activity } = makeService();
    deliveryRepo.claimAccountantDigest.mockResolvedValueOnce(null);
    mail.send.mockRejectedValueOnce(new Error('SMTP 530'));

    const counts = await service.runDailyDispatch(
      new Date('2026-03-18T08:00:00Z'),
    );

    expect(sns.publishAccountantDigest).not.toHaveBeenCalled();
    expect(deliveryRepo.markFailed).toHaveBeenCalledWith(202, 'SMTP 530');
    expect(activity.record).toHaveBeenCalledWith(
      5,
      expect.objectContaining({
        action: ActivityAction.FiscalNotificationFailed,
        details: expect.objectContaining({
          job: ScheduledJob.FiscalCalendarNotify,
          error: UNEXPECTED_JOB_ERROR,
        }),
      }),
    );
    expect(counts).toEqual({
      accountants: 1,
      snsSent: 0,
      clientEmailsSent: 0,
      failed: 1,
    });
  });

  it('isolates unexpected errors for one accountant so remaining accountants still receive notifications', async () => {
    const { service, accountantRepo, eligibility, sns, mail } = makeService();
    (accountantRepo.findActivePage as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValueOnce([
        { id: 1, email: 'fail@spv.ro', name: 'Fail' },
        { id: 5, email: 'ok@spv.ro', name: 'Ok' },
      ])
      .mockResolvedValueOnce([]);
    (eligibility.matchDueDatePortfolio as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error('DB transient'))
      .mockResolvedValueOnce({
        dueDate: '2026-03-25',
        digest: {
          accountantId: 5,
          accountantName: 'Ok',
          dueDate: '2026-03-25',
          leadDays: 7,
          portalUrl: 'https://spvdirect.ro/accountants/5/calendar',
          groups: [],
          totalCompanies: 1,
          totalObligations: 1,
        },
        clientReminders: [],
      });

    const counts = await service.runDailyDispatch(
      new Date('2026-03-18T08:00:00Z'),
    );

    expect(counts).toEqual({
      accountants: 2,
      snsSent: 1,
      clientEmailsSent: 0,
      failed: 1,
    });
    expect(mail.send).not.toHaveBeenCalled();
    expect(sns.publishAccountantDigest).toHaveBeenCalledOnce();
    expect(sns.publishAccountantDigest).toHaveBeenCalledWith(
      5,
      expect.any(String),
      expect.any(String),
    );
  });

  it('still sends selected client emails with DEFAULT_LEAD_DAYS when accountant has no settings row', async () => {
    const { service, sns, mail, deliveryRepo } = makeService();
    const svcAny = service as unknown as {
      accountantNotificationSettingsRepository: {
        findByAccountantIds: ReturnType<typeof vi.fn>;
      };
    };
    svcAny.accountantNotificationSettingsRepository.findByAccountantIds.mockResolvedValueOnce(
      [],
    );

    const counts = await service.runDailyDispatch(
      new Date('2026-03-18T08:00:00Z'),
    );

    expect(sns.publishAccountantDigest).not.toHaveBeenCalled();
    expect(mail.send).toHaveBeenCalledTimes(3); // default lead days [7, 3, 1]
    expect(deliveryRepo.claimClientEmail).toHaveBeenCalledTimes(3);
    expect(counts.clientEmailsSent).toBe(3);
    expect(counts.snsSent).toBe(0);
  });

  it('skips SNS digest when snsEmailEnabled is false even if snsSubscriptionArn is still stored', async () => {
    const { service, sns, mail } = makeService();
    const svcAny = service as unknown as {
      accountantNotificationSettingsRepository: {
        findByAccountantIds: ReturnType<typeof vi.fn>;
      };
    };
    svcAny.accountantNotificationSettingsRepository.findByAccountantIds.mockResolvedValueOnce(
      [
        {
          accountantId: 5,
          snsEmailEnabled: false,
          snsSubscriptionArn: 'arn:aws:sns:eu-central-1:123:topic:sub-5',
          autoNotifyUnconfirmedCompanies: false,
          leadDays: [7],
        },
      ],
    );

    const counts = await service.runDailyDispatch(
      new Date('2026-03-18T08:00:00Z'),
    );

    expect(sns.getSubscriptionStatus).not.toHaveBeenCalled();
    expect(sns.publishAccountantDigest).not.toHaveBeenCalled();
    expect(counts.snsSent).toBe(0);
    expect(mail.send).toHaveBeenCalledOnce();
  });
});
