import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.validation.js';
import { DEFAULT_COD_FISCAL_TITLE } from './dto/law-advisor.constants.js';
import {
  EmbeddingProviderName,
  LawDocumentKey,
  LlmProvider,
} from './dto/law-advisor.enums.js';
import { parseIngestCliArgs } from './helpers/ingest-cli-args.js';
import {
  resolveEmbeddingProvider,
  resolveLlmChatProvider,
} from './law-advisor.module.js';
import type { GeminiChatProvider } from './providers/gemini-chat.provider.js';
import type { GeminiEmbeddingProvider } from './providers/gemini-embedding.provider.js';

describe('LawAdvisorModule provider factories', () => {
  it('resolves Gemini providers when configured', () => {
    const configService = {
      get: vi.fn((key: string) =>
        key === 'LAW_ADVISOR_LLM_PROVIDER'
          ? LlmProvider.Gemini
          : EmbeddingProviderName.Gemini,
      ),
    } as unknown as ConfigService<Env, true>;
    const geminiChat = {} as GeminiChatProvider;
    const geminiEmbedding = {} as GeminiEmbeddingProvider;

    expect(resolveLlmChatProvider(configService, geminiChat)).toBe(geminiChat);
    expect(resolveEmbeddingProvider(configService, geminiEmbedding)).toBe(
      geminiEmbedding,
    );
  });

  it('throws on unsupported provider values', () => {
    const badConfig = {
      get: vi.fn().mockReturnValue('unsupported'),
    } as unknown as ConfigService<Env, true>;

    expect(() =>
      resolveLlmChatProvider(badConfig, {} as GeminiChatProvider),
    ).toThrow(/LAW_ADVISOR_LLM_PROVIDER/);
    expect(() =>
      resolveEmbeddingProvider(badConfig, {} as GeminiEmbeddingProvider),
    ).toThrow(/LAW_ADVISOR_EMBEDDING_PROVIDER/);
  });
});

describe('parseIngestCliArgs', () => {
  it('applies defaults and overrides from CLI flags', () => {
    const defaultUrl = 'https://static.anaf.ro/Cod_fiscal_norme.htm';
    expect(parseIngestCliArgs([], defaultUrl)).toEqual({
      key: LawDocumentKey.CodFiscal,
      title: DEFAULT_COD_FISCAL_TITLE,
      sourceUrl: defaultUrl,
      dryRun: false,
    });

    expect(
      parseIngestCliArgs(
        [
          '--file',
          './cod.htm',
          '--key',
          'cod_proc',
          '--title',
          'Cod Procedură Fiscală',
          '--dry-run',
        ],
        defaultUrl,
      ),
    ).toEqual({
      key: 'cod_proc',
      title: 'Cod Procedură Fiscală',
      sourceUrl: defaultUrl,
      filePath: './cod.htm',
      dryRun: true,
    });
  });

  it('rejects unknown flags and missing flag values', () => {
    const defaultUrl = 'https://static.anaf.ro/Cod_fiscal_norme.htm';
    expect(() => parseIngestCliArgs(['--dryrun'], defaultUrl)).toThrow(
      /Unknown CLI option: --dryrun/,
    );
    expect(() =>
      parseIngestCliArgs(['--file', '--dry-run'], defaultUrl),
    ).toThrow(/Missing value for CLI option --file/);
  });
});
