import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccountantRepository } from '../../accountants/repositories/accountant.repository.js';
import {
  fiscalNotificationSent,
  notificationSettingsUpdated,
} from '../../api-logs/activity-entries.js';
import { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import { SnsSubscriptionStatus } from '../../common/dto/common.enums.js';
import type { SnsPublishResult } from '../../common/dto/common.types.js';
import { SnsNotificationService } from '../../common/sns/sns-notification.service.js';
import { CompanyRepository } from '../../companies/repositories/company.repository.js';
import type { Env } from '../../config/env.validation.js';
import {
  DEFAULT_LEAD_DAYS,
  RECENT_DELIVERIES_LIMIT,
  SNS_NO_SUBSCRIPTION,
  SNS_SUBSCRIPTION_NOT_CONFIRMED,
  TEST_DIGEST_SUBJECT,
} from '../dto/fiscal-calendar.constants.js';
import type { UpdateNotificationSettingsDto } from '../dto/fiscal-calendar.dto.js';
import { FiscalNotificationChannel } from '../dto/fiscal-calendar.enums.js';
import type {
  NotificationSettingsView,
  RecentDeliveryView,
} from '../dto/fiscal-calendar.types.js';
import { todayInBucharest } from '../helpers/romanian-holidays.js';
import { AccountantNotificationSettingsRepository } from '../repositories/accountant-notification-settings.repository.js';
import { FiscalNotificationDeliveryRepository } from '../repositories/fiscal-notification-delivery.repository.js';

function normalizeLeadDays(leadDays: number[]): number[] {
  return [...new Set(leadDays)].sort((a, b) => b - a);
}

@Injectable()
export class NotificationSettingsService {
  private readonly logger = new Logger(NotificationSettingsService.name);

  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly accountantRepository: AccountantRepository,
    private readonly accountantNotificationSettingsRepository: AccountantNotificationSettingsRepository,
    private readonly fiscalNotificationDeliveryRepository: FiscalNotificationDeliveryRepository,
    private readonly companyRepository: CompanyRepository,
    private readonly snsNotificationService: SnsNotificationService,
    private readonly activityLogsService: ActivityLogsService,
  ) {}

  async get(accountantId: number): Promise<NotificationSettingsView> {
    const accountant = await this.accountantRepository.findById(accountantId);
    if (!accountant) {
      throw new NotFoundException('Contabil inexistent');
    }

    const [settings, deliveries, companies] = await Promise.all([
      this.accountantNotificationSettingsRepository.findByAccountantId(
        accountantId,
      ),
      this.fiscalNotificationDeliveryRepository.listRecentForAccountant(
        accountantId,
        RECENT_DELIVERIES_LIMIT,
      ),
      this.companyRepository.listByName(accountantId),
    ]);

    const snsEnabled = settings?.snsEmailEnabled ?? false;
    const snsStatus = snsEnabled
      ? await this.safeSnsStatus(accountantId, settings?.snsSubscriptionArn)
      : SnsSubscriptionStatus.NotSubscribed;

    const companyNames = new Map(companies.map((c) => [c.id, c.name]));
    const recentDeliveries: RecentDeliveryView[] = deliveries.map((d) => ({
      id: d.id,
      companyId: d.companyId,
      companyName: d.companyId ? (companyNames.get(d.companyId) ?? null) : null,
      dueDate: d.dueDate,
      leadDays: d.leadDays,
      channel: d.channel,
      status: d.status,
      matchedSummary: d.matchedSummary,
      error: d.error,
      createdAt: d.createdAt.toISOString(),
    }));

    return {
      snsEmailEnabled: snsEnabled,
      snsConfigured: this.snsNotificationService.isEnabled(),
      snsStatus,
      accountantEmail: accountant.email,
      autoNotifyUnconfirmedCompanies:
        settings?.autoNotifyUnconfirmedCompanies ?? false,
      leadDays: settings?.leadDays?.length
        ? settings.leadDays
        : [...DEFAULT_LEAD_DAYS],
      recentDeliveries,
      updatedAt: settings?.updatedAt ? settings.updatedAt.toISOString() : null,
    };
  }

  async update(
    accountantId: number,
    dto: UpdateNotificationSettingsDto,
  ): Promise<NotificationSettingsView> {
    const accountant = await this.accountantRepository.findById(accountantId);
    if (!accountant) {
      throw new NotFoundException('Contabil inexistent');
    }

    const existing =
      await this.accountantNotificationSettingsRepository.findByAccountantId(
        accountantId,
      );

    let snsEmailEnabled = existing?.snsEmailEnabled ?? false;
    let snsSubscriptionArn = existing?.snsSubscriptionArn ?? null;

    if (dto.snsEmailEnabled === true) {
      const sub = await this.snsNotificationService.subscribeAccountantEmail(
        accountantId,
        accountant.email,
      );
      snsEmailEnabled = true;
      snsSubscriptionArn = sub.subscriptionArn;
    } else if (dto.snsEmailEnabled === false) {
      const unsubscribed = await this.unsubscribeBestEffort(
        accountantId,
        snsSubscriptionArn,
      );
      snsEmailEnabled = false;
      if (unsubscribed) {
        snsSubscriptionArn = null;
      }
    }

    const autoNotifyUnconfirmedCompanies =
      dto.autoNotifyUnconfirmedCompanies ??
      existing?.autoNotifyUnconfirmedCompanies ??
      false;

    let leadDays: number[] = [...DEFAULT_LEAD_DAYS];
    if (dto.leadDays) {
      leadDays = normalizeLeadDays(dto.leadDays);
    } else if (existing?.leadDays?.length) {
      leadDays = existing.leadDays;
    }

    await this.accountantNotificationSettingsRepository.upsert({
      accountantId,
      snsEmailEnabled,
      snsSubscriptionArn,
      autoNotifyUnconfirmedCompanies,
      leadDays,
    });

    await this.activityLogsService.record(
      accountantId,
      notificationSettingsUpdated(
        snsEmailEnabled,
        autoNotifyUnconfirmedCompanies,
      ),
    );

    return this.get(accountantId);
  }

  async resendConfirmation(
    accountantId: number,
  ): Promise<NotificationSettingsView> {
    const accountant = await this.accountantRepository.findById(accountantId);
    if (!accountant) {
      throw new NotFoundException('Contabil inexistent');
    }

    const settings =
      await this.accountantNotificationSettingsRepository.findByAccountantId(
        accountantId,
      );
    if (!settings?.snsEmailEnabled) {
      throw new BadRequestException(SNS_NO_SUBSCRIPTION);
    }

    const sub = await this.snsNotificationService.subscribeAccountantEmail(
      accountantId,
      accountant.email,
    );
    await this.accountantNotificationSettingsRepository.upsert({
      accountantId,
      snsEmailEnabled: true,
      snsSubscriptionArn: sub.subscriptionArn,
      autoNotifyUnconfirmedCompanies: settings.autoNotifyUnconfirmedCompanies,
      leadDays: settings.leadDays,
    });

    return this.get(accountantId);
  }

  async sendTestNotification(accountantId: number): Promise<SnsPublishResult> {
    const accountant = await this.accountantRepository.findById(accountantId);
    if (!accountant) {
      throw new NotFoundException('Contabil inexistent');
    }

    const settings =
      await this.accountantNotificationSettingsRepository.findByAccountantId(
        accountantId,
      );
    if (!settings?.snsEmailEnabled || !settings.snsSubscriptionArn) {
      throw new BadRequestException(SNS_NO_SUBSCRIPTION);
    }

    const status = await this.snsNotificationService.getSubscriptionStatus(
      accountantId,
      settings.snsSubscriptionArn,
    );
    if (status !== SnsSubscriptionStatus.Confirmed) {
      throw new BadRequestException(SNS_SUBSCRIPTION_NOT_CONFIRMED);
    }

    const frontendUrl = this.configService
      .get('FRONTEND_URL', { infer: true })
      .replace(/\/$/, '');
    const today = todayInBucharest();
    const accountantName = accountant.name?.trim() || accountant.email;
    const message = [
      `Bună ziua, ${accountantName},`,
      '',
      'Acesta este un mesaj de test trimis prin Amazon SNS pentru calendarul obligațiilor fiscale ANAF din SPVDirect.',
      `Abonamentul dumneavoastră pe email este activ și filtrat exclusiv pentru contul #${accountantId}.`,
      '',
      `Deschide calendarul fiscal: ${frontendUrl}/accountants/${accountantId}/calendar`,
    ].join('\n');

    const result = await this.snsNotificationService.publishAccountantDigest(
      accountantId,
      TEST_DIGEST_SUBJECT,
      message,
    );

    await this.activityLogsService.record(
      accountantId,
      fiscalNotificationSent(today, 0, FiscalNotificationChannel.SnsEmail),
    );
    return result;
  }

  async unsubscribeBestEffort(
    accountantId: number,
    subscriptionArn: string | null | undefined,
  ): Promise<boolean> {
    if (!subscriptionArn) return true;
    try {
      return await this.snsNotificationService.unsubscribe(
        accountantId,
        subscriptionArn,
      );
    } catch (err) {
      this.logger.warn(
        `Unsubscribing SNS for accountant ${accountantId} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  private async safeSnsStatus(
    accountantId: number,
    arn: string | null | undefined,
  ): Promise<SnsSubscriptionStatus> {
    try {
      return await this.snsNotificationService.getSubscriptionStatus(
        accountantId,
        arn,
      );
    } catch (err) {
      this.logger.warn(
        `Checking SNS status for accountant ${accountantId} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return SnsSubscriptionStatus.PendingConfirmation;
    }
  }
}
