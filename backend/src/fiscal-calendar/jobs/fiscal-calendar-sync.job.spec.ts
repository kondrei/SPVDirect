import type { ConfigService } from '@nestjs/config';
import type { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import {
  JobActivityAction,
  ScheduledJob,
} from '../../api-logs/dto/api-log.enums.js';
import { FISCAL_CALENDAR_SYNC_LOCK_KEY } from '../../common/constants.js';
import type { Env } from '../../config/env.validation.js';
import type { AdvisoryLockRepository } from '../../database/repositories/advisory-lock.repository.js';
import { fakeActivityLogs } from '../../testing/activity-logs.js';
import type { AnafCalendarSyncService } from '../services/anaf-calendar-sync.service.js';
import { FiscalCalendarSyncJob } from './fiscal-calendar-sync.job.js';

function makeJob(enabled = true) {
  const configService = {
    get: vi.fn((key: keyof Env) =>
      key === 'FISCAL_CALENDAR_SYNC_ENABLED' ? enabled : undefined,
    ),
  } as unknown as ConfigService<Env, true>;
  const runExclusive = vi.fn((_k: number, work: () => Promise<void>) =>
    work(),
  );
  const lock = { runExclusive } as unknown as AdvisoryLockRepository;
  const syncService = {
    syncYear: vi
      .fn()
      .mockResolvedValue({ verified: 12, sourceUrl: 'https://static.anaf.ro' }),
  };
  const activity = {
    ...fakeActivityLogs(),
    recordJob: vi.fn().mockResolvedValue(undefined),
  };

  return {
    job: new FiscalCalendarSyncJob(
      configService,
      lock,
      syncService as unknown as AnafCalendarSyncService,
      activity as unknown as ActivityLogsService,
    ),
    runExclusive,
    syncService,
    activity,
  };
}

describe('FiscalCalendarSyncJob', () => {
  it('skips when disabled and runs under advisory lock when enabled', async () => {
    const disabled = makeJob(false);
    await disabled.job.run();
    expect(disabled.runExclusive).not.toHaveBeenCalled();

    const enabled = makeJob(true);
    await enabled.job.run();
    expect(enabled.runExclusive).toHaveBeenCalledWith(
      FISCAL_CALENDAR_SYNC_LOCK_KEY,
      expect.any(Function),
    );
    expect(enabled.activity.recordJob).toHaveBeenCalledWith(
      expect.objectContaining({
        action: JobActivityAction.Completed,
        details: expect.objectContaining({
          job: ScheduledJob.FiscalCalendarSync,
          verified: 12,
        }),
      }),
    );

    enabled.syncService.syncYear.mockRejectedValueOnce(new Error('timeout'));
    await enabled.job.run();
    expect(enabled.activity.recordJob).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: JobActivityAction.Failed,
        error: 'timeout',
      }),
    );

    enabled.runExclusive.mockRejectedValueOnce(new Error('lock failure'));
    await enabled.job.run();
    expect(enabled.activity.recordJob).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: JobActivityAction.Failed,
        error: 'lock failure',
      }),
    );
  });
});
