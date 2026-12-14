import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { HttpService } from '@nestjs/axios';
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  EMBED_BATCH_SIZE,
  FETCH_LAW_TIMEOUT_MS,
  INGEST_BATCH_DELAY_MS,
  INGEST_MAX_RETRIES,
  INGEST_RETRY_BASE_MS,
  INGEST_RETRY_MAX_MS,
  LAW_ADVISOR_UNCONFIGURED_MESSAGE,
  LAW_CHUNKER_VERSION,
  LAW_INGEST_NO_CHUNKS_MESSAGE,
  LAW_WARNING_UNKNOWN_EDITION,
  lawWarningStaleEdition,
} from '../dto/law-advisor.constants.js';
import { LawIngestionOutcome } from '../dto/law-advisor.enums.js';
import type {
  EmbeddingMetadata,
  InsertLawChunkInput,
  LawChunkingResult,
  LawEditionInfo,
  LawIngestionOptions,
  LawIngestionResult,
  ParsedLawChunk,
} from '../dto/law-advisor.types.js';
import type { LawDocument } from '../law-document.entity.js';
import { EmbeddingProvider } from '../providers/embedding.provider.js';
import { LawChunkRepository } from '../repositories/law-chunk.repository.js';
import { LawDocumentRepository } from '../repositories/law-document.repository.js';
import { LawIngestionRunRepository } from '../repositories/law-ingestion-run.repository.js';
import { LawChunkerService } from './law-chunker.service.js';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });
}

function buildEditionWarnings(
  edition: LawEditionInfo,
  currentYear: number,
): string[] {
  const warnings: string[] = [];
  if (edition.lawEdition === null && edition.normsEdition === null) {
    warnings.push(LAW_WARNING_UNKNOWN_EDITION);
  } else if (edition.asOfYear !== null && edition.asOfYear < currentYear - 1) {
    warnings.push(lawWarningStaleEdition(edition.asOfYear, currentYear));
  }
  return warnings;
}

function hasSameEmbeddingSpace(
  existing: LawDocument | null,
  meta: EmbeddingMetadata,
): boolean {
  return (
    existing?.embeddingProvider === meta.provider &&
    existing.embeddingModel === meta.model &&
    existing.embeddingDimensions === meta.dimensions
  );
}

function buildIngestionResult(params: {
  options: LawIngestionOptions;
  sourceHash: string;
  fetchedAt: Date;
  edition: LawEditionInfo;
  outcome: LawIngestionOutcome;
  totalChunks: number;
  embeddedChunks: number;
  reusedChunks: number;
  droppedChunks: number;
  warnings: string[];
  dryRun: boolean;
}): LawIngestionResult {
  return {
    key: params.options.key,
    title: params.options.title,
    sourceUrl: params.options.sourceUrl,
    sourceHash: params.sourceHash,
    fetchedAt: params.fetchedAt.toISOString(),
    lawEdition: params.edition.lawEdition,
    normsEdition: params.edition.normsEdition,
    asOfYear: params.edition.asOfYear,
    chunkerVersion: LAW_CHUNKER_VERSION,
    outcome: params.outcome,
    totalChunks: params.totalChunks,
    embeddedChunks: params.embeddedChunks,
    reusedChunks: params.reusedChunks,
    droppedChunks: params.droppedChunks,
    warnings: params.warnings,
    dryRun: params.dryRun,
  };
}

@Injectable()
export class LawIngestionService {
  private readonly logger = new Logger(LawIngestionService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly dataSource: DataSource,
    private readonly lawChunkerService: LawChunkerService,
    private readonly embeddingProvider: EmbeddingProvider,
    private readonly lawDocumentRepository: LawDocumentRepository,
    private readonly lawChunkRepository: LawChunkRepository,
    private readonly lawIngestionRunRepository: LawIngestionRunRepository,
  ) {}

