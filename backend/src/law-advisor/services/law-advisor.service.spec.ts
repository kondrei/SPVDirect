import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env.validation.js';
import {
  LAW_ADVISOR_DISCLAIMER,
  LAW_ADVISOR_EMBEDDING_MISMATCH_MESSAGE,
  LAW_ADVISOR_NO_MATCH_ANSWER,
  LAW_ADVISOR_NO_SOURCES_MESSAGE,
  LAW_ADVISOR_SYSTEM_PROMPT,
  LAW_ADVISOR_UNCONFIGURED_MESSAGE,
  LAW_CHUNKER_VERSION,
  LAW_WARNING_OUTDATED_PARSER,
  LAW_WARNING_TRANSITIONAL_SOURCES,
} from '../dto/law-advisor.constants.js';
import {
  EmbeddingProviderName,
  LawAdvisorMessageRole,
  LawCode,
  LawDocumentKey,
  LlmProvider,
} from '../dto/law-advisor.enums.js';
import type { HybridSearchHit } from '../dto/law-advisor.types.js';
import type { LawDocument } from '../law-document.entity.js';
import type { EmbeddingProvider } from '../providers/embedding.provider.js';
import type { LlmChatProvider } from '../providers/llm-chat.provider.js';
import type { LawChunkRepository } from '../repositories/law-chunk.repository.js';
import type { LawDocumentRepository } from '../repositories/law-document.repository.js';
import type { LawAdvisorSessionsService } from './law-advisor-sessions.service.js';
import {
  extractArticleRefs,
  extractQuestionYears,
  LawAdvisorService,
} from './law-advisor.service.js';

function makeDoc(overrides: Partial<LawDocument> = {}): LawDocument {
  return {
    id: 1,
    key: LawDocumentKey.CodFiscal,
    title: 'Codul Fiscal',
    sourceUrl:
      'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme_2023.htm',
    sourceHash: 'abc',
    fetchedAt: new Date(),
    lawEdition: 'LEGEA nr. 204/2026',
    normsEdition: 'Hotărârea Guvernului nr. 602/2025',
    asOfYear: 2026,
    chunkerVersion: LAW_CHUNKER_VERSION,
    embeddingProvider: EmbeddingProviderName.Gemini,
    embeddingModel: 'gemini-embedding-2',
    embeddingDimensions: 768,
    chunkCount: 1200,
    ingestedAt: new Date('2026-12-11T10:00:00.000Z'),
    createdAt: new Date('2026-12-11T10:00:00.000Z'),
    updatedAt: new Date('2026-12-11T10:00:00.000Z'),
    ...overrides,
  };
}

function makeHit(overrides: Partial<HybridSearchHit> = {}): HybridSearchHit {
  return {
    chunkId: 42,
    documentId: 1,
    documentKey: LawDocumentKey.CodFiscal,
    documentTitle: 'Codul Fiscal',
    sourceUrl:
      'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme_2023.htm',
    sourceHash: 'abc',
    documentFetchedAt: new Date('2026-12-11T10:00:00.000Z'),
    lawEdition: 'LEGEA nr. 204/2026',
    normsEdition: 'Hotărârea Guvernului nr. 602/2025',
    asOfYear: 2026,
    lawCode: LawCode.CodFiscal,
    title: 'TITLUL VII',
    chapter: 'CAPITOLUL XII',
    section: '',
    articleRef: 'Art. 319',
    paragraphRef: 'alin. (16)',
    headingPath: 'TITLUL VII [modificat] · CAPITOLUL XII',
    isMethodologicalNorm: false,
    isTransitional: false,
    referencedYears: [],
    effectiveFrom: null,
    effectiveTo: null,
    content:
      '[Legea nr. 227/2015 · TITLUL VII [modificat] · Art. 319 · alin. (16)]\nART. 319 (16) Termenul este data de 15.',
    contentHash: 'hit-hash-42',
    score: 0.08,
    ...overrides,
  };
}

