import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { AccountantParamGuard } from '../../auth/guards/accountant-param.guard.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { ParseIdPipe } from '../../common/parse-id.pipe.js';
import { paramPipes } from '../../testing/param-pipes.js';
import type { NotificationSettingsService } from '../services/notification-settings.service.js';
import { NotificationSettingsController } from './notification-settings.controller.js';

describe('NotificationSettingsController', () => {
  it('protects routes with JwtAuthGuard and AccountantParamGuard', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      NotificationSettingsController,
    ) as unknown[];
    expect(guards).toEqual([JwtAuthGuard, AccountantParamGuard]);
  });

  it('attaches ParseIdPipe on accountantId for every route', () => {
    expect(
      paramPipes(NotificationSettingsController, 'get', 'accountantId'),
    ).toEqual([ParseIdPipe]);
    expect(
      paramPipes(NotificationSettingsController, 'update', 'accountantId'),
    ).toEqual([ParseIdPipe]);
    expect(
      paramPipes(
        NotificationSettingsController,
        'resendConfirmation',
        'accountantId',
      ),
    ).toEqual([ParseIdPipe]);
    expect(
      paramPipes(NotificationSettingsController, 'sendTest', 'accountantId'),
    ).toEqual([ParseIdPipe]);
  });

  it('forwards calls to NotificationSettingsService', async () => {
    const service = {
      get: vi.fn().mockResolvedValue({ snsEmailEnabled: false }),
      update: vi.fn().mockResolvedValue({ snsEmailEnabled: true }),
      resendConfirmation: vi.fn().mockResolvedValue({ snsEmailEnabled: true }),
      sendTestNotification: vi.fn().mockResolvedValue({ messageId: 'm-1' }),
    };
    const controller = new NotificationSettingsController(
      service as unknown as NotificationSettingsService,
    );

    await controller.get(3);
    expect(service.get).toHaveBeenCalledWith(3);

    await controller.update(3, { snsEmailEnabled: true });
    expect(service.update).toHaveBeenCalledWith(3, { snsEmailEnabled: true });

    await controller.resendConfirmation(3);
    expect(service.resendConfirmation).toHaveBeenCalledWith(3);

    await controller.sendTest(3);
    expect(service.sendTestNotification).toHaveBeenCalledWith(3);
  });
});