  async ingest(options: LawIngestionOptions): Promise<LawIngestionResult> {
    if (!options.dryRun && !this.embeddingProvider.isConfigured()) {
      throw new ServiceUnavailableException(LAW_ADVISOR_UNCONFIGURED_MESSAGE);
    }

    const fetchedAt = new Date();
    const progress = {
      sourceHash: null as string | null,
      edition: {
        lawEdition: null,
        normsEdition: null,
        asOfYear: null,
      } as LawEditionInfo,
      totalChunks: 0,
      embeddedChunks: 0,
      reusedChunks: 0,
      droppedChunks: 0,
    };

    try {
      const html = await this.loadHtml(options);
      progress.sourceHash = createHash('sha256')
        .update(html, 'utf8')
        .digest('hex');
      const parsed = this.lawChunkerService.parseHtml(html);
      progress.edition = parsed.edition;
      progress.totalChunks = parsed.chunks.length;
      progress.droppedChunks = parsed.droppedChunks;

      const warnings = buildEditionWarnings(
        parsed.edition,
        fetchedAt.getUTCFullYear(),
      );
      for (const warning of warnings) {
        this.logger.warn(warning);
      }

      if (parsed.chunks.length === 0) {
        throw new Error(LAW_INGEST_NO_CHUNKS_MESSAGE);
      }

      if (options.dryRun) {
        return buildIngestionResult({
          options,
          sourceHash: progress.sourceHash,
          fetchedAt,
          edition: parsed.edition,
          outcome: LawIngestionOutcome.DryRun,
          totalChunks: parsed.chunks.length,
          embeddedChunks: 0,
          reusedChunks: 0,
          droppedChunks: parsed.droppedChunks,
          warnings,
          dryRun: true,
        });
      }

      return await this.indexAndPersist({
        options,
        parsed,
        sourceHash: progress.sourceHash,
        fetchedAt,
        warnings,
        progress,
      });
    } catch (error) {
      if (!options.dryRun) {
        await this.recordFailedRunSafely(options, fetchedAt, progress, error);
      }
      throw error;
    }
  }

  private async indexAndPersist(params: {
    options: LawIngestionOptions;
    parsed: LawChunkingResult;
    sourceHash: string;
    fetchedAt: Date;
    warnings: string[];
    progress: {
      embeddedChunks: number;
      reusedChunks: number;
    };
  }): Promise<LawIngestionResult> {
    const { options, parsed, sourceHash, fetchedAt, warnings, progress } =
      params;
    const meta = this.embeddingProvider.metadata();
    const existing = await this.lawDocumentRepository.findByKey(options.key);
    const sameSpace = hasSameEmbeddingSpace(existing, meta);

    if (
      existing &&
      sameSpace &&
      existing.sourceHash === sourceHash &&
      existing.chunkerVersion === LAW_CHUNKER_VERSION &&
      existing.chunkCount === parsed.chunks.length
    ) {
      progress.reusedChunks = parsed.chunks.length;
      await this.lawDocumentRepository.updateFetchedAt(existing.id, fetchedAt);
      await this.lawIngestionRunRepository.record({
        documentKey: options.key,
        sourceUrl: options.sourceUrl,
        sourceHash,
        fetchedAt,
        lawEdition: parsed.edition.lawEdition,
        normsEdition: parsed.edition.normsEdition,
        asOfYear: parsed.edition.asOfYear,
        chunkerVersion: LAW_CHUNKER_VERSION,
        outcome: LawIngestionOutcome.Unchanged,
        totalChunks: parsed.chunks.length,
        embeddedChunks: 0,
        reusedChunks: progress.reusedChunks,
        droppedChunks: parsed.droppedChunks,
      });

      return buildIngestionResult({
        options,
        sourceHash,
        fetchedAt,
        edition: parsed.edition,
        outcome: LawIngestionOutcome.Unchanged,
        totalChunks: parsed.chunks.length,
        embeddedChunks: 0,
        reusedChunks: progress.reusedChunks,
        droppedChunks: parsed.droppedChunks,
        warnings,
        dryRun: false,
      });
    }

    const embeddingsByHash =
      existing && sameSpace
        ? await this.lawChunkRepository.findEmbeddingsByHash(existing.id)
        : new Map<string, number[]>();

    await this.embedMissingChunks(
      parsed.chunks,
      meta.dimensions,
      embeddingsByHash,
      progress,
    );

    await this.persistReindexedCorpus({
      options,
      parsed,
      sourceHash,
      fetchedAt,
      meta,
      embeddingsByHash,
      embeddedChunks: progress.embeddedChunks,
      reusedChunks: progress.reusedChunks,
    });

    return buildIngestionResult({
      options,
      sourceHash,
      fetchedAt,
      edition: parsed.edition,
      outcome: LawIngestionOutcome.Reindexed,
      totalChunks: parsed.chunks.length,
      embeddedChunks: progress.embeddedChunks,
      reusedChunks: progress.reusedChunks,
      droppedChunks: parsed.droppedChunks,
      warnings,
      dryRun: false,
    });
  }

