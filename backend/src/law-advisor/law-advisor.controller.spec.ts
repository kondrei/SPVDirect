import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { AccountantParamGuard } from '../auth/guards/accountant-param.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { LAW_ADVISOR_THROTTLE } from '../common/constants.js';
import { ParseIdPipe } from '../common/parse-id.pipe.js';
import { paramPipes } from '../testing/param-pipes.js';
import { AskLawAdvisorDto } from './dto/ask-law-advisor.dto.js';
import { LawAdvisorController } from './law-advisor.controller.js';
import type { LawAdvisorService } from './services/law-advisor.service.js';

describe('LawAdvisorController', () => {
  it('protects all routes with JwtAuthGuard and AccountantParamGuard, parses accountantId, and throttles ask', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, LawAdvisorController);
    expect(guards).toEqual([JwtAuthGuard, AccountantParamGuard]);
    expect(paramPipes(LawAdvisorController, 'sources', 'accountantId')).toEqual([
      ParseIdPipe,
    ]);
    expect(paramPipes(LawAdvisorController, 'ask', 'accountantId')).toEqual([
      ParseIdPipe,
    ]);

    const askHandler = Object.getOwnPropertyDescriptor(
      LawAdvisorController.prototype,
      'ask',
    )?.value as object;
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', askHandler)).toBe(
      LAW_ADVISOR_THROTTLE.default.limit,
    );
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', askHandler)).toBe(
      LAW_ADVISOR_THROTTLE.default.ttl,
    );
  });

  it('delegates sources and ask calls to LawAdvisorService', async () => {
    const listSources = vi.fn().mockResolvedValue([]);
    const ask = vi.fn().mockResolvedValue({ answer: 'ok' });
    const lawAdvisorService = {
      listSources,
      ask,
    } as unknown as LawAdvisorService;

    const controller = new LawAdvisorController(lawAdvisorService);
    await controller.sources(42);
    await controller.ask(42, { question: 'Care sunt cotele de TVA?' });

    expect(listSources).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith(42, {
      question: 'Care sunt cotele de TVA?',
    });
  });
});

describe('AskLawAdvisorDto', () => {
  it('accepts valid Romanian questions (trimming surrounding spaces) and optional maxSources / useWebSearch', async () => {
    const dto = plainToInstance(AskLawAdvisorDto, {
      question:
        '  Care este termenul de emitere a facturii conform art. 319?  ',
      maxSources: 5,
      useWebSearch: false,
    });
    expect(dto.question).toBe(
      'Care este termenul de emitere a facturii conform art. 319?',
    );
    expect(await validate(dto)).toEqual([]);
  });

  it('rejects whitespace-only or too-short questions after trimming and out-of-range maxSources', async () => {
    const blank = plainToInstance(AskLawAdvisorDto, { question: '     ' });
    expect((await validate(blank)).map((e) => e.property)).toEqual(['question']);

    const paddedShort = plainToInstance(AskLawAdvisorDto, {
      question: '  TVA  ',
      maxSources: 25,
    });
    expect((await validate(paddedShort)).map((e) => e.property)).toEqual([
      'question',
      'maxSources',
    ]);
  });
});
