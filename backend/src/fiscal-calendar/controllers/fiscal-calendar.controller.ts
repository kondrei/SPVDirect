import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AccountantParamGuard } from '../../auth/guards/accountant-param.guard.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { ParseIdPipe } from '../../common/parse-id.pipe.js';
import {
  FiscalCalendarQueryDto,
  UpcomingCalendarQueryDto,
} from '../dto/fiscal-calendar.dto.js';
import { FiscalObligationCode } from '../dto/fiscal-calendar.enums.js';
import { ParseIsoDatePipe } from '../dto/parse-iso-date.pipe.js';
import { ParseObligationCodePipe } from '../dto/parse-obligation-code.pipe.js';
import { FiscalCalendarService } from '../services/fiscal-calendar.service.js';

@Controller('accountants/:accountantId/fiscal-calendar')
@UseGuards(JwtAuthGuard, AccountantParamGuard)
export class FiscalCalendarController {
  constructor(private readonly fiscalCalendarService: FiscalCalendarService) {}

  @Get()
  getMonth(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Query() query: FiscalCalendarQueryDto,
  ) {
    return this.fiscalCalendarService.getMonthCalendar(accountantId, query);
  }

  @Get('upcoming')
  getUpcoming(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Query() query: UpcomingCalendarQueryDto,
  ) {
    return this.fiscalCalendarService.getUpcoming(accountantId, query.days);
  }

  @Post('obligations/:obligationCode/:dueDate/companies/:companyId/complete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async markCompleted(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Param('obligationCode', ParseObligationCodePipe)
    obligationCode: FiscalObligationCode,
    @Param('dueDate', ParseIsoDatePipe) dueDate: string,
    @Param('companyId', ParseIdPipe) companyId: number,
  ): Promise<void> {
    await this.fiscalCalendarService.markCompleted(
      accountantId,
      obligationCode,
      dueDate,
      companyId,
    );
  }

  @Delete('obligations/:obligationCode/:dueDate/companies/:companyId/complete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unmarkCompleted(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Param('obligationCode', ParseObligationCodePipe)
    obligationCode: FiscalObligationCode,
    @Param('dueDate', ParseIsoDatePipe) dueDate: string,
    @Param('companyId', ParseIdPipe) companyId: number,
  ): Promise<void> {
    await this.fiscalCalendarService.unmarkCompleted(
      accountantId,
      obligationCode,
      dueDate,
      companyId,
    );
  }
}
