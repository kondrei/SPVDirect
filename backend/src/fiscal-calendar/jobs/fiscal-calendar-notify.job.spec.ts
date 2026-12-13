import type { ConfigService } from '@nestjs/config';
import type { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import {
  JobActivityAction,
  ScheduledJob,
} from '../../api-logs/dto/api-log.enums.js';
import { FISCAL_CALENDAR_NOTIFY_LOCK_KEY } from '../../common/constants.js';
import type { Env } from '../../config/env.validation.js';
import type { AdvisoryLockRepository } from '../../database/repositories/advisory-lock.repository.js';
import { fakeActivityLogs } from '../../testing/activity-logs.js';
import type { FiscalNotificationDispatchService } from '../services/fiscal-notification-dispatch.service.js';
import { FiscalCalendarNotifyJob } from './fiscal-calendar-notify.job.js';

function makeJob(enabled = true) {
  const configService = {
    get: vi.fn((key: keyof Env) =>
      key === 'FISCAL_NOTIFICATIONS_ENABLED' ? enabled : undefined,
    ),
  } as unknown as ConfigService<Env, true>;
  const runExclusive = vi.fn((_k: number, work: () => Promise<void>) =>
    work(),
  );
  const lock = { runExclusive } as unknown as AdvisoryLockRepository;
  const dispatch = {
    runDailyDispatch: vi.fn().mockResolvedValue({
      accountants: 3,
      snsSent: 2,
      clientEmailsSent: 1,
      failed: 0,
    }),
  };
  const activity = {
    ...fakeActivityLogs(),
    recordJob: vi.fn().mockResolvedValue(undefined),
  };

  return {
    job: new FiscalCalendarNotifyJob(
      configService,
      lock,
      dispatch as unknown as FiscalNotificationDispatchService,
      activity as unknown as ActivityLogsService,
    ),
    runExclusive,
    dispatch,
    activity,
  };
}

describe('FiscalCalendarNotifyJob', () => {
  it('does nothing when FISCAL_NOTIFICATIONS_ENABLED is false', async () => {
    const { job, runExclusive } = makeJob(false);
    await job.run();
    expect(runExclusive).not.toHaveBeenCalled();
  });

  it('runs inside advisory lock and records job completion or failure', async () => {
    const { job, runExclusive, dispatch, activity } = makeJob(true);
    await job.run();

    expect(runExclusive).toHaveBeenCalledWith(
      FISCAL_CALENDAR_NOTIFY_LOCK_KEY,
      expect.any(Function),
    );
    expect(activity.recordJob).toHaveBeenCalledWith(
      expect.objectContaining({
        action: JobActivityAction.Completed,
        details: expect.objectContaining({
          job: ScheduledJob.FiscalCalendarNotify,
          snsSent: 2,
          clientEmailsSent: 1,
        }),
      }),
    );

    dispatch.runDailyDispatch.mockRejectedValueOnce(new Error('db down'));
    await job.run();
    expect(activity.recordJob).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: JobActivityAction.Failed,
        error: 'db down',
      }),
    );

    runExclusive.mockRejectedValueOnce(new Error('lock failure'));
    await job.run();
    expect(activity.recordJob).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: JobActivityAction.Failed,
        error: 'lock failure',
      }),
    );
  });
});
