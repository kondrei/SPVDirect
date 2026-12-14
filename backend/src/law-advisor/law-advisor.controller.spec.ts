import { EventEmitter } from 'node:events';
import { ServiceUnavailableException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { AccountantParamGuard } from '../auth/guards/accountant-param.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { LAW_ADVISOR_THROTTLE } from '../common/constants.js';
import { ParseIdPipe } from '../common/parse-id.pipe.js';
import { paramPipes } from '../testing/param-pipes.js';
import { AskLawAdvisorDto } from './dto/ask-law-advisor.dto.js';
import { LAW_ADVISOR_UPSTREAM_ERROR_MESSAGE } from './dto/law-advisor.constants.js';
import { LlmProvider } from './dto/law-advisor.enums.js';
import { LawAdvisorController } from './law-advisor.controller.js';
import type { LawAdvisorService } from './services/law-advisor.service.js';

function createFakeSseResponse() {
  const emitter = new EventEmitter();
  const headers: Record<string, string> = {};
  const chunks: string[] = [];
  let statusCode = 200;
  let headersFlushed = false;
  let writableEnded = false;

  const res = Object.assign(emitter, {
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(key: string, value: string) {
      headers[key.toLowerCase()] = value;
      return res;
    },
    flushHeaders() {
      headersFlushed = true;
    },
    write(chunk: string) {
      chunks.push(chunk);
      return true;
    },
    end() {
      writableEnded = true;
      return res;
    },
    get writableEnded() {
      return writableEnded;
    },
    get statusCode() {
      return statusCode;
    },
  });

  return {
    res: res as unknown as Response,
    emitter,
    headers,
    chunks,
    isFlushed: () => headersFlushed,
    isEnded: () => writableEnded,
  };
}

describe('LawAdvisorController', () => {
  it('protects all routes with JwtAuthGuard and AccountantParamGuard, parses accountantId, and throttles ask and askStream', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, LawAdvisorController);
    expect(guards).toEqual([JwtAuthGuard, AccountantParamGuard]);
    expect(paramPipes(LawAdvisorController, 'sources', 'accountantId')).toEqual([
      ParseIdPipe,
    ]);
    expect(paramPipes(LawAdvisorController, 'ask', 'accountantId')).toEqual([
      ParseIdPipe,
    ]);
    expect(
      paramPipes(LawAdvisorController, 'askStream', 'accountantId'),
    ).toEqual([ParseIdPipe]);

    for (const methodName of ['ask', 'askStream'] as const) {
      const handler = Object.getOwnPropertyDescriptor(
        LawAdvisorController.prototype,
        methodName,
      )?.value as object;
      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(
        LAW_ADVISOR_THROTTLE.default.limit,
      );
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(
        LAW_ADVISOR_THROTTLE.default.ttl,
      );
    }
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

  it('streams SSE chunk events followed by a done metadata event with citations and token usage', async () => {
    const finalAnswer = {
      answer: 'Cota standard este 19%.',
      citations: [
        {
          article: 'Art. 291',
          paragraph: 'alin. (1)',
          heading: 'TITLUL VII',
          isMethodologicalNorm: false,
          isTransitional: false,
          excerpt: 'Cota standard este 19%.',
          sourceUrl: 'https://static.anaf.ro/cod.htm',
          documentTitle: 'Codul Fiscal',
        },
      ],
      webSources: [],
      warnings: [],
      corpus: {
        lawEdition: 'LEGEA nr. 204/2026',
        normsEdition: null,
        asOfYear: 2026,
        fetchedAt: '2026-12-11T10:00:00.000Z',
      },
      disclaimer: 'Răspuns orientativ.',
      provider: LlmProvider.Gemini,
      model: 'gemini-3.8-flash',
      usage: { inputTokens: 840, outputTokens: 55 },
    };

    const prepareAsk = vi.fn().mockResolvedValue({ question: 'Cote TVA?' });
    const streamPreparedAsk = vi
      .fn()
      .mockImplementation(
        async (
          _accountantId: number,
          _prepared: unknown,
          callbacks: { onChunk: (delta: string) => void },
        ) => {
          callbacks.onChunk('Cota standard ');
          callbacks.onChunk('este 19%.');
          return finalAnswer;
        },
      );

    const controller = new LawAdvisorController({
      prepareAsk,
      streamPreparedAsk,
    } as unknown as LawAdvisorService);

    const fake = createFakeSseResponse();
    await controller.askStream(
      42,
      { question: 'Care sunt cotele de TVA?' },
      fake.res,
    );

    expect(fake.headers['content-type']).toBe(
      'text/event-stream; charset=utf-8',
    );
    expect(fake.headers['cache-control']).toBe('no-cache, no-transform');
    expect(fake.isFlushed()).toBe(true);
    expect(fake.isEnded()).toBe(true);
    expect(fake.chunks).toEqual([
      'event: chunk\ndata: {"text":"Cota standard "}\n\n',
      'event: chunk\ndata: {"text":"este 19%."}\n\n',
      `event: done\ndata: ${JSON.stringify(finalAnswer)}\n\n`,
    ]);
  });

  it('emits an SSE error event if streaming fails after headers are flushed, and propagates preflight 503 before headers', async () => {
    const prepareAsk = vi
      .fn()
      .mockRejectedValueOnce(new ServiceUnavailableException('Neconfigurat.'))
      .mockResolvedValueOnce({ question: 'Cote TVA?' });
    const streamPreparedAsk = vi
      .fn()
      .mockRejectedValueOnce(
        new ServiceUnavailableException(LAW_ADVISOR_UPSTREAM_ERROR_MESSAGE),
      );

    const controller = new LawAdvisorController({
      prepareAsk,
      streamPreparedAsk,
    } as unknown as LawAdvisorService);

    const preflightRes = createFakeSseResponse();
    await expect(
      controller.askStream(42, { question: 'Care sunt cotele?' }, preflightRes.res),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(preflightRes.isFlushed()).toBe(false);

    const streamErrRes = createFakeSseResponse();
    await controller.askStream(
      42,
      { question: 'Care sunt cotele?' },
      streamErrRes.res,
    );
    expect(streamErrRes.chunks).toEqual([
      `event: error\ndata: ${JSON.stringify({ message: LAW_ADVISOR_UPSTREAM_ERROR_MESSAGE })}\n\n`,
    ]);
    expect(streamErrRes.isEnded()).toBe(true);
  });

  it('aborts the upstream stream signal when the client closes the connection early', async () => {
    let capturedSignal: AbortSignal | undefined;
    const prepareAsk = vi.fn().mockResolvedValue({ question: 'Cote TVA?' });
    const fake = createFakeSseResponse();
    const streamPreparedAsk = vi
      .fn()
      .mockImplementation(
        async (
          _id: number,
          _prep: unknown,
          callbacks: { onChunk: (t: string) => void; signal?: AbortSignal },
        ) => {
          capturedSignal = callbacks.signal;
          callbacks.onChunk('Primul fragment');
          fake.emitter.emit('close');
          throw new Error('AbortError');
        },
      );

    const controller = new LawAdvisorController({
      prepareAsk,
      streamPreparedAsk,
    } as unknown as LawAdvisorService);

    await controller.askStream(42, { question: 'Care sunt cotele?' }, fake.res);

    expect(capturedSignal?.aborted).toBe(true);
    expect(fake.chunks).toEqual([
      'event: chunk\ndata: {"text":"Primul fragment"}\n\n',
    ]);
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
