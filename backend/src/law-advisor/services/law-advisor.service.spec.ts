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
} from '../dto/law-advisor.constants.js';
import {
  EmbeddingProviderName,
  LawDocumentKey,
  LlmProvider,
} from '../dto/law-advisor.enums.js';
import type { LawDocument } from '../law-document.entity.js';
import type { EmbeddingProvider } from '../providers/embedding.provider.js';
import type { LlmChatProvider } from '../providers/llm-chat.provider.js';
import type { LawChunkRepository } from '../repositories/law-chunk.repository.js';
import type { LawDocumentRepository } from '../repositories/law-document.repository.js';
import {
  extractArticleRefs,
  LawAdvisorService,
} from './law-advisor.service.js';

function makeDoc(overrides: Partial<LawDocument> = {}): LawDocument {
  return {
    id: 1,
    key: LawDocumentKey.CodFiscal,
    title: 'Codul Fiscal',
    sourceUrl:
      'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme.htm',
    sourceHash: 'abc',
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

describe('extractArticleRefs', () => {
  it('extracts and deduplicates article references including Romanian inflected forms', () => {
    expect(
      extractArticleRefs(
        'Conform articolului 319, art. 319 și articolul 291^1 sau Art 319 alin. (16)?',
      ),
    ).toEqual(['Art. 319', 'Art. 291^1']);
  });
});

describe('LawAdvisorService', () => {
  let configValues: Record<string, unknown>;
  let isChatConfigured: ReturnType<typeof vi.fn>;
  let isEmbeddingConfigured: ReturnType<typeof vi.fn>;
  let generateAnswer: ReturnType<typeof vi.fn>;
  let embedText: ReturnType<typeof vi.fn>;
  let listAllDocs: ReturnType<typeof vi.fn>;
  let hybridSearch: ReturnType<typeof vi.fn>;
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
    const llmChatProvider = {
      isConfigured: isChatConfigured,
      metadata: vi.fn().mockReturnValue({
        provider: LlmProvider.Gemini,
        model: 'gemini-3.8-flash',
      }),
      generateAnswer,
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
    } as unknown as EmbeddingProvider;

    listAllDocs = vi.fn().mockResolvedValue([makeDoc()]);
    const lawDocumentRepository = {
      listAll: listAllDocs,
    } as unknown as LawDocumentRepository;

    hybridSearch = vi.fn().mockResolvedValue([
      {
        chunkId: 42,
        documentId: 1,
        documentKey: LawDocumentKey.CodFiscal,
        documentTitle: 'Codul Fiscal',
        sourceUrl:
          'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme.htm',
        articleRef: 'Art. 319',
        headingPath: 'TITLUL VII [modificat] · CAPITOLUL XII',
        content:
          '[TITLUL VII [modificat] · Art. 319]\nART. 319 (16) Termenul este data de 15.',
        score: 0.08,
      },
    ]);
    const lawChunkRepository = {
      hybridSearch,
    } as unknown as LawChunkRepository;

    service = new LawAdvisorService(
      configService,
      llmChatProvider,
      embeddingProvider,
      lawDocumentRepository,
      lawChunkRepository,
    );
  });

  it('lists indexed law sources in API summary shape', async () => {
    const sources = await service.listSources();

    expect(sources).toEqual([
      {
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl:
          'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme.htm',
        embeddingProvider: EmbeddingProviderName.Gemini,
        embeddingModel: 'gemini-embedding-2',
        embeddingDimensions: 768,
        chunkCount: 1200,
        ingestedAt: '2026-12-11T10:00:00.000Z',
      },
    ]);
  });

  it('grounds answers with retrieved articles, system prompt, citations, and disclaimer', async () => {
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
      4,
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
          heading: 'TITLUL VII [modificat] · CAPITOLUL XII',
          excerpt: 'ART. 319 (16) Termenul este data de 15.',
          sourceUrl:
            'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme.htm',
          documentTitle: 'Codul Fiscal',
        },
      ],
      webSources: [],
      disclaimer: LAW_ADVISOR_DISCLAIMER,
      provider: LlmProvider.Gemini,
      model: 'gemini-3.8-flash',
      usage: { inputTokens: 1200, outputTokens: 90 },
    });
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
});
