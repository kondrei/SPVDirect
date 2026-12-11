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
  FETCH_LAW_TIMEOUT_MS,
  INGEST_EMBED_DELAY_MS,
  INGEST_MAX_RETRIES,
  INGEST_RETRY_BASE_MS,
  LAW_ADVISOR_UNCONFIGURED_MESSAGE,
} from '../dto/law-advisor.constants.js';
import type {
  InsertLawChunkInput,
  LawIngestionOptions,
  LawIngestionResult,
} from '../dto/law-advisor.types.js';
import { EmbeddingProvider } from '../providers/embedding.provider.js';
import { LawChunkRepository } from '../repositories/law-chunk.repository.js';
import { LawDocumentRepository } from '../repositories/law-document.repository.js';
import { LawChunkerService } from './law-chunker.service.js';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });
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
  ) {}

  async ingest(options: LawIngestionOptions): Promise<LawIngestionResult> {
    if (!options.dryRun && !this.embeddingProvider.isConfigured()) {
      throw new ServiceUnavailableException(LAW_ADVISOR_UNCONFIGURED_MESSAGE);
    }

    const html = await this.loadHtml(options);
    const sourceHash = createHash('sha256').update(html, 'utf8').digest('hex');
    const parsedChunks = this.lawChunkerService.chunkHtml(html);

    if (parsedChunks.length === 0) {
      throw new Error('Nu au fost extrase fragmente din documentul legislativ.');
    }

    if (options.dryRun) {
      return {
        key: options.key,
        title: options.title,
        sourceUrl: options.sourceUrl,
        totalChunks: parsedChunks.length,
        embeddedChunks: 0,
        reusedChunks: 0,
        dryRun: true,
      };
    }

    const meta = this.embeddingProvider.metadata();
    const reusableEmbeddings = await this.loadReusableEmbeddings(
      options.key,
      meta.provider,
      meta.model,
      meta.dimensions,
    );

    const embeddings: number[][] = [];
    let embeddedChunks = 0;
    let reusedChunks = 0;

    for (const chunk of parsedChunks) {
      const cached = reusableEmbeddings.get(chunk.contentHash);
      if (cached?.length === meta.dimensions) {
        embeddings.push(cached);
        reusedChunks += 1;
        continue;
      }

      if (embeddedChunks > 0 && INGEST_EMBED_DELAY_MS > 0) {
        await sleep(INGEST_EMBED_DELAY_MS);
      }
      const vector = await this.embedWithRetry(chunk.content);
      embeddings.push(vector);
      reusableEmbeddings.set(chunk.contentHash, vector);
      embeddedChunks += 1;

      if (embeddedChunks % 50 === 0) {
        this.logger.log(
          `Indexed ${embeddedChunks + reusedChunks}/${parsedChunks.length} chunks (${embeddedChunks} new, ${reusedChunks} reused)`,
        );
      }
    }

    await this.dataSource.transaction(async (manager) => {
      const document = await this.lawDocumentRepository.upsert(manager, {
        key: options.key,
        title: options.title,
        sourceUrl: options.sourceUrl,
        sourceHash,
        embeddingProvider: meta.provider,
        embeddingModel: meta.model,
        embeddingDimensions: meta.dimensions,
        chunkCount: parsedChunks.length,
        ingestedAt: new Date(),
      });

      const rows: InsertLawChunkInput[] = parsedChunks.map((chunk, index) => ({
        documentId: document.id,
        chunkIndex: chunk.chunkIndex,
        articleRef: chunk.articleRef,
        headingPath: chunk.headingPath,
        content: chunk.content,
        contentHash: chunk.contentHash,
        embedding: embeddings[index],
      }));

      await this.lawChunkRepository.replaceForDocument(
        manager,
        document.id,
        rows,
      );
    });

    return {
      key: options.key,
      title: options.title,
      sourceUrl: options.sourceUrl,
      totalChunks: parsedChunks.length,
      embeddedChunks,
      reusedChunks,
      dryRun: false,
    };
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

  private async loadReusableEmbeddings(
    key: string,
    provider: string,
    model: string,
    dimensions: number,
  ): Promise<Map<string, number[]>> {
    const existing = await this.lawDocumentRepository.findByKey(key);
    if (!existing) return new Map();

    const sameSpace =
      existing.embeddingProvider === provider &&
      existing.embeddingModel === model &&
      existing.embeddingDimensions === dimensions;
    if (!sameSpace) return new Map();

    return this.lawChunkRepository.findEmbeddingsByHash(existing.id);
  }

  private async embedWithRetry(text: string): Promise<number[]> {
    let attempt = 0;
    while (true) {
      try {
        return await this.embeddingProvider.embedText(text);
      } catch (error) {
        attempt += 1;
        const retryable = error instanceof ServiceUnavailableException;
        if (!retryable || attempt >= INGEST_MAX_RETRIES) {
          throw error;
        }
        const delayMs = INGEST_RETRY_BASE_MS * 2 ** (attempt - 1);
        this.logger.warn(
          `Embedding rate-limited (attempt ${attempt}/${INGEST_MAX_RETRIES}), retrying in ${delayMs} ms`,
        );
        await sleep(delayMs);
      }
    }
  }
}
