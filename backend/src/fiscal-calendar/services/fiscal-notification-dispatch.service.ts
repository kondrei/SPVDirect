import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Accountant } from '../../accountants/accountant.entity.js';
import { AccountantRepository } from '../../accountants/repositories/accountant.repository.js';
import {
  fiscalNotificationFailed,
  fiscalNotificationSent,
} from '../../api-logs/activity-entries.js';
import { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import type { FiscalCalendarNotifyCounts } from '../../api-logs/dto/api-log.types.js';
import { MailKind, SnsSubscriptionStatus } from '../../common/dto/common.enums.js';
import { MailService } from '../../common/mail/mail.service.js';
import { SnsNotificationService } from '../../common/sns/sns-notification.service.js';
import type { Env } from '../../config/env.validation.js';
import type { AccountantNotificationSettings } from '../accountant-notification-settings.entity.js';
import {
  ACCOUNTANT_DISPATCH_PAGE_SIZE,
  DEFAULT_LEAD_DAYS,
} from '../dto/fiscal-calendar.constants.js';
import { FiscalNotificationChannel } from '../dto/fiscal-calendar.enums.js';
import type { ClientReminderPayload } from '../dto/fiscal-calendar.types.js';
import {
  buildAccountantDigestMessage,
  buildClientReminderEmail,
} from '../helpers/notification-messages.js';
import { addDaysIso, todayInBucharest } from '../helpers/romanian-holidays.js';
import { AccountantNotificationSettingsRepository } from '../repositories/accountant-notification-settings.repository.js';
import { FiscalNotificationDeliveryRepository } from '../repositories/fiscal-notification-delivery.repository.js';
import { FiscalEligibilityService } from './fiscal-eligibility.service.js';

@Injectable()
export class FiscalNotificationDispatchService {
  private readonly logger = new Logger(FiscalNotificationDispatchService.name);

  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly accountantRepository: AccountantRepository,
    private readonly accountantNotificationSettingsRepository: AccountantNotificationSettingsRepository,
    private readonly fiscalNotificationDeliveryRepository: FiscalNotificationDeliveryRepository,
    private readonly fiscalEligibilityService: FiscalEligibilityService,
    private readonly snsNotificationService: SnsNotificationService,
    private readonly mailService: MailService,
    private readonly activityLogsService: ActivityLogsService,
  ) {}

  async runDailyDispatch(now = new Date()): Promise<FiscalCalendarNotifyCounts> {
    const counts: FiscalCalendarNotifyCounts = {
      accountants: 0,
      snsSent: 0,
      clientEmailsSent: 0,
      failed: 0,
    };

    const today = todayInBucharest(now);
    const portalBaseUrl = this.configService.get('FRONTEND_URL', {
      infer: true,
    });
    let afterId = 0;

    for (;;) {
      const page = await this.accountantRepository.findActivePage(
        afterId,
        ACCOUNTANT_DISPATCH_PAGE_SIZE,
      );
      const lastAccountant = page.at(-1);
      if (!lastAccountant) break;
      afterId = lastAccountant.id;

      const settingsList =
        await this.accountantNotificationSettingsRepository.findByAccountantIds(
          page.map((a) => a.id),
        );
      const settingsByAccountant = new Map(
        settingsList.map((s) => [s.accountantId, s]),
      );

      for (const accountant of page) {
        counts.accountants += 1;
        try {
          await this.dispatchAccountant(
            accountant,
            settingsByAccountant.get(accountant.id),
            today,
            portalBaseUrl,
            counts,
          );
        } catch (err) {
          counts.failed += 1;
          this.logger.warn(
            `Daily dispatch failed for accountant ${accountant.id}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    }

    return counts;
  }

  private async dispatchAccountant(
    accountant: Pick<Accountant, 'id' | 'email' | 'name'>,
    settings: AccountantNotificationSettings | undefined,
    today: string,
    portalBaseUrl: string,
    counts: FiscalCalendarNotifyCounts,
  ): Promise<void> {
    const leadDays = settings?.leadDays?.length
      ? settings.leadDays
      : [...DEFAULT_LEAD_DAYS];
    const autoNotifyUnconfirmedCompanies =
      settings?.autoNotifyUnconfirmedCompanies ?? false;
    const snsConfirmed = settings
      ? await this.isSnsConfirmed(accountant.id, settings)
      : false;

    for (const lead of leadDays) {
      const dueDate = addDaysIso(today, lead);
      const match = await this.fiscalEligibilityService.matchDueDatePortfolio(
        accountant,
        dueDate,
        lead,
        autoNotifyUnconfirmedCompanies,
        portalBaseUrl,
      );
      if (!match) continue;

      if (snsConfirmed) {
        await this.deliverAccountantSnsDigest(accountant.id, dueDate, lead, match.digest, counts);
      }

      for (const reminder of match.clientReminders) {
        await this.deliverClientEmail(accountant.id, reminder, counts);
      }
    }
  }

  private async isSnsConfirmed(
    accountantId: number,
    settings: AccountantNotificationSettings,
  ): Promise<boolean> {
    if (
      !this.snsNotificationService.isEnabled() ||
      !settings.snsEmailEnabled ||
      !settings.snsSubscriptionArn
    ) {
      return false;
    }
    try {
      const status = await this.snsNotificationService.getSubscriptionStatus(
        accountantId,
        settings.snsSubscriptionArn,
      );
      return status === SnsSubscriptionStatus.Confirmed;
    } catch (err) {
      this.logger.warn(
        `Could not check SNS subscription for accountant ${accountantId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  private async deliverAccountantSnsDigest(
    accountantId: number,
    dueDate: string,
    leadDays: number,
    digest: NonNullable<
      Awaited<ReturnType<FiscalEligibilityService['matchDueDatePortfolio']>>
    >['digest'],
    counts: FiscalCalendarNotifyCounts,
  ): Promise<void> {
    const claim =
      await this.fiscalNotificationDeliveryRepository.claimAccountantDigest(
        accountantId,
        dueDate,
        leadDays,
        {
          totalCompanies: digest.totalCompanies,
          totalObligations: digest.totalObligations,
          forms: digest.groups.map((g) => g.formCode),
        },
      );
    if (!claim) return;

    try {
      const { subject, message } = buildAccountantDigestMessage(digest);
      const res = await this.snsNotificationService.publishAccountantDigest(
        accountantId,
        subject,
        message,
      );
      await this.fiscalNotificationDeliveryRepository.markSent(
        claim.id,
        res.messageId || null,
      );
      counts.snsSent += 1;
      await this.activityLogsService.record(
        accountantId,
        fiscalNotificationSent(
          dueDate,
          leadDays,
          FiscalNotificationChannel.SnsEmail,
          undefined,
          true,
        ),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.fiscalNotificationDeliveryRepository.markFailed(
        claim.id,
        message,
      );
      counts.failed += 1;
      this.logger.warn(
        `SNS digest failed for accountant ${accountantId} (${dueDate}): ${message}`,
      );
      await this.activityLogsService.record(
        accountantId,
        fiscalNotificationFailed(
          dueDate,
          leadDays,
          FiscalNotificationChannel.SnsEmail,
          err,
          undefined,
          true,
        ),
      );
    }
  }

  private async deliverClientEmail(
    accountantId: number,
    reminder: ClientReminderPayload,
    counts: FiscalCalendarNotifyCounts,
  ): Promise<void> {
    const claim =
      await this.fiscalNotificationDeliveryRepository.claimClientEmail(
        accountantId,
        reminder.companyId,
        reminder.dueDate,
        reminder.leadDays,
        {
          forms: reminder.obligations.map((o) => o.formCode),
        },
      );
    if (!claim) return;

    const companyRef = {
      id: reminder.companyId,
      name: reminder.companyName,
      cui: reminder.companyCui,
    };

    try {
      const email = buildClientReminderEmail(reminder);
      const size = await this.mailService.send(
        {
          to: reminder.companyEmail,
          replyTo: reminder.accountantEmail,
          subject: email.subject,
          text: email.text,
          html: email.html,
        },
        {
          kind: MailKind.FiscalDeadlineClientReminder,
          accountantId,
          companyId: reminder.companyId,
        },
      );
      await this.fiscalNotificationDeliveryRepository.markSent(
        claim.id,
        size === null ? null : String(size),
      );
      counts.clientEmailsSent += 1;
      await this.activityLogsService.record(
        accountantId,
        fiscalNotificationSent(
          reminder.dueDate,
          reminder.leadDays,
          FiscalNotificationChannel.ClientEmail,
          companyRef,
          true,
        ),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.fiscalNotificationDeliveryRepository.markFailed(
        claim.id,
        message,
      );
      counts.failed += 1;
      this.logger.warn(
        `Client email reminder failed for company ${reminder.companyId} (${reminder.dueDate}): ${message}`,
      );
      await this.activityLogsService.record(
        accountantId,
        fiscalNotificationFailed(
          reminder.dueDate,
          reminder.leadDays,
          FiscalNotificationChannel.ClientEmail,
          err,
          companyRef,
          true,
        ),
      );
    }
  }
}
