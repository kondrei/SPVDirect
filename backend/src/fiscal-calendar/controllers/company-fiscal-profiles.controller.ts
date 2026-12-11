import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AccountantParamGuard } from '../../auth/guards/accountant-param.guard.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { ANAF_LOOKUP_THROTTLE } from '../../common/constants.js';
import { ParseIdPipe } from '../../common/parse-id.pipe.js';
import {
  BulkUpdateFiscalProfilesDto,
  UpdateCompanyFiscalProfileDto,
} from '../dto/fiscal-calendar.dto.js';
import { CompanyFiscalProfileService } from '../services/company-fiscal-profile.service.js';

@Controller('accountants/:accountantId/companies')
@UseGuards(JwtAuthGuard, AccountantParamGuard)
export class CompanyFiscalProfilesController {
  constructor(
    private readonly companyFiscalProfileService: CompanyFiscalProfileService,
  ) {}

  @Patch('fiscal-profiles/bulk')
  bulkUpdate(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Body() body: BulkUpdateFiscalProfilesDto,
  ) {
    return this.companyFiscalProfileService.bulkUpdate(accountantId, body);
  }

  @Get(':companyId/fiscal-profile')
  get(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Param('companyId', ParseIdPipe) companyId: number,
  ) {
    return this.companyFiscalProfileService.get(accountantId, companyId);
  }

  @Patch(':companyId/fiscal-profile')
  update(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Param('companyId', ParseIdPipe) companyId: number,
    @Body() body: UpdateCompanyFiscalProfileDto,
  ) {
    return this.companyFiscalProfileService.update(
      accountantId,
      companyId,
      body,
    );
  }

  @Post(':companyId/fiscal-profile/refresh-anaf')
  @HttpCode(HttpStatus.OK)
  @Throttle(ANAF_LOOKUP_THROTTLE)
  refreshFromAnaf(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Param('companyId', ParseIdPipe) companyId: number,
  ) {
    return this.companyFiscalProfileService.refreshFromAnaf(
      accountantId,
      companyId,
    );
  }
}
