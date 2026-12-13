import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import {
  fiscalCalendarNotifyCompleted,
  jobFailed,
} from '../../api-logs/activity-entries.js';
import { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import { ScheduledJob } from '../../api-logs/dto/api-log.enums.js';
import {
  CRON_OPTIONS,
  FISCAL_CALENDAR_NOTIFY_LOCK_KEY,
  FISCAL_CALENDAR_NOTIFY_SCHEDULE,
} from '../../common/constants.js';
import type { Env } from '../../config/env.validation.js';
import { AdvisoryLockRepository } from '../../database/repositories/advisory-lock.repository.js';
import { FiscalNotificationDispatchService } from '../services/fiscal-notification-dispatch.service.js';

@Injectable()
export class FiscalCalendarNotifyJob {
  private readonly logger = new Logger(FiscalCalendarNotifyJob.name);

  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly advisoryLockRepository: AdvisoryLockRepository,
    private readonly fiscalNotificationDispatchService: FiscalNotificationDispatchService,
    private readonly activityLogsService: ActivityLogsService,
  ) {}

  @Cron(FISCAL_CALENDAR_NOTIFY_SCHEDULE, CRON_OPTIONS)
  async run(): Promise<void> {
    if (
      this.configService.get('FISCAL_NOTIFICATIONS_ENABLED', {
        infer: true,
      }) !== true
    ) {
      return;
    }

    try {
      await this.advisoryLockRepository.runExclusive(
        FISCAL_CALENDAR_NOTIFY_LOCK_KEY,
        async () => {
          const counts =
            await this.fiscalNotificationDispatchService.runDailyDispatch();
          await this.activityLogsService.recordJob(
            fiscalCalendarNotifyCompleted(counts),
          );
          if (counts.snsSent > 0 || counts.clientEmailsSent > 0) {
            this.logger.log(
              `Fiscal calendar notify finished: ${counts.snsSent} SNS digests, ${counts.clientEmailsSent} client emails`,
            );
          }
        },
      );
    } catch (err) {
      this.logger.error(
        `Fiscal calendar notify job failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      await this.activityLogsService.recordJob(
        jobFailed(ScheduledJob.FiscalCalendarNotify, err),
      );
    }
  }
}