  private async embedMissingChunks(
    chunks: readonly ParsedLawChunk[],
    dimensions: number,
    embeddingsByHash: Map<string, number[]>,
    progress: { embeddedChunks: number; reusedChunks: number },
  ): Promise<void> {
    const pendingUnique: { contentHash: string; content: string }[] = [];
    const queuedHashes = new Set<string>();

    for (const chunk of chunks) {
      const cached = embeddingsByHash.get(chunk.contentHash);
      if (
        cached?.length === dimensions ||
        queuedHashes.has(chunk.contentHash)
      ) {
        progress.reusedChunks += 1;
        continue;
      }
      queuedHashes.add(chunk.contentHash);
      pendingUnique.push({
        contentHash: chunk.contentHash,
        content: chunk.content,
      });
    }

    for (
      let start = 0;
      start < pendingUnique.length;
      start += EMBED_BATCH_SIZE
    ) {
      const batch = pendingUnique.slice(start, start + EMBED_BATCH_SIZE);
      const vectors = await this.embedBatchWithRetry(
        batch.map((item) => item.content),
      );
      for (const [idx, item] of batch.entries()) {
        embeddingsByHash.set(item.contentHash, vectors[idx]);
      }
      progress.embeddedChunks += vectors.length;
      this.logger.log(
        `Indexed ${progress.embeddedChunks + progress.reusedChunks}/${chunks.length} chunks (${progress.embeddedChunks} new, ${progress.reusedChunks} reused)`,
      );
      if (start + EMBED_BATCH_SIZE < pendingUnique.length) {
        await sleep(INGEST_BATCH_DELAY_MS);
      }
    }
  }

  private async persistReindexedCorpus(params: {
    options: LawIngestionOptions;
    parsed: LawChunkingResult;
    sourceHash: string;
    fetchedAt: Date;
    meta: EmbeddingMetadata;
    embeddingsByHash: Map<string, number[]>;
    embeddedChunks: number;
    reusedChunks: number;
  }): Promise<void> {
    const {
      options,
      parsed,
      sourceHash,
      fetchedAt,
      meta,
      embeddingsByHash,
      embeddedChunks,
      reusedChunks,
    } = params;

    await this.dataSource.transaction(async (manager) => {
      const document = await this.lawDocumentRepository.upsert(manager, {
        key: options.key,
        title: options.title,
        sourceUrl: options.sourceUrl,
        sourceHash,
        fetchedAt,
        lawEdition: parsed.edition.lawEdition,
        normsEdition: parsed.edition.normsEdition,
        asOfYear: parsed.edition.asOfYear,
        chunkerVersion: LAW_CHUNKER_VERSION,
        embeddingProvider: meta.provider,
        embeddingModel: meta.model,
        embeddingDimensions: meta.dimensions,
        chunkCount: parsed.chunks.length,
        ingestedAt: new Date(),
      });

      const rows: InsertLawChunkInput[] = parsed.chunks.map((chunk) => {
        const vector = embeddingsByHash.get(chunk.contentHash);
        if (!vector) {
          throw new Error(
            `Missing embedding vector for chunk ${chunk.chunkIndex}`,
          );
        }
        return {
          documentId: document.id,
          chunkIndex: chunk.chunkIndex,
          lawCode: chunk.lawCode,
          title: chunk.title,
          chapter: chunk.chapter,
          section: chunk.section,
          articleRef: chunk.articleRef,
          paragraphRef: chunk.paragraphRef,
          headingPath: chunk.headingPath,
          isMethodologicalNorm: chunk.isMethodologicalNorm,
          isTransitional: chunk.isTransitional,
          referencedYears: chunk.referencedYears,
          effectiveFrom: chunk.effectiveFrom,
          effectiveTo: chunk.effectiveTo,
          content: chunk.content,
          contentHash: chunk.contentHash,
          embedding: vector,
        };
      });

      await this.lawChunkRepository.replaceForDocument(
        manager,
        document.id,
        rows,
      );

      await this.lawIngestionRunRepository.record(
        {
          documentKey: options.key,
          sourceUrl: options.sourceUrl,
          sourceHash,
          fetchedAt,
          lawEdition: parsed.edition.lawEdition,
          normsEdition: parsed.edition.normsEdition,
          asOfYear: parsed.edition.asOfYear,
          chunkerVersion: LAW_CHUNKER_VERSION,
          outcome: LawIngestionOutcome.Reindexed,
          totalChunks: parsed.chunks.length,
          embeddedChunks,
          reusedChunks,
          droppedChunks: parsed.droppedChunks,
        },
        manager,
      );
    });
  }

