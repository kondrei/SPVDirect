import { createHash } from 'node:crypto';
import type { HttpService } from '@nestjs/axios';
import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMBED_BATCH_SIZE,
  INGEST_BATCH_DELAY_MS,
  INGEST_MAX_RETRIES,
  INGEST_RETRY_BASE_MS,
  INGEST_RETRY_MAX_MS,
  LAW_CHUNKER_VERSION,
} from '../dto/law-advisor.constants.js';
import {
  EmbeddingProviderName,
  LawDocumentKey,
  LawIngestionOutcome,
} from '../dto/law-advisor.enums.js';
import type { EmbeddingProvider } from '../providers/embedding.provider.js';
import type { LawChunkRepository } from '../repositories/law-chunk.repository.js';
import type { LawDocumentRepository } from '../repositories/law-document.repository.js';
import type { LawIngestionRunRepository } from '../repositories/law-ingestion-run.repository.js';
import { LawChunkerService } from './law-chunker.service.js';
import { LawIngestionService } from './law-ingestion.service.js';

describe('LawIngestionService', () => {
  const sampleHtml = `
    <body>
      <p>Legea nr. 227/2015 privind Codul fiscal</p>
      <p>ultima actualizare: LEGEA nr. 204/2026</p>
      <p>Ediție adnotată cu Normele metodologice aprobate prin H.G. 1/2016,</p>
      <p>ultima actualizare: Hotărârea Guvernului nr. 602/2025</p>
      <p>TITLUL III - Micro</p>
      <p>ART. 47 - Definiția microîntreprinderii</p>
      <p>TITLUL VII - TVA</p>
      <p>ART. 291 - Cotele</p>
      <p>(1) Cota standard se aplică asupra bazei de impozitare.</p>
      <p>ART. 319 - Facturarea</p>
      <p>(16) Factura se emite până pe data de 15.</p>
    </body>
  `;
  const sampleHash = createHash('sha256')
    .update(sampleHtml, 'utf8')
    .digest('hex');

  let httpGet: ReturnType<typeof vi.fn>;
  let transaction: ReturnType<typeof vi.fn>;
  let embedTexts: ReturnType<typeof vi.fn>;
  let findByKey: ReturnType<typeof vi.fn>;
  let updateFetchedAt: ReturnType<typeof vi.fn>;
  let upsertDoc: ReturnType<typeof vi.fn>;
  let findEmbeddingsByHash: ReturnType<typeof vi.fn>;
  let replaceForDocument: ReturnType<typeof vi.fn>;
  let recordRun: ReturnType<typeof vi.fn>;
  let chunker: LawChunkerService;
  let service: LawIngestionService;

  beforeEach(() => {
    httpGet = vi.fn().mockResolvedValue({
      data: Buffer.from(sampleHtml, 'utf8'),
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    const httpService = {
      axiosRef: { get: httpGet },
    } as unknown as HttpService;

    transaction = vi.fn(
      async (callback: (manager: EntityManager) => Promise<void>) => {
        await callback({} as EntityManager);
      },
    );
    const dataSource = { transaction } as unknown as DataSource;

    chunker = new LawChunkerService();

    embedTexts = vi.fn((texts: readonly string[]) =>
      Promise.resolve(texts.map(() => [0.1, 0.2, 0.3])),
    );
    const embeddingProvider = {
      isConfigured: vi.fn().mockReturnValue(true),
      metadata: vi.fn().mockReturnValue({
        provider: EmbeddingProviderName.Gemini,
        model: 'gemini-embedding-2',
        dimensions: 3,
      }),
      embedText: vi.fn(),
      embedTexts,
    } as unknown as EmbeddingProvider;

    findByKey = vi.fn().mockResolvedValue(null);
    updateFetchedAt = vi.fn().mockResolvedValue(undefined);
    upsertDoc = vi.fn().mockResolvedValue({ id: 9 });
    const lawDocumentRepository = {
      findByKey,
      updateFetchedAt,
      upsert: upsertDoc,
    } as unknown as LawDocumentRepository;

    findEmbeddingsByHash = vi.fn().mockResolvedValue(new Map());
    replaceForDocument = vi.fn().mockResolvedValue(undefined);
    const lawChunkRepository = {
      findEmbeddingsByHash,
      replaceForDocument,
    } as unknown as LawChunkRepository;

    recordRun = vi.fn().mockResolvedValue({ id: 1 });
    const lawIngestionRunRepository = {
      record: recordRun,
    } as unknown as LawIngestionRunRepository;

    service = new LawIngestionService(
      httpService,
      dataSource,
      chunker,
      embeddingProvider,
      lawDocumentRepository,
      lawChunkRepository,
      lawIngestionRunRepository,
    );
  });

  it('supports dry-run mode with provenance and dropped-chunk stats without embedding or touching the database', async () => {
    const result = await service.ingest({
      key: LawDocumentKey.CodFiscal,
      title: 'Codul Fiscal',
      sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
      dryRun: true,
    });

    expect(result).toMatchObject({
      key: LawDocumentKey.CodFiscal,
      title: 'Codul Fiscal',
      sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
      sourceHash: sampleHash,
      lawEdition: 'LEGEA nr. 204/2026',
      normsEdition: 'Hotărârea Guvernului nr. 602/2025',
      asOfYear: 2026,
      chunkerVersion: LAW_CHUNKER_VERSION,
      outcome: LawIngestionOutcome.DryRun,
      totalChunks: 2,
      embeddedChunks: 0,
      reusedChunks: 0,
      droppedChunks: 2,
      warnings: [],
      dryRun: true,
    });
    expect(embedTexts).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(recordRun).not.toHaveBeenCalled();
  });

  it('short-circuits idempotently when sourceHash, chunkerVersion, and embedding space are unchanged', async () => {
    findByKey.mockResolvedValueOnce({
      id: 9,
      sourceHash: sampleHash,
      chunkerVersion: LAW_CHUNKER_VERSION,
      chunkCount: 2,
      embeddingProvider: EmbeddingProviderName.Gemini,
      embeddingModel: 'gemini-embedding-2',
      embeddingDimensions: 3,
    });

    const result = await service.ingest({
      key: LawDocumentKey.CodFiscal,
      title: 'Codul Fiscal',
      sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
    });

    expect(result.outcome).toBe(LawIngestionOutcome.Unchanged);
    expect(result.embeddedChunks).toBe(0);
    expect(result.reusedChunks).toBe(2);
    expect(embedTexts).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(updateFetchedAt).toHaveBeenCalledWith(9, expect.any(Date));
    expect(recordRun).toHaveBeenCalledWith(
      expect.objectContaining({
        documentKey: LawDocumentKey.CodFiscal,
        sourceHash: sampleHash,
        outcome: LawIngestionOutcome.Unchanged,
      }),
    );
  });

  it('re-indexes when chunkerVersion increased even if sourceHash is unchanged, reusing matching chunk hashes and batch-embedding new ones', async () => {
    const parsed = chunker.chunkHtml(sampleHtml);
    findByKey.mockResolvedValueOnce({
      id: 9,
      sourceHash: sampleHash,
      chunkerVersion: LAW_CHUNKER_VERSION - 1,
      chunkCount: 2,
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
      sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
    });

    expect(result.outcome).toBe(LawIngestionOutcome.Reindexed);
    expect(result.totalChunks).toBe(2);
    expect(result.reusedChunks).toBe(1);
    expect(result.embeddedChunks).toBe(1);
    expect(embedTexts).toHaveBeenCalledTimes(1);
    expect(embedTexts).toHaveBeenCalledWith([parsed[1].content]);
    expect(upsertDoc).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        sourceHash: sampleHash,
        lawEdition: 'LEGEA nr. 204/2026',
        normsEdition: 'Hotărârea Guvernului nr. 602/2025',
        asOfYear: 2026,
        chunkerVersion: LAW_CHUNKER_VERSION,
      }),
    );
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
    expect(recordRun).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: LawIngestionOutcome.Reindexed }),
      expect.anything(),
    );
  });

  it('deduplicates identical chunk contents within a single run before calling embedTexts and warns on stale 2016 editions', async () => {
    const duplicateHtml = `
      <body>
        <p>ultima actualizare : OUG nr. 32 din 28 iunie 2016</p>
        <p>TITLUL I - Dispoziții</p>
        <p>ART. 1 - Scopul</p>
        <p>(1) Text identic repetat.</p>
        <p>ART. 1 - Scopul</p>
        <p>(1) Text identic repetat.</p>
      </body>
    `;
    httpGet.mockResolvedValueOnce({
      data: Buffer.from(duplicateHtml, 'utf8'),
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });

    const result = await service.ingest({
      key: LawDocumentKey.CodFiscal,
      title: 'Codul Fiscal',
      sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
    });

    expect(result.totalChunks).toBe(2);
    expect(result.embeddedChunks).toBe(1);
    expect(result.reusedChunks).toBe(1);
    expect(result.warnings).toEqual([
      expect.stringContaining('modificări publicate până în 2016'),
    ]);
    expect(embedTexts).toHaveBeenCalledTimes(1);
    expect(embedTexts.mock.calls[0][0]).toHaveLength(1);
  });

  it('re-embeds all chunks when the stored embedding model differs', async () => {
    findByKey.mockResolvedValueOnce({
      id: 9,
      sourceHash: sampleHash,
      chunkerVersion: LAW_CHUNKER_VERSION,
      chunkCount: 2,
      embeddingProvider: EmbeddingProviderName.Gemini,
      embeddingModel: 'gemini-embedding-001',
      embeddingDimensions: 3,
    });

    const result = await service.ingest({
      key: LawDocumentKey.CodFiscal,
      title: 'Codul Fiscal',
      sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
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
        embedTexts: vi.fn(),
      } as unknown as EmbeddingProvider,
      {
        findByKey,
        updateFetchedAt,
        upsert: vi.fn(),
      } as unknown as LawDocumentRepository,
      {
        findEmbeddingsByHash,
        replaceForDocument,
      } as unknown as LawChunkRepository,
      { record: recordRun } as unknown as LawIngestionRunRepository,
    );

    await expect(
      unconfiguredService.ingest({
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(unconfiguredHttpGet).not.toHaveBeenCalled();
  });

  it('aborts and records a Failed ingestion run when HTML yields zero chunks or embedding fails', async () => {
    httpGet.mockResolvedValueOnce({
      data: Buffer.from('<html><body>   </body></html>', 'utf8'),
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });

    await expect(
      service.ingest({
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
      }),
    ).rejects.toThrow(/Nu au fost extrase fragmente/);
    expect(embedTexts).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(recordRun).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: LawIngestionOutcome.Failed,
        errorMessage: expect.stringContaining('Nu au fost extrase fragmente'),
      }),
    );

    embedTexts.mockRejectedValueOnce(new BadGatewayException('500'));
    await expect(
      service.ingest({
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
      }),
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(embedTexts).toHaveBeenCalledTimes(1);
  });

  it('retries transient ServiceUnavailableException errors during batch embedding and rethrows after INGEST_MAX_RETRIES', async () => {
    vi.useFakeTimers();
    try {
      embedTexts
        .mockRejectedValueOnce(new ServiceUnavailableException('429'))
        .mockImplementationOnce((texts: readonly string[]) =>
          Promise.resolve(texts.map(() => [0.1, 0.2, 0.3])),
        );

      const promise = service.ingest({
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
      });
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result.embeddedChunks).toBe(2);
      expect(embedTexts).toHaveBeenCalledTimes(2);

      embedTexts.mockReset();
      embedTexts.mockRejectedValue(new ServiceUnavailableException('429'));
      const failPromise = service.ingest({
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
      });
      const handled = failPromise.catch((error: unknown) => error);
      await vi.runAllTimersAsync();
      const caught = await handled;

      expect(caught).toBeInstanceOf(ServiceUnavailableException);
      expect(embedTexts).toHaveBeenCalledTimes(INGEST_MAX_RETRIES);
    } finally {
      vi.useRealTimers();
    }
  });

  it('caps retry backoff at INGEST_RETRY_MAX_MS and pauses INGEST_BATCH_DELAY_MS between batches', async () => {
    vi.useFakeTimers();
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    try {
      const multiBatchHtml = [
        '<p>Legea nr. 227/2015 privind Codul fiscal</p>',
        '<p>TITLUL VII - TVA</p>',
        ...Array.from(
          { length: EMBED_BATCH_SIZE + 1 },
          (_, i) =>
            `<p>ART. ${i + 1} - Articol test ${i + 1}</p><p>(1) Prevedere fiscală unică numărul ${i + 1}.</p>`,
        ),
      ].join('\n');
      httpGet.mockResolvedValueOnce({
        data: Buffer.from(multiBatchHtml, 'utf8'),
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });

      embedTexts
        .mockImplementationOnce((texts: readonly string[]) =>
          Promise.resolve(texts.map(() => [0.1, 0.2, 0.3])),
        )
        .mockRejectedValue(new ServiceUnavailableException('429'));

      const promise = service.ingest({
        key: LawDocumentKey.CodFiscal,
        title: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
      });
      const handled = promise.catch((error: unknown) => error);
      await vi.runAllTimersAsync();
      const caught = await handled;

      expect(caught).toBeInstanceOf(ServiceUnavailableException);
      const delays = setTimeoutSpy.mock.calls.map(([, ms]) => ms);
      expect(delays).toContain(INGEST_BATCH_DELAY_MS);
      expect(delays).toContain(INGEST_RETRY_BASE_MS);
      expect(delays).toContain(INGEST_RETRY_MAX_MS);
      expect(delays.every((ms) => typeof ms === 'number' && ms <= INGEST_RETRY_MAX_MS)).toBe(
        true,
      );
    } finally {
      setTimeoutSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});
