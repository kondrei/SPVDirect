import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { AccountantParamGuard } from '../../auth/guards/accountant-param.guard.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { ParseIdPipe } from '../../common/parse-id.pipe.js';
import { paramPipes } from '../../testing/param-pipes.js';
import type { CompanyFiscalProfileService } from '../services/company-fiscal-profile.service.js';
import { CompanyFiscalProfilesController } from './company-fiscal-profiles.controller.js';

describe('CompanyFiscalProfilesController', () => {
  it('protects routes with JwtAuthGuard and AccountantParamGuard', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      CompanyFiscalProfilesController,
    ) as unknown[];
    expect(guards).toEqual([JwtAuthGuard, AccountantParamGuard]);
  });

  it('attaches ParseIdPipe to accountantId and companyId params', () => {
    expect(
      paramPipes(CompanyFiscalProfilesController, 'bulkUpdate', 'accountantId'),
    ).toEqual([ParseIdPipe]);
    expect(
      paramPipes(CompanyFiscalProfilesController, 'get', 'companyId'),
    ).toEqual([ParseIdPipe]);
    expect(
      paramPipes(CompanyFiscalProfilesController, 'update', 'companyId'),
    ).toEqual([ParseIdPipe]);
    expect(
      paramPipes(CompanyFiscalProfilesController, 'refreshFromAnaf', 'companyId'),
    ).toEqual([ParseIdPipe]);
  });

  it('forwards bulkUpdate, get, update, and refreshFromAnaf with accountantId', async () => {
    const service = {
      bulkUpdate: vi.fn().mockResolvedValue({ count: 2 }),
      get: vi.fn().mockResolvedValue({ companyId: 7 }),
      update: vi.fn().mockResolvedValue({ companyId: 7 }),
      refreshFromAnaf: vi.fn().mockResolvedValue({ companyId: 7 }),
    };
    const controller = new CompanyFiscalProfilesController(
      service as unknown as CompanyFiscalProfileService,
    );

    await controller.bulkUpdate(2, { companyIds: [7, 8], confirm: true });
    expect(service.bulkUpdate).toHaveBeenCalledWith(2, {
      companyIds: [7, 8],
      confirm: true,
    });

    await controller.get(2, 7);
    expect(service.get).toHaveBeenCalledWith(2, 7);

    await controller.update(2, 7, { hasOss: true });
    expect(service.update).toHaveBeenCalledWith(2, 7, { hasOss: true });

    await controller.refreshFromAnaf(2, 7);
    expect(service.refreshFromAnaf).toHaveBeenCalledWith(2, 7);
  });
});