describe('extractArticleRefs and extractQuestionYears', () => {
  it('extracts and deduplicates article references including Romanian inflected forms', () => {
    expect(
      extractArticleRefs(
        'Conform articolului 319, art. 319 și articolul 291^1 sau Art 319 alin. (16)?',
      ),
    ).toEqual(['Art. 319', 'Art. 291^1']);
  });

  it('extracts target fiscal years while ignoring act-number years such as Legea nr. 227/2015 or H.G. 1/2016', () => {
    expect(
      extractQuestionYears(
        'Potrivit art. 52 din Legea nr. 227/2015 și H.G. nr. 1/2016, care este plafonul micro în anul 2026?',
      ),
    ).toEqual([2026]);
  });
});

describe('LawAdvisorService', () => {
  let configValues: Record<string, unknown>;
  let isChatConfigured: ReturnType<typeof vi.fn>;
  let isEmbeddingConfigured: ReturnType<typeof vi.fn>;
  let generateAnswer: ReturnType<typeof vi.fn>;
  let streamAnswer: ReturnType<typeof vi.fn>;
  let embedText: ReturnType<typeof vi.fn>;
  let listAllDocs: ReturnType<typeof vi.fn>;
  let hybridSearch: ReturnType<typeof vi.fn>;
  let loadHistoryForSession: ReturnType<typeof vi.fn>;
  let recordExchange: ReturnType<typeof vi.fn>;
  let service: LawAdvisorService;

  beforeEach(() => {
    configValues = { LAW_ADVISOR_WEB_SEARCH_ENABLED: false };
    const configService = {
      get: vi.fn((key: string) => configValues[key]),
    } as unknown as ConfigService<Env, true>;

    isChatConfigured = vi.fn().mockReturnValue(true);
    generateAnswer = vi.fn().mockResolvedValue({
      text: 'Conform art. 319 alin. (16), factura se emite până pe data de 15.',
      model: 'gemini-3.8-flash',
      provider: LlmProvider.Gemini,
      usage: { inputTokens: 1200, outputTokens: 90 },
      webSources: [],
      toolCalls: [],
    });
    streamAnswer = vi.fn().mockImplementation(
      async (req: { onChunk: (t: string) => void }) => {
        req.onChunk('Conform art. 319 ');
        req.onChunk('alin. (16), factura se emite până pe data de 15.');
        return {
          text: 'Conform art. 319 alin. (16), factura se emite până pe data de 15.',
          model: 'gemini-3.8-flash',
          provider: LlmProvider.Gemini,
          usage: { inputTokens: 1200, outputTokens: 90 },
          webSources: [],
          toolCalls: [],
        };
      },
    );
    const llmChatProvider = {
      isConfigured: isChatConfigured,
      metadata: vi.fn().mockReturnValue({
        provider: LlmProvider.Gemini,
        model: 'gemini-3.8-flash',
      }),
      generateAnswer,
      streamAnswer,
    } as unknown as LlmChatProvider;

    isEmbeddingConfigured = vi.fn().mockReturnValue(true);
    embedText = vi
      .fn()
      .mockResolvedValue(Array.from({ length: 768 }, () => 0.1));
    const embeddingProvider = {
      isConfigured: isEmbeddingConfigured,
      metadata: vi.fn().mockReturnValue({
        provider: EmbeddingProviderName.Gemini,
        model: 'gemini-embedding-2',
        dimensions: 768,
      }),
      embedText,
      embedTexts: vi.fn(),
    } as unknown as EmbeddingProvider;

    listAllDocs = vi.fn().mockResolvedValue([
      makeDoc({ fetchedAt: new Date('2026-12-11T10:00:00.000Z') }),
    ]);
    const lawDocumentRepository = {
      listAll: listAllDocs,
    } as unknown as LawDocumentRepository;

    hybridSearch = vi.fn().mockResolvedValue([makeHit()]);
    const lawChunkRepository = {
      hybridSearch,
    } as unknown as LawChunkRepository;

    loadHistoryForSession = vi.fn().mockResolvedValue([]);
    recordExchange = vi.fn().mockResolvedValue(77);
    const lawAdvisorSessionsService = {
      loadHistoryForSession,
      recordExchange,
    } as unknown as LawAdvisorSessionsService;

    service = new LawAdvisorService(
      configService,
      llmChatProvider,
      embeddingProvider,
      lawDocumentRepository,
      lawChunkRepository,
      lawAdvisorSessionsService,
    );
  });

  it('lists indexed law sources including provenance fields in API summary shape', async () => {
    const sources = await service.listSources();

    expect(sources).toEqual([
      {
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl:
          'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme_2023.htm',
        sourceHash: 'abc',
        fetchedAt: '2026-12-11T10:00:00.000Z',
        lawEdition: 'LEGEA nr. 204/2026',
        normsEdition: 'Hotărârea Guvernului nr. 602/2025',
        asOfYear: 2026,
        chunkerVersion: LAW_CHUNKER_VERSION,
        embeddingProvider: EmbeddingProviderName.Gemini,
        embeddingModel: 'gemini-embedding-2',
        embeddingDimensions: 768,
        chunkCount: 1200,
        ingestedAt: '2026-12-11T10:00:00.000Z',
      },
    ]);
  });

  it('grounds answers with deduplicated chunks, corpus metadata, enriched citations, and system prompt rules', async () => {
    const result = await service.ask(7, {
      question: 'Care este termenul de facturare conform art. 319?',
      maxSources: 4,
    });

    expect(embedText).toHaveBeenCalledWith(
      'Care este termenul de facturare conform art. 319?',
      7,
    );
    expect(hybridSearch).toHaveBeenCalledWith(
      expect.any(Array),
      'Care este termenul de facturare conform art. 319?',
      ['Art. 319'],
      8,
      [],
    );
    expect(generateAnswer).toHaveBeenCalledWith(
      expect.objectContaining({
        systemInstruction: LAW_ADVISOR_SYSTEM_PROMPT,
        enableWebSearch: false,
        accountantId: 7,
      }),
    );
    expect(result).toEqual({
      answer:
        'Conform art. 319 alin. (16), factura se emite până pe data de 15.',
      citations: [
        {
          article: 'Art. 319',
          paragraph: 'alin. (16)',
          heading: 'TITLUL VII [modificat] · CAPITOLUL XII',
          isMethodologicalNorm: false,
          isTransitional: false,
          excerpt: 'ART. 319 (16) Termenul este data de 15.',
          sourceUrl:
            'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme_2023.htm',
          documentTitle: 'Codul Fiscal',
        },
      ],
      webSources: [],
      warnings: [],
      corpus: {
        lawEdition: 'LEGEA nr. 204/2026',
        normsEdition: 'Hotărârea Guvernului nr. 602/2025',
        asOfYear: 2026,
        fetchedAt: '2026-12-11T10:00:00.000Z',
      },
      disclaimer: LAW_ADVISOR_DISCLAIMER,
      provider: LlmProvider.Gemini,
      model: 'gemini-3.8-flash',
      usage: { inputTokens: 1200, outputTokens: 90 },
    });
  });

  it('preserves all cumulative/disjunctive conditions of Art. 52 alin. (1) in CONTEXT LEGISLATIV and enforces condition preservation in systemInstruction', async () => {
    const multiConditionText =
      '(1) Dacă în cursul unui an fiscal o microîntreprindere realizează venituri mai mari de 100.000 euro sau ponderea veniturilor realizate din consultanță și/sau management în veniturile totale este de peste 20% inclusiv, aceasta datorează impozit pe profit.';
    hybridSearch.mockResolvedValueOnce([
      makeHit({
        articleRef: 'Art. 52',
        paragraphRef: 'alin. (1)',
        content: `[Legea nr. 227/2015 · TITLUL III · Art. 52 · alin. (1)]\n${multiConditionText}`,
      }),
    ]);

    await service.ask(7, {
      question: 'Când iese o microîntreprindere la impozit pe profit conform Art. 52?',
    });

    const call = generateAnswer.mock.calls[0][0] as {
      systemInstruction: string;
      userPrompt: string;
    };
    expect(call.systemInstruction).toContain('cumulative');
    expect(call.systemInstruction).toContain('„și”');
    expect(call.systemInstruction).toContain('„sau”');
    expect(call.systemInstruction).toContain('„inclusiv”');
    expect(call.userPrompt).toContain('venituri mai mari de 100.000 euro');
    expect(call.userPrompt).toContain(
      'ponderea veniturilor realizate din consultanță și/sau management în veniturile totale este de peste 20% inclusiv',
    );
  });

  it('distinguishes 2026 queries when corpus confirms 2026 vs when corpus lacks 2026 confirmation without blocking the answer', async () => {
    // Case A: corpus confirms 2026 (`asOfYear: 2026`)
    const confirmedResult = await service.ask(7, {
      question: 'Care este plafonul microîntreprinderii în 2026?',
    });
    const confirmedPrompt = (
      generateAnswer.mock.calls[0][0] as { userPrompt: string }
    ).userPrompt;
    expect(confirmedPrompt).toContain(
      'ACOPERIRE AN 2026: confirmată în corpusul indexat',
    );
    expect(confirmedResult.warnings).toEqual([]);

    // Case B: corpus only covers up to 2025, older parser version, and cites a transitional clause -> returns answer WITH warnings
    generateAnswer.mockClear();
    listAllDocs.mockResolvedValueOnce([
      makeDoc({
        lawEdition: 'LEGEA nr. 141/2025',
        normsEdition: 'HG nr. 602/2025',
        asOfYear: 2025,
        chunkerVersion: 0,
        fetchedAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    ]);
    hybridSearch.mockResolvedValueOnce([
      makeHit({
        isTransitional: true,
        referencedYears: [2016],
      }),
    ]);

    const unconfirmedResult = await service.ask(7, {
      question: 'Care este plafonul microîntreprinderii în 2026?',
    });
    const unconfirmedPrompt = (
      generateAnswer.mock.calls[0][0] as { userPrompt: string }
    ).userPrompt;

    expect(unconfirmedPrompt).toContain(
      'ACOPERIRE AN 2026: neconfirmată în corpusul indexat',
    );
    expect(unconfirmedPrompt).toContain('[TRANZITORIU / ISTORIC]');
    expect(unconfirmedPrompt).toContain('[ani menționați: 2016]');
    expect(unconfirmedResult.answer).toContain('Conform art. 319');
    expect(unconfirmedResult.warnings).toEqual(
      expect.arrayContaining([
        LAW_WARNING_OUTDATED_PARSER,
        LAW_WARNING_TRANSITIONAL_SOURCES,
        expect.stringContaining('anul 2026'),
        expect.stringContaining('până în 2025'),
      ]),
    );
  });

  it('ignores dto.useWebSearch unless LAW_ADVISOR_WEB_SEARCH_ENABLED is true', async () => {
    await service.ask(7, {
      question: 'Ce cote de TVA se aplică?',
      useWebSearch: true,
    });
    expect(generateAnswer).toHaveBeenLastCalledWith(
      expect.objectContaining({ enableWebSearch: false }),
    );

    configValues.LAW_ADVISOR_WEB_SEARCH_ENABLED = true;
    await service.ask(7, {
      question: 'Ce cote de TVA se aplică?',
      useWebSearch: true,
    });
    expect(generateAnswer).toHaveBeenLastCalledWith(
      expect.objectContaining({ enableWebSearch: true }),
    );
  });

  it('returns the no-match message without calling the chat provider when hybrid search finds nothing', async () => {
    hybridSearch.mockResolvedValueOnce([]);

    const result = await service.ask(7, {
      question: 'Care este salariul minim în Germania?',
    });

    expect(generateAnswer).not.toHaveBeenCalled();
    expect(result.answer).toBe(LAW_ADVISOR_NO_MATCH_ANSWER);
    expect(result.citations).toEqual([]);
    expect(result.usage).toEqual({ inputTokens: 0, outputTokens: 0 });
  });

  it('still calls the chat provider when hybrid search finds nothing but web search is enabled', async () => {
    configValues.LAW_ADVISOR_WEB_SEARCH_ENABLED = true;
    hybridSearch.mockResolvedValueOnce([]);
    generateAnswer.mockResolvedValueOnce({
      text: 'Conform anunțului ANAF din 2026...',
      model: 'gemini-3.8-flash',
      provider: LlmProvider.Gemini,
      usage: { inputTokens: 300, outputTokens: 60 },
      webSources: [{ title: 'ANAF', url: 'https://www.anaf.ro/anunt' }],
      toolCalls: [],
    });

    const result = await service.ask(7, {
      question: 'Ce modificări recente a publicat ANAF?',
      useWebSearch: true,
    });

    expect(generateAnswer).toHaveBeenCalledWith(
      expect.objectContaining({
        enableWebSearch: true,
        userPrompt: expect.stringContaining(
          '(Nu au fost identificate fragmente relevante în baza legislativă locală.)',
        ),
      }),
    );
    expect(result.answer).toBe('Conform anunțului ANAF din 2026...');
    expect(result.webSources).toEqual([
      { title: 'ANAF', url: 'https://www.anaf.ro/anunt' },
    ]);
  });

  it('throws 503 when chat or embedding provider is not configured', async () => {
    isChatConfigured.mockReturnValueOnce(false);
    await expect(
      service.ask(7, { question: 'Care sunt cotele de TVA?' }),
    ).rejects.toThrow(
      new ServiceUnavailableException(LAW_ADVISOR_UNCONFIGURED_MESSAGE),
    );

    isEmbeddingConfigured.mockReturnValueOnce(false);
    await expect(
      service.ask(7, { question: 'Care sunt cotele de TVA?' }),
    ).rejects.toThrow(
      new ServiceUnavailableException(LAW_ADVISOR_UNCONFIGURED_MESSAGE),
    );
    expect(listAllDocs).not.toHaveBeenCalled();
  });

  it('throws 503 when no law documents have been indexed yet', async () => {
    listAllDocs.mockResolvedValueOnce([]);

    await expect(
      service.ask(7, { question: 'Care sunt cotele de TVA?' }),
    ).rejects.toThrow(
      new ServiceUnavailableException(LAW_ADVISOR_NO_SOURCES_MESSAGE),
    );
  });

  it('throws 503 when indexed vectors belong to a different embedding model, provider, or dimension', async () => {
    listAllDocs.mockResolvedValueOnce([
      makeDoc({ embeddingModel: 'gemini-embedding-001' }),
    ]);
    await expect(
      service.ask(7, { question: 'Care sunt cotele de TVA?' }),
    ).rejects.toThrow(
      new ServiceUnavailableException(LAW_ADVISOR_EMBEDDING_MISMATCH_MESSAGE),
    );

    listAllDocs.mockResolvedValueOnce([makeDoc({ embeddingDimensions: 1536 })]);
    await expect(
      service.ask(7, { question: 'Care sunt cotele de TVA?' }),
    ).rejects.toThrow(
      new ServiceUnavailableException(LAW_ADVISOR_EMBEDDING_MISMATCH_MESSAGE),
    );

    listAllDocs.mockResolvedValueOnce([
      makeDoc({ embeddingProvider: 'other' as EmbeddingProviderName }),
    ]);
    await expect(
      service.ask(7, { question: 'Care sunt cotele de TVA?' }),
    ).rejects.toThrow(
      new ServiceUnavailableException(LAW_ADVISOR_EMBEDDING_MISMATCH_MESSAGE),
    );
    expect(embedText).not.toHaveBeenCalled();
  });

  it('streams chunks via streamPreparedAsk and returns full citations and usage metadata', async () => {
    const prepared = await service.prepareAsk(7, {
      question: 'Care este termenul de facturare conform art. 319?',
    });
    const chunks: string[] = [];
    const controller = new AbortController();

    const result = await service.streamPreparedAsk(7, prepared, {
      signal: controller.signal,
      onChunk: (delta) => chunks.push(delta),
    });

    expect(chunks).toEqual([
      'Conform art. 319 ',
      'alin. (16), factura se emite până pe data de 15.',
    ]);
    expect(streamAnswer).toHaveBeenCalledWith(
      expect.objectContaining({
        accountantId: 7,
        signal: controller.signal,
      }),
    );
    expect(result.citations).toHaveLength(1);
    expect(result.usage).toEqual({ inputTokens: 1200, outputTokens: 90 });
  });

  it('emits LAW_ADVISOR_NO_MATCH_ANSWER chunk without calling streamAnswer when no chunks match locally', async () => {
    hybridSearch.mockResolvedValueOnce([]);
    const prepared = await service.prepareAsk(7, {
      question: 'Care este salariul minim în Germania?',
    });
    const chunks: string[] = [];

    const result = await service.streamPreparedAsk(7, prepared, {
      onChunk: (delta) => chunks.push(delta),
    });

    expect(streamAnswer).not.toHaveBeenCalled();
    expect(chunks).toEqual([LAW_ADVISOR_NO_MATCH_ANSWER]);
    expect(result.answer).toBe(LAW_ADVISOR_NO_MATCH_ANSWER);
    expect(result.usage).toEqual({ inputTokens: 0, outputTokens: 0 });
    expect(result.sessionId).toBe(77);
  });

  it('loads prior session history, enriches follow-up retrieval and LLM turns, persists exchange, and skips saving if client aborted', async () => {
    const priorHistory = [
      {
        role: LawAdvisorMessageRole.User,
        content: 'Care este plafonul micro conform art. 52?',
      },
      {
        role: LawAdvisorMessageRole.Advisor,
        content: 'Plafonul este 100.000 euro.',
      },
    ];
    loadHistoryForSession.mockResolvedValueOnce(priorHistory);
    recordExchange.mockResolvedValueOnce(14);

    const prepared = await service.prepareAsk(7, {
      question: 'Dar pentru consultanță și management?',
      sessionId: 14,
    });

    expect(loadHistoryForSession).toHaveBeenCalledWith(7, 14);
    expect(embedText).toHaveBeenCalledWith(
      'Care este plafonul micro conform art. 52?\nDar pentru consultanță și management?',
      7,
    );
    expect(hybridSearch).toHaveBeenCalledWith(
      expect.any(Array),
      'Dar pentru consultanță și management?',
      ['Art. 52'],
      8,
      [],
    );

    const result = await service.streamPreparedAsk(7, prepared, {
      onChunk: () => undefined,
    });

    expect(streamAnswer).toHaveBeenCalledWith(
      expect.objectContaining({
        history: priorHistory,
        accountantId: 7,
      }),
    );
    expect(recordExchange).toHaveBeenCalledWith(
      expect.objectContaining({
        accountantId: 7,
        sessionId: 14,
        question: 'Dar pentru consultanță și management?',
      }),
    );
    expect(result.sessionId).toBe(14);

    // Aborted stream skips persistence
    recordExchange.mockClear();
    const abortedController = new AbortController();
    abortedController.abort();
    await service.streamPreparedAsk(7, prepared, {
      signal: abortedController.signal,
      onChunk: () => undefined,
    });
    expect(recordExchange).not.toHaveBeenCalled();
  });
});
