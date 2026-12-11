import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { AccountantParamGuard } from '../../auth/guards/accountant-param.guard.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { ParseIdPipe } from '../../common/parse-id.pipe.js';
import { paramPipes } from '../../testing/param-pipes.js';
import { FiscalObligationCode } from '../dto/fiscal-calendar.enums.js';
import { ParseIsoDatePipe } from '../dto/parse-iso-date.pipe.js';
import { ParseObligationCodePipe } from '../dto/parse-obligation-code.pipe.js';
import type { FiscalCalendarService } from '../services/fiscal-calendar.service.js';
import { FiscalCalendarController } from './fiscal-calendar.controller.js';

describe('FiscalCalendarController', () => {
  it('protects all routes with JwtAuthGuard and AccountantParamGuard', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      FiscalCalendarController,
    ) as unknown[];
    expect(guards).toEqual([JwtAuthGuard, AccountantParamGuard]);
  });

  it('attaches ParseIdPipe, ParseObligationCodePipe, and ParseIsoDatePipe to params', () => {
    expect(
      paramPipes(FiscalCalendarController, 'getCalendar', 'accountantId'),
    ).toEqual([ParseIdPipe]);
    expect(
      paramPipes(FiscalCalendarController, 'getUpcoming', 'accountantId'),
    ).toEqual([ParseIdPipe]);
    expect(
      paramPipes(FiscalCalendarController, 'markCompleted', 'accountantId'),
    ).toEqual([ParseIdPipe]);
    expect(
      paramPipes(FiscalCalendarController, 'markCompleted', 'obligationCode'),
    ).toEqual([ParseObligationCodePipe]);
    expect(
      paramPipes(FiscalCalendarController, 'markCompleted', 'dueDate'),
    ).toEqual([ParseIsoDatePipe]);
    expect(
      paramPipes(FiscalCalendarController, 'markCompleted', 'companyId'),
    ).toEqual([ParseIdPipe]);
    expect(
      paramPipes(FiscalCalendarController, 'unmarkCompleted', 'companyId'),
    ).toEqual([ParseIdPipe]);
  });

  it('forwards calls with accountantId to FiscalCalendarService', async () => {
    const service = {
      getCalendar: vi.fn().mockResolvedValue({ page: 1, limit: 10, total: 0 }),
      getUpcoming: vi.fn().mockResolvedValue({ totalPendingObligations: 1 }),
      markCompleted: vi.fn().mockResolvedValue(undefined),
      unmarkCompleted: vi.fn().mockResolvedValue(undefined),
    };
    const controller = new FiscalCalendarController(
      service as unknown as FiscalCalendarService,
    );

    await controller.getCalendar(4, { page: 2, limit: 10, search: '300' });
    expect(service.getCalendar).toHaveBeenCalledWith(4, {
      page: 2,
      limit: 10,
      search: '300',
    });

    await controller.getUpcoming(4, { days: 14 });
    expect(service.getUpcoming).toHaveBeenCalledWith(4, 14);

    await controller.markCompleted(
      4,
      FiscalObligationCode.D300Monthly,
      '2026-03-25',
      9,
    );
    expect(service.markCompleted).toHaveBeenCalledWith(
      4,
      FiscalObligationCode.D300Monthly,
      '2026-03-25',
      9,
    );

    await controller.unmarkCompleted(
      4,
      FiscalObligationCode.D300Monthly,
      '2026-03-25',
      9,
    );
    expect(service.unmarkCompleted).toHaveBeenCalledWith(
      4,
      FiscalObligationCode.D300Monthly,
      '2026-03-25',
      9,
    );
  });
});
