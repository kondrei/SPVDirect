import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AccountantRepository } from '../../accountants/repositories/accountant.repository.js';
import type { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import { ActivityAction } from '../../api-logs/dto/api-log.enums.js';
import { SnsSubscriptionStatus } from '../../common/dto/common.enums.js';
import type { SnsNotificationService } from '../../common/sns/sns-notification.service.js';
import type { CompanyRepository } from '../../companies/repositories/company.repository.js';
import type { Env } from '../../config/env.validation.js';
import { fakeActivityLogs } from '../../testing/activity-logs.js';
import {
  SNS_NO_SUBSCRIPTION,
  SNS_SUBSCRIPTION_NOT_CONFIRMED,
} from '../dto/fiscal-calendar.constants.js';
import type { AccountantNotificationSettingsRepository } from '../repositories/accountant-notification-settings.repository.js';
import type { FiscalNotificationDeliveryRepository } from '../repositories/fiscal-notification-delivery.repository.js';
import { NotificationSettingsService } from './notification-settings.service.js';

function makeService() {
  const configService = {
    get: vi.fn((key: keyof Env) =>
      key === 'FRONTEND_URL' ? 'https://spvdirect.ro' : undefined,
    ),
  } as unknown as ConfigService<Env, true>;
  const accountantRepo = {
    findById: vi.fn().mockResolvedValue({
      id: 1,
      email: 'elena@contabil.ro',
      name: 'Elena',
    }),
  } as unknown as AccountantRepository;
  let storedSettings: Record<string, unknown> | null = null;
  const settingsRepo = {
    findByAccountantId: vi.fn(() => Promise.resolve(storedSettings)),
    upsert: vi.fn((data: Record<string, unknown>) => {
      storedSettings = {
        ...data,
        updatedAt: new Date('2026-03-01T10:00:00Z'),
      };
      return Promise.resolve(storedSettings);
    }),
  };
  const deliveryRepo = {
    listRecentForAccountant: vi.fn().mockResolvedValue([]),
  } as unknown as FiscalNotificationDeliveryRepository;
  const companyRepo = {
    listByName: vi.fn().mockResolvedValue([]),
  } as unknown as CompanyRepository;
  const sns = {
    isEnabled: vi.fn().mockReturnValue(true),
    subscribeAccountantEmail: vi.fn().mockResolvedValue({
      subscriptionArn: 'arn:aws:sns:eu-central-1:123:topic:sub-secret',
      status: SnsSubscriptionStatus.PendingConfirmation,
    }),
    getSubscriptionStatus: vi
      .fn()
      .mockResolvedValue(SnsSubscriptionStatus.PendingConfirmation),
    unsubscribe: vi.fn().mockResolvedValue(true),
    publishAccountantDigest: vi.fn().mockResolvedValue({ messageId: 'msg-99' }),
  };
  const activity = fakeActivityLogs();

  return {
    service: new NotificationSettingsService(
      configService,
      accountantRepo,
      settingsRepo as unknown as AccountantNotificationSettingsRepository,
      deliveryRepo,
      companyRepo,
      sns as unknown as SnsNotificationService,
      activity as unknown as ActivityLogsService,
    ),
    accountantRepo,
    settingsRepo,
    sns,
    activity,
  };
}

describe('NotificationSettingsService', () => {
  it('never exposes snsSubscriptionArn in returned settings view', async () => {
    const { service, sns, activity } = makeService();
    const view = await service.update(1, {
      snsEmailEnabled: true,
      autoNotifyUnconfirmedCompanies: true,
      leadDays: [1, 7, 3, 7],
    });

    expect(view.snsEmailEnabled).toBe(true);
    expect(view.autoNotifyUnconfirmedCompanies).toBe(true);
    expect(view.leadDays).toEqual([7, 3, 1]);
    expect(view.snsStatus).toBe(SnsSubscriptionStatus.PendingConfirmation);
    expect(JSON.stringify(view)).not.toContain('sub-secret');
    expect(sns.subscribeAccountantEmail).toHaveBeenCalledWith(
      1,
      'elena@contabil.ro',
    );
    expect(activity.record).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        action: ActivityAction.NotificationSettingsUpdated,
      }),
    );
  });

  it('unsubscribes and clears ARN when snsEmailEnabled is turned off', async () => {
    const { service, sns, settingsRepo } = makeService();
    await service.update(1, { snsEmailEnabled: true });
    const off = await service.update(1, { snsEmailEnabled: false });

    expect(sns.unsubscribe).toHaveBeenCalledWith(
      1,
      'arn:aws:sns:eu-central-1:123:topic:sub-secret',
    );
    expect(off.snsEmailEnabled).toBe(false);
    expect(off.snsStatus).toBe(SnsSubscriptionStatus.NotSubscribed);
    expect(settingsRepo.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        snsEmailEnabled: false,
        snsSubscriptionArn: null,
      }),
    );
  });

  it('keeps snsSubscriptionArn when snsEmailEnabled turns off while unsubscribe returns false or rejects', async () => {
    const arn = 'arn:aws:sns:eu-central-1:123:topic:sub-secret';
    const { service, sns, settingsRepo } = makeService();
    await service.update(1, { snsEmailEnabled: true });

    sns.unsubscribe.mockResolvedValueOnce(false);
    const disabledOff = await service.update(1, { snsEmailEnabled: false });
    expect(disabledOff.snsEmailEnabled).toBe(false);
    expect(settingsRepo.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        snsEmailEnabled: false,
        snsSubscriptionArn: arn,
      }),
    );

    await service.update(1, { snsEmailEnabled: true });
    sns.unsubscribe.mockRejectedValueOnce(new Error('sns unavailable'));
    const failedOff = await service.update(1, { snsEmailEnabled: false });
    expect(failedOff.snsEmailEnabled).toBe(false);
    expect(settingsRepo.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        snsEmailEnabled: false,
        snsSubscriptionArn: arn,
      }),
    );
  });

  it('refuses test notification until AWS SNS subscription is confirmed and falls back to email for greeting', async () => {
    const { service, sns, accountantRepo } = makeService();
    await expect(service.sendTestNotification(1)).rejects.toThrow(
      new BadRequestException(SNS_NO_SUBSCRIPTION),
    );

    await service.update(1, { snsEmailEnabled: true });
    await expect(service.sendTestNotification(1)).rejects.toThrow(
      new BadRequestException(SNS_SUBSCRIPTION_NOT_CONFIRMED),
    );

    (accountantRepo.findById as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: 1,
      email: 'elena@contabil.ro',
      name: '   ',
    });
    sns.getSubscriptionStatus.mockResolvedValueOnce(
      SnsSubscriptionStatus.Confirmed,
    );
    const res = await service.sendTestNotification(1);
    expect(res).toEqual({ messageId: 'msg-99' });
    expect(sns.publishAccountantDigest).toHaveBeenCalledWith(
      1,
      expect.any(String),
      expect.stringContaining('Bună ziua, elena@contabil.ro,'),
    );
  });

  it('refuses resendConfirmation when no settings exist or snsEmailEnabled is false', async () => {
    const { service, sns } = makeService();
    await expect(service.resendConfirmation(1)).rejects.toThrow(
      new BadRequestException(SNS_NO_SUBSCRIPTION),
    );

    await service.update(1, { snsEmailEnabled: true });
    await service.update(1, { snsEmailEnabled: false });
    sns.subscribeAccountantEmail.mockClear();

    await expect(service.resendConfirmation(1)).rejects.toThrow(
      new BadRequestException(SNS_NO_SUBSCRIPTION),
    );
    expect(sns.subscribeAccountantEmail).not.toHaveBeenCalled();
  });
});
