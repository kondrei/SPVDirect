import type { HttpService } from '@nestjs/axios';
import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INGEST_MAX_RETRIES } from '../dto/law-advisor.constants.js';
import {
  EmbeddingProviderName,
  LawDocumentKey,
} from '../dto/law-advisor.enums.js';
import type { EmbeddingProvider } from '../providers/embedding.provider.js';
import type { LawChunkRepository } from '../repositories/law-chunk.repository.js';
import type { LawDocumentRepository } from '../repositories/law-document.repository.js';
import { LawChunkerService } from './law-chunker.service.js';
import { LawIngestionService } from './law-ingestion.service.js';

describe('LawIngestionService', () => {
  const sampleHtml = `
    <body>
      <p>TITLUL VII - TVA</p>
      <p>ART. 291 - Cotele</p>
      <p>(1) Cota standard se aplică asupra bazei de impozitare.</p>
      <p>ART. 319 - Facturarea</p>
      <p>(16) Factura se emite până pe data de 15.</p>
    </body>
  `;

  let httpGet: ReturnType<typeof vi.fn>;
  let transaction: ReturnType<typeof vi.fn>;
  let embedText: ReturnType<typeof vi.fn>;
  let findByKey: ReturnType<typeof vi.fn>;
  let findEmbeddingsByHash: ReturnType<typeof vi.fn>;
  let replaceForDocument: ReturnType<typeof vi.fn>;
  let chunker: LawChunkerService;
  let service: LawIngestionService;

  beforeEach(() => {
    httpGet = vi.fn().mockResolvedValue({
      data: Buffer.from(sampleHtml, 'utf8'),
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    const httpService = {
      axiosRef: {
        get: httpGet,
      },
    } as unknown as HttpService;

    transaction = vi.fn(
      async (callback: (manager: EntityManager) => Promise<void>) => {
        await callback({} as EntityManager);
      },
    );
    const dataSource = { transaction } as unknown as DataSource;

    chunker = new LawChunkerService();

    embedText = vi.fn().mockResolvedValue([0.1, 0.2, 0.3]);
    const embeddingProvider = {
      isConfigured: vi.fn().mockReturnValue(true),
      metadata: vi.fn().mockReturnValue({
        provider: EmbeddingProviderName.Gemini,
        model: 'gemini-embedding-2',
        dimensions: 3,
      }),
      embedText,
    } as unknown as EmbeddingProvider;

    findByKey = vi.fn().mockResolvedValue(null);
    const lawDocumentRepository = {
      findByKey,
      upsert: vi.fn().mockResolvedValue({ id: 9 }),
    } as unknown as LawDocumentRepository;

    findEmbeddingsByHash = vi.fn().mockResolvedValue(new Map());
    replaceForDocument = vi.fn().mockResolvedValue(undefined);
    const lawChunkRepository = {
      findEmbeddingsByHash,
      replaceForDocument,
    } as unknown as LawChunkRepository;

    service = new LawIngestionService(
      httpService,
      dataSource,
      chunker,
      embeddingProvider,
      lawDocumentRepository,
      lawChunkRepository,
    );
  });

  it('supports dry-run mode without embedding or touching the database', async () => {
    const result = await service.ingest({
      key: LawDocumentKey.CodFiscal,
      title: 'Codul Fiscal',
      sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
      dryRun: true,
    });

    expect(result).toEqual({
      key: LawDocumentKey.CodFiscal,
      title: 'Codul Fiscal',
      sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
      totalChunks: 2,
      embeddedChunks: 0,
      reusedChunks: 0,
      dryRun: true,
    });
    expect(embedText).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('reuses unchanged chunk embeddings when the embedding model matches', async () => {
    const parsed = chunker.chunkHtml(sampleHtml);
    findByKey.mockResolvedValueOnce({
      id: 9,
      embeddingProvider: EmbeddingProviderName.Gemini,
      embeddingModel: 'gemini-embedding-2',
      embeddingDimensions: 3,
    });
    findEmbeddingsByHash.mockResolvedValueOnce(
      new Map([[parsed[0].contentHash, [0.9, 0.8, 0.7]]]),
    );

    const result = await service.ingest({
      key: LawDocumentKey.CodFiscal,
      title: 'Codul Fiscal',
      sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
    });

    expect(result.totalChunks).toBe(2);
    expect(result.reusedChunks).toBe(1);
    expect(result.embeddedChunks).toBe(1);
    expect(embedText).toHaveBeenCalledTimes(1);
    expect(replaceForDocument).toHaveBeenCalledWith(
      expect.anything(),
      9,
      expect.arrayContaining([
        expect.objectContaining({
          chunkIndex: 0,
          embedding: [0.9, 0.8, 0.7],
        }),
        expect.objectContaining({
          chunkIndex: 1,
          embedding: [0.1, 0.2, 0.3],
        }),
      ]),
    );
  });

  it('re-embeds all chunks when the stored embedding model differs', async () => {
    findByKey.mockResolvedValueOnce({
      id: 9,
      embeddingProvider: EmbeddingProviderName.Gemini,
      embeddingModel: 'gemini-embedding-001',
      embeddingDimensions: 3,
    });

    const result = await service.ingest({
      key: LawDocumentKey.CodFiscal,
      title: 'Codul Fiscal',
      sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
    });

    expect(result.reusedChunks).toBe(0);
    expect(result.embeddedChunks).toBe(2);
    expect(findEmbeddingsByHash).not.toHaveBeenCalled();
  });

  it('fails fast with 503 before fetching HTML when embedding provider is not configured', async () => {
    const unconfiguredHttpGet = vi.fn();
    const unconfiguredService = new LawIngestionService(
      { axiosRef: { get: unconfiguredHttpGet } } as unknown as HttpService,
      { transaction } as unknown as DataSource,
      chunker,
      {
        isConfigured: vi.fn().mockReturnValue(false),
        metadata: vi.fn(),
        embedText: vi.fn(),
      } as unknown as EmbeddingProvider,
      { findByKey, upsert: vi.fn() } as unknown as LawDocumentRepository,
      {
        findEmbeddingsByHash,
        replaceForDocument,
      } as unknown as LawChunkRepository,
    );

    await expect(
      unconfiguredService.ingest({
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(unconfiguredHttpGet).not.toHaveBeenCalled();
  });

  it('aborts before embedding or writing to the database when HTML yields zero chunks', async () => {
    httpGet.mockResolvedValueOnce({
      data: Buffer.from('<html><body>   </body></html>', 'utf8'),
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });

    await expect(
      service.ingest({
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
      }),
    ).rejects.toThrow(/Nu au fost extrase fragmente/);
    expect(embedText).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('fails fast without retrying on non-retryable embedding errors', async () => {
    embedText.mockRejectedValueOnce(new BadGatewayException('500'));

    await expect(
      service.ingest({
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
      }),
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(embedText).toHaveBeenCalledTimes(1);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('retries transient ServiceUnavailableException errors during embedding', async () => {
    vi.useFakeTimers();
    try {
      embedText
        .mockRejectedValueOnce(new ServiceUnavailableException('429'))
        .mockResolvedValue([0.1, 0.2, 0.3]);

      const promise = service.ingest({
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
      });
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result.embeddedChunks).toBe(2);
      expect(embedText).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rethrows after exhausting INGEST_MAX_RETRIES transient embedding failures', async () => {
    vi.useFakeTimers();
    try {
      embedText.mockRejectedValue(new ServiceUnavailableException('429'));

      const promise = service.ingest({
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
      });
      const handled = promise.catch((error: unknown) => error);
      await vi.runAllTimersAsync();
      const caught = await handled;

      expect(caught).toBeInstanceOf(ServiceUnavailableException);
      expect(embedText).toHaveBeenCalledTimes(INGEST_MAX_RETRIES);
      expect(transaction).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
