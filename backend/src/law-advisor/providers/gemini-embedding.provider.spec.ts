import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { GoogleGenAI } from '@google/genai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiLogsService } from '../../api-logs/api-logs.service.js';
import { ApiLogMethod, ApiLogService } from '../../api-logs/dto/api-log.enums.js';
import type { Env } from '../../config/env.validation.js';
import {
  EMBED_BATCH_SIZE,
  EMBEDDING_DIMENSIONS,
} from '../dto/law-advisor.constants.js';
import { EmbeddingProviderName } from '../dto/law-advisor.enums.js';
import { GeminiEmbeddingProvider } from './gemini-embedding.provider.js';

class TestGeminiEmbeddingProvider extends GeminiEmbeddingProvider {
  constructor(
    configService: ConfigService<Env, true>,
    apiLogsService: ApiLogsService,
    private readonly fakeClient: GoogleGenAI,
  ) {
    super(configService, apiLogsService);
  }

  protected override createClient(): GoogleGenAI {
    return this.fakeClient;
  }
}

describe('GeminiEmbeddingProvider', () => {
  let configValues: Record<string, unknown>;
  let configService: ConfigService<Env, true>;
  let recordLog: ReturnType<typeof vi.fn>;
  let embedContent: ReturnType<typeof vi.fn>;
  let provider: TestGeminiEmbeddingProvider;

  beforeEach(() => {
    configValues = {
      GEMINI_API_KEY: 'secret-embed-key',
      GEMINI_EMBEDDING_MODEL: 'gemini-embedding-2',
    };
    configService = {
      get: vi.fn((key: string) => configValues[key]),
    } as unknown as ConfigService<Env, true>;

    recordLog = vi.fn().mockResolvedValue(undefined);
    const apiLogsService = { record: recordLog } as unknown as ApiLogsService;

    embedContent = vi.fn().mockResolvedValue({
      embeddings: [
        { values: Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0.25) },
      ],
    });

    provider = new TestGeminiEmbeddingProvider(configService, apiLogsService, {
      models: { embedContent },
    } as unknown as GoogleGenAI);
  });

  it('returns embedding metadata and wraps each text in a single Content object', async () => {
    expect(provider.metadata()).toEqual({
      provider: EmbeddingProviderName.Gemini,
      model: 'gemini-embedding-2',
      dimensions: EMBEDDING_DIMENSIONS,
    });

    const vector = await provider.embedText('Art. 319 facturare', 5);

    expect(vector).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(embedContent).toHaveBeenCalledWith({
      model: 'gemini-embedding-2',
      contents: { role: 'user', parts: [{ text: 'Art. 319 facturare' }] },
      config: { outputDimensionality: EMBEDDING_DIMENSIONS },
    });
    expect(recordLog).toHaveBeenCalledWith(
      expect.objectContaining({
        accountantId: 5,
        anafConnectionId: null,
        companyId: null,
        service: ApiLogService.Gemini,
        method: ApiLogMethod.Post,
        endpoint: 'embedContent:gemini-embedding-2',
        statusCode: 200,
        error: null,
      }),
    );
  });

  it('batches embedTexts in slices of EMBED_BATCH_SIZE and logs one batchEmbedContents call per batch', async () => {
    await expect(provider.embedTexts([])).resolves.toEqual([]);
    expect(embedContent).not.toHaveBeenCalled();

    const inputs = Array.from(
      { length: EMBED_BATCH_SIZE + 2 },
      (_, idx) => `Fragment ${idx}`,
    );
    embedContent.mockImplementation(
      ({ contents }: { contents: { parts: { text: string }[] }[] }) => ({
        embeddings: contents.map((_, idx) => ({
          values: Array.from(
            { length: EMBEDDING_DIMENSIONS },
            () => (idx + 1) * 0.01,
          ),
        })),
      }),
    );

    const vectors = await provider.embedTexts(inputs);

    expect(vectors).toHaveLength(EMBED_BATCH_SIZE + 2);
    expect(embedContent).toHaveBeenCalledTimes(2);
    expect(recordLog).toHaveBeenCalledTimes(2);
    expect(recordLog).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        endpoint: 'batchEmbedContents:gemini-embedding-2',
        details: { batchSize: EMBED_BATCH_SIZE },
        statusCode: 200,
      }),
    );
    expect(recordLog).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        endpoint: 'batchEmbedContents:gemini-embedding-2',
        details: { batchSize: 2 },
        statusCode: 200,
      }),
    );
  });

  it('throws 502 when Gemini returns an unexpected vector count or dimension', async () => {
    embedContent.mockResolvedValueOnce({ embeddings: [{ values: [0.1, 0.2] }] });

    await expect(provider.embedText('Art. 319')).rejects.toBeInstanceOf(
      BadGatewayException,
    );

    embedContent.mockResolvedValueOnce({ embeddings: [] });
    await expect(provider.embedTexts(['Art. 319'])).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('throws 503 when GEMINI_API_KEY is missing or Gemini returns 429', async () => {
    embedContent.mockRejectedValueOnce(
      Object.assign(new Error('Quota exceeded'), { status: 429 }),
    );
    await expect(provider.embedText('Art. 319')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    configValues.GEMINI_API_KEY = '';
    await expect(provider.embedText('Art. 319')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
