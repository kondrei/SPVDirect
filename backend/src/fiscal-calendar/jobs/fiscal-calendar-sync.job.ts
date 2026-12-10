import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import {
  fiscalCalendarSyncCompleted,
  jobFailed,
} from '../../api-logs/activity-entries.js';
import { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import { ScheduledJob } from '../../api-logs/dto/api-log.enums.js';
import {
  CRON_OPTIONS,
  FISCAL_CALENDAR_SYNC_LOCK_KEY,
  FISCAL_CALENDAR_SYNC_SCHEDULE,
} from '../../common/constants.js';
import type { Env } from '../../config/env.validation.js';
import { AdvisoryLockRepository } from '../../database/repositories/advisory-lock.repository.js';
import { currentMonthInBucharest } from '../helpers/romanian-holidays.js';
import { AnafCalendarSyncService } from '../services/anaf-calendar-sync.service.js';

@Injectable()
export class FiscalCalendarSyncJob {
  private readonly logger = new Logger(FiscalCalendarSyncJob.name);

  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly advisoryLockRepository: AdvisoryLockRepository,
    private readonly anafCalendarSyncService: AnafCalendarSyncService,
    private readonly activityLogsService: ActivityLogsService,
  ) {}

  @Cron(FISCAL_CALENDAR_SYNC_SCHEDULE, CRON_OPTIONS)
  async run(): Promise<void> {
    if (
      this.configService.get('FISCAL_CALENDAR_SYNC_ENABLED', {
        infer: true,
      }) !== true
    ) {
      return;
    }

    const { year } = currentMonthInBucharest();
    try {
      await this.advisoryLockRepository.runExclusive(
        FISCAL_CALENDAR_SYNC_LOCK_KEY,
        async () => {
          const result = await this.anafCalendarSyncService.syncYear(year);
          await this.activityLogsService.recordJob(
            fiscalCalendarSyncCompleted({
              year,
              verified: result.verified,
              failed: result.verified === 0 ? 1 : 0,
            }),
          );
          this.logger.log(
            `ANAF calendar sync for ${year} verified ${result.verified} deadlines`,
          );
        },
      );
    } catch (err) {
      this.logger.error(
        `ANAF calendar sync failed for ${year}: ${err instanceof Error ? err.message : String(err)}`,
      );
      await this.activityLogsService.recordJob(
        jobFailed(ScheduledJob.FiscalCalendarSync, err),
      );
    }
  }
}
