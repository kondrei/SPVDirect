import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AccountantParamGuard } from '../auth/guards/accountant-param.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { LAW_ADVISOR_THROTTLE } from '../common/constants.js';
import { errorMessage } from '../common/logging/request-log.js';
import { ParseIdPipe } from '../common/parse-id.pipe.js';
import { AskLawAdvisorDto } from './dto/ask-law-advisor.dto.js';
import { LAW_ADVISOR_UPSTREAM_ERROR_MESSAGE } from './dto/law-advisor.constants.js';
import { LawAdvisorStreamEvent } from './dto/law-advisor.enums.js';
import type {
  LawAdvisorAnswer,
  LawSourceSummary,
} from './dto/law-advisor.types.js';
import { LawAdvisorService } from './services/law-advisor.service.js';

function writeSseEvent(
  res: Response,
  signal: AbortSignal,
  event: LawAdvisorStreamEvent,
  payload: unknown,
): void {
  if (signal.aborted || res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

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

  @Post('ask/stream')
  @HttpCode(HttpStatus.OK)
  @Throttle(LAW_ADVISOR_THROTTLE)
  async askStream(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Body() dto: AskLawAdvisorDto,
    @Res() res: Response,
  ): Promise<void> {
    const prepared = await this.lawAdvisorService.prepareAsk(accountantId, dto);

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    res.status(HttpStatus.OK);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    try {
      const answer = await this.lawAdvisorService.streamPreparedAsk(
        accountantId,
        prepared,
        {
          signal: abortController.signal,
          onChunk: (text) =>
            writeSseEvent(res, abortController.signal, LawAdvisorStreamEvent.Chunk, {
              text,
            }),
        },
      );
      writeSseEvent(
        res,
        abortController.signal,
        LawAdvisorStreamEvent.Done,
        answer,
      );
    } catch (error) {
      if (!abortController.signal.aborted) {
        const message =
          error instanceof HttpException
            ? errorMessage(error)
            : LAW_ADVISOR_UPSTREAM_ERROR_MESSAGE;
        writeSseEvent(
          res,
          abortController.signal,
          LawAdvisorStreamEvent.Error,
          { message },
        );
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  }
}
