import {
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenAI } from '@google/genai';
import { ApiLogsService } from '../../api-logs/api-logs.service.js';
import { ApiLogMethod, ApiLogService } from '../../api-logs/dto/api-log.enums.js';
import { trackApiCall } from '../../api-logs/track-api-call.js';
import type { Env } from '../../config/env.validation.js';
import {
  EMBED_BATCH_SIZE,
  EMBEDDING_DIMENSIONS,
  GEMINI_REQUEST_TIMEOUT_MS,
  LAW_ADVISOR_UNCONFIGURED_MESSAGE,
} from '../dto/law-advisor.constants.js';
import {
  EmbeddingProviderName,
  LawAdvisorOperation,
} from '../dto/law-advisor.enums.js';
import type { EmbeddingMetadata } from '../dto/law-advisor.types.js';
import {
  extractHttpStatus,
  extractSafeErrorMessage,
  toUpstreamHttpException,
} from './gemini-error.js';
import { EmbeddingProvider } from './embedding.provider.js';

@Injectable()
export class GeminiEmbeddingProvider extends EmbeddingProvider {
  private client: GoogleGenAI | null = null;

  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly apiLogsService: ApiLogsService,
  ) {
    super();
  }

  isConfigured(): boolean {
    return Boolean(this.configService.get('GEMINI_API_KEY', { infer: true }));
  }

  metadata(): EmbeddingMetadata {
    return {
      provider: EmbeddingProviderName.Gemini,
      model: this.configService.get('GEMINI_EMBEDDING_MODEL', { infer: true }),
      dimensions: EMBEDDING_DIMENSIONS,
    };
  }

  async embedText(text: string, accountantId?: number): Promise<number[]> {
    const client = this.requireClient();
    const { model, dimensions } = this.metadata();

    return trackApiCall(
      this.apiLogsService,
      {
        accountantId: accountantId ?? null,
        anafConnectionId: null,
        companyId: null,
        service: ApiLogService.Gemini,
        method: ApiLogMethod.Post,
        endpoint: `${LawAdvisorOperation.EmbedText}:${model}`,
      },
      async (outcome) => {
        try {
          const response = await client.models.embedContent({
            model,
            contents: { role: 'user', parts: [{ text }] },
            config: { outputDimensionality: dimensions },
          });
          const values = response.embeddings?.[0]?.values;
          if (values?.length !== dimensions) {
            throw new Error(
              `Expected ${dimensions} embedding dimensions, received ${values?.length ?? 0}`,
            );
          }
          outcome.statusCode = 200;
          return values;
        } catch (error) {
          outcome.statusCode = extractHttpStatus(error);
          outcome.error = extractSafeErrorMessage(error);
          throw toUpstreamHttpException(outcome.statusCode);
        }
      },
    );
  }

  async embedTexts(
    texts: readonly string[],
    accountantId?: number,
  ): Promise<number[][]> {
    if (texts.length === 0) return [];
    const client = this.requireClient();
    const { model, dimensions } = this.metadata();
    const allVectors: number[][] = [];

    for (let start = 0; start < texts.length; start += EMBED_BATCH_SIZE) {
      const slice = texts.slice(start, start + EMBED_BATCH_SIZE);
      const batchVectors = await trackApiCall(
        this.apiLogsService,
        {
          accountantId: accountantId ?? null,
          anafConnectionId: null,
          companyId: null,
          service: ApiLogService.Gemini,
          method: ApiLogMethod.Post,
          endpoint: `${LawAdvisorOperation.BatchEmbedTexts}:${model}`,
          details: { batchSize: slice.length },
        },
        async (outcome) => {
          try {
            const response = await client.models.embedContent({
              model,
              contents: slice.map((text) => ({
                role: 'user',
                parts: [{ text }],
              })),
              config: { outputDimensionality: dimensions },
            });
            const embeddings = response.embeddings;
            if (embeddings?.length !== slice.length) {
              throw new Error(
                `Expected ${slice.length} embeddings in batch, received ${embeddings?.length ?? 0}`,
              );
            }
            const parsedBatch = embeddings.map((item, idx) => {
              const values = item.values;
              if (values?.length !== dimensions) {
                throw new Error(
                  `Expected ${dimensions} embedding dimensions at index ${idx}, received ${values?.length ?? 0}`,
                );
              }
              return values;
            });
            outcome.statusCode = 200;
            return parsedBatch;
          } catch (error) {
            outcome.statusCode = extractHttpStatus(error);
            outcome.error = extractSafeErrorMessage(error);
            throw toUpstreamHttpException(outcome.statusCode);
          }
        },
      );
      allVectors.push(...batchVectors);
    }

    return allVectors;
  }

  protected createClient(apiKey: string): GoogleGenAI {
    return new GoogleGenAI({
      apiKey,
      httpOptions: { timeout: GEMINI_REQUEST_TIMEOUT_MS },
    });
  }

  private requireClient(): GoogleGenAI {
    const apiKey = this.configService.get('GEMINI_API_KEY', { infer: true });
    if (!apiKey) {
      throw new ServiceUnavailableException(LAW_ADVISOR_UNCONFIGURED_MESSAGE);
    }
    this.client ??= this.createClient(apiKey);
    return this.client;
  }
}
