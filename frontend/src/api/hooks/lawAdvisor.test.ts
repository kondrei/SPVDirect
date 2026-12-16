import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LlmProvider } from '../enums';
import { parseSseBlock, streamLawAdvisor } from './lawAdvisor';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('parseSseBlock', () => {
  it('parses event and multi-line data fields and ignores comment lines', () => {
    expect(
      parseSseBlock(': keepalive\nevent: chunk\ndata: {"text":"Salut"}\n'),
    ).toEqual({
      event: 'chunk',
      data: '{"text":"Salut"}',
    });
    expect(parseSseBlock(': only comment')).toBeNull();
  });
});

describe('streamLawAdvisor', () => {
  it('streams chunks across split TCP frames and delivers the final done answer', async () => {
    const encoder = new TextEncoder();
    const doneAnswer = {
      answer: 'Cota standard este 19%.',
      citations: [],
      webSources: [],
      warnings: [],
      corpus: {
        lawEdition: 'LEGEA nr. 204/2026',
        normsEdition: null,
        asOfYear: 2026,
        fetchedAt: '2026-12-11T10:00:00.000Z',
      },
      disclaimer: 'Orientativ.',
      provider: LlmProvider.Gemini,
      model: 'gemini-3.8-flash',
      usage: { inputTokens: 100, outputTokens: 20 },
    };

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('event: chunk\ndata: {"text":"Cota '),
        );
        controller.enqueue(
          encoder.encode(
            `standard "}\n\nevent: chunk\ndata: {"text":"este 19%."}\n\nevent: done\ndata: ${JSON.stringify(doneAnswer)}\n\n`,
          ),
        );
        controller.close();
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/event-stream' }),
        body: stream,
      }),
    );

    const chunks: string[] = [];
    let finalResult: unknown = null;

    await streamLawAdvisor({
      accountantId: 1,
      input: { question: 'Care este cota standard de TVA?' },
      onChunk: (d) => chunks.push(d),
      onDone: (ans) => {
        finalResult = ans;
      },
    });

    expect(chunks).toEqual(['Cota standard ', 'este 19%.']);
    expect(finalResult).toEqual(doneAnswer);
  });

  it('surfaces SSE error events as ApiError with the Romanian message', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'event: error\ndata: {"message":"Serviciul AI este indisponibil momentan."}\n\n',
          ),
        );
        controller.close();
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/event-stream' }),
        body: stream,
      }),
    );

    await expect(
      streamLawAdvisor({
        accountantId: 1,
        input: { question: 'Care este cota standard de TVA?', sessionId: 44 },
        onChunk: vi.fn(),
        onDone: vi.fn(),
      }),
    ).rejects.toThrow('Serviciul AI este indisponibil momentan.');

    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/accountants/1/law-advisor/ask/stream',
      expect.objectContaining({
        body: JSON.stringify({
          question: 'Care este cota standard de TVA?',
          sessionId: 44,
        }),
      }),
    );
  });
});
