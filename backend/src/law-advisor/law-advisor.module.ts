import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiLogsModule } from '../api-logs/api-logs.module.js';
import type { Env } from '../config/env.validation.js';
import {
  EmbeddingProviderName,
  LlmProvider,
} from './dto/law-advisor.enums.js';
import { LawAdvisorController } from './law-advisor.controller.js';
import { EmbeddingProvider } from './providers/embedding.provider.js';
import { GeminiChatProvider } from './providers/gemini-chat.provider.js';
import { GeminiEmbeddingProvider } from './providers/gemini-embedding.provider.js';
import { LlmChatProvider } from './providers/llm-chat.provider.js';
import { LawAdvisorSessionsService } from './services/law-advisor-sessions.service.js';
import { LawAdvisorService } from './services/law-advisor.service.js';
import { LawChunkerService } from './services/law-chunker.service.js';
import { LawIngestionService } from './services/law-ingestion.service.js';

export function resolveLlmChatProvider(
  configService: ConfigService<Env, true>,
  geminiChatProvider: GeminiChatProvider,
): LlmChatProvider {
  const provider = configService.get('LAW_ADVISOR_LLM_PROVIDER', {
    infer: true,
  });
  if (provider === LlmProvider.Gemini) {
    return geminiChatProvider;
  }
  const unknown: never = provider;
  throw new Error(`Unsupported LAW_ADVISOR_LLM_PROVIDER: ${String(unknown)}`);
}

export function resolveEmbeddingProvider(
  configService: ConfigService<Env, true>,
  geminiEmbeddingProvider: GeminiEmbeddingProvider,
): EmbeddingProvider {
  const provider = configService.get('LAW_ADVISOR_EMBEDDING_PROVIDER', {
    infer: true,
  });
  if (provider === EmbeddingProviderName.Gemini) {
    return geminiEmbeddingProvider;
  }
  const unknown: never = provider;
  throw new Error(
    `Unsupported LAW_ADVISOR_EMBEDDING_PROVIDER: ${String(unknown)}`,
  );
}

@Module({
  imports: [HttpModule, ApiLogsModule],
  controllers: [LawAdvisorController],
  providers: [
    GeminiChatProvider,
    GeminiEmbeddingProvider,
    {
      provide: LlmChatProvider,
      inject: [ConfigService, GeminiChatProvider],
      useFactory: resolveLlmChatProvider,
    },
    {
      provide: EmbeddingProvider,
      inject: [ConfigService, GeminiEmbeddingProvider],
      useFactory: resolveEmbeddingProvider,
    },
    LawChunkerService,
    LawIngestionService,
    LawAdvisorSessionsService,
    LawAdvisorService,
  ],
  exports: [LawAdvisorService, LawAdvisorSessionsService, LawIngestionService],
})
export class LawAdvisorModule {}
