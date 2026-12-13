import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AccountantParamGuard } from '../auth/guards/accountant-param.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { LAW_ADVISOR_THROTTLE } from '../common/constants.js';
import { ParseIdPipe } from '../common/parse-id.pipe.js';
import { AskLawAdvisorDto } from './dto/ask-law-advisor.dto.js';
import type {
  LawAdvisorAnswer,
  LawSourceSummary,
} from './dto/law-advisor.types.js';
import { LawAdvisorService } from './services/law-advisor.service.js';

@Controller('accountants/:accountantId/law-advisor')
@UseGuards(JwtAuthGuard, AccountantParamGuard)
export class LawAdvisorController {
  constructor(private readonly lawAdvisorService: LawAdvisorService) {}

  @Get('sources')
  sources(
    @Param('accountantId', ParseIdPipe) _accountantId: number,
  ): Promise<LawSourceSummary[]> {
    return this.lawAdvisorService.listSources();
  }

  @Post('ask')
  @HttpCode(HttpStatus.OK)
  @Throttle(LAW_ADVISOR_THROTTLE)
  ask(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Body() dto: AskLawAdvisorDto,
  ): Promise<LawAdvisorAnswer> {
    return this.lawAdvisorService.ask(accountantId, dto);
  }
}