  private async recordFailedRunSafely(
    options: LawIngestionOptions,
    fetchedAt: Date,
    progress: {
      sourceHash: string | null;
      edition: LawEditionInfo;
      totalChunks: number;
      embeddedChunks: number;
      reusedChunks: number;
      droppedChunks: number;
    },
    error: unknown,
  ): Promise<void> {
    try {
      const message =
        error instanceof Error
          ? error.message.slice(0, 500)
          : String(error).slice(0, 500);
      await this.lawIngestionRunRepository.record({
        documentKey: options.key,
        sourceUrl: options.sourceUrl,
        sourceHash: progress.sourceHash,
        fetchedAt,
        lawEdition: progress.edition.lawEdition,
        normsEdition: progress.edition.normsEdition,
        asOfYear: progress.edition.asOfYear,
        chunkerVersion: LAW_CHUNKER_VERSION,
        outcome: LawIngestionOutcome.Failed,
        totalChunks: progress.totalChunks,
        embeddedChunks: progress.embeddedChunks,
        reusedChunks: progress.reusedChunks,
        droppedChunks: progress.droppedChunks,
        errorMessage: message,
      });
    } catch (recordError) {
      this.logger.warn(
        `Failed to record law ingestion failure audit row: ${
          recordError instanceof Error
            ? recordError.message
            : String(recordError)
        }`,
      );
    }
  }

  private async loadHtml(options: LawIngestionOptions): Promise<string> {
    if (options.filePath) {
      const buffer = await readFile(options.filePath);
      return this.lawChunkerService.decodeHtmlBuffer(buffer);
    }

    const response = await this.httpService.axiosRef.get<ArrayBuffer>(
      options.sourceUrl,
      {
        responseType: 'arraybuffer',
        timeout: FETCH_LAW_TIMEOUT_MS,
      },
    );
    const contentTypeHeader = response.headers?.['content-type'];
    const contentType =
      typeof contentTypeHeader === 'string' ? contentTypeHeader : undefined;
    return this.lawChunkerService.decodeHtmlBuffer(
      Buffer.from(response.data),
      contentType,
    );
  }

  private async embedBatchWithRetry(
    texts: readonly string[],
  ): Promise<number[][]> {
    let attempt = 0;
    while (true) {
      try {
        return await this.embeddingProvider.embedTexts(texts);
      } catch (error) {
        attempt += 1;
        const retryable = error instanceof ServiceUnavailableException;
        if (!retryable || attempt >= INGEST_MAX_RETRIES) {
          throw error;
        }
        const delayMs = Math.min(
          INGEST_RETRY_BASE_MS * 2 ** (attempt - 1),
          INGEST_RETRY_MAX_MS,
        );
        this.logger.warn(
          `Batch embedding rate-limited (attempt ${attempt}/${INGEST_MAX_RETRIES}), retrying in ${delayMs} ms`,
        );
        await sleep(delayMs);
      }
    }
  }
}
