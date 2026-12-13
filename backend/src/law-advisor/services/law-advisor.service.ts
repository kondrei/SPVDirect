import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.validation.js';
import type { AskLawAdvisorDto } from '../dto/ask-law-advisor.dto.js';
import {
  DEFAULT_MAX_SOURCES,
  LAW_ADVISOR_DISCLAIMER,
  LAW_ADVISOR_EMBEDDING_MISMATCH_MESSAGE,
  LAW_ADVISOR_NO_MATCH_ANSWER,
  LAW_ADVISOR_NO_SOURCES_MESSAGE,
  LAW_ADVISOR_SYSTEM_PROMPT,
  LAW_ADVISOR_UNCONFIGURED_MESSAGE,
  MAX_EXCERPT_LENGTH,
  QUESTION_ARTICLE_REF_RE,
} from '../dto/law-advisor.constants.js';
import type {
  HybridSearchHit,
  LawAdvisorAnswer,
  LawCitation,
  LawSourceSummary,
} from '../dto/law-advisor.types.js';
import { EmbeddingProvider } from '../providers/embedding.provider.js';
import { LlmChatProvider } from '../providers/llm-chat.provider.js';
import { LawChunkRepository } from '../repositories/law-chunk.repository.js';
import { LawDocumentRepository } from '../repositories/law-document.repository.js';

export function extractArticleRefs(question: string): string[] {
  const seen = new Set<string>();
  const refs: string[] = [];
  const regex = new RegExp(QUESTION_ARTICLE_REF_RE.source, 'gi');
  let match = regex.exec(question);

  while (match !== null) {
    const normalized = `Art. ${match[1]}`;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      refs.push(normalized);
    }
    match = regex.exec(question);
  }
  return refs;
}

function buildExcerpt(content: string): string {
  const clean = content.replace(/^\[[^\n]+\]\n/, '').trim();
  if (clean.length <= MAX_EXCERPT_LENGTH) return clean;
  return `${clean.slice(0, MAX_EXCERPT_LENGTH).trimEnd()}…`;
}

function formatContextBlock(hits: HybridSearchHit[]): string {
  if (hits.length === 0) {
    return '(Nu au fost identificate fragmente relevante în baza legislativă locală.)';
  }
  return hits
    .map((hit, index) => {
      const label = hit.articleRef
        ? `${hit.documentTitle} · ${hit.headingPath} · ${hit.articleRef}`
        : `${hit.documentTitle} · ${hit.headingPath}`;
      return `--- SURSA ${index + 1}: ${label} ---\n${hit.content}`;
    })
    .join('\n\n');
}

function mapCitations(hits: HybridSearchHit[]): LawCitation[] {
  return hits.map((hit) => ({
    article: hit.articleRef,
    heading: hit.headingPath,
    excerpt: buildExcerpt(hit.content),
    sourceUrl: hit.sourceUrl,
    documentTitle: hit.documentTitle,
  }));
}

@Injectable()
export class LawAdvisorService {
  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly llmChatProvider: LlmChatProvider,
    private readonly embeddingProvider: EmbeddingProvider,
    private readonly lawDocumentRepository: LawDocumentRepository,
    private readonly lawChunkRepository: LawChunkRepository,
  ) {}

  async listSources(): Promise<LawSourceSummary[]> {
    const documents = await this.lawDocumentRepository.listAll();
    return documents.map((document) => ({
      key: document.key,
      title: document.title,
      sourceUrl: document.sourceUrl,
      embeddingProvider: document.embeddingProvider,
      embeddingModel: document.embeddingModel,
      embeddingDimensions: document.embeddingDimensions,
      chunkCount: document.chunkCount,
      ingestedAt: document.ingestedAt.toISOString(),
    }));
  }

  async ask(
    accountantId: number,
    dto: AskLawAdvisorDto,
  ): Promise<LawAdvisorAnswer> {
    if (
      !this.llmChatProvider.isConfigured() ||
      !this.embeddingProvider.isConfigured()
    ) {
      throw new ServiceUnavailableException(LAW_ADVISOR_UNCONFIGURED_MESSAGE);
    }

    const documents = await this.lawDocumentRepository.listAll();
    if (documents.length === 0) {
      throw new ServiceUnavailableException(LAW_ADVISOR_NO_SOURCES_MESSAGE);
    }

    const expectedMeta = this.embeddingProvider.metadata();
    const hasMismatch = documents.some(
      (document) =>
        document.embeddingProvider !== expectedMeta.provider ||
        document.embeddingModel !== expectedMeta.model ||
        document.embeddingDimensions !== expectedMeta.dimensions,
    );
    if (hasMismatch) {
      throw new ServiceUnavailableException(
        LAW_ADVISOR_EMBEDDING_MISMATCH_MESSAGE,
      );
    }

    const question = dto.question.trim();
    const maxSources = dto.maxSources ?? DEFAULT_MAX_SOURCES;
    const articleRefs = extractArticleRefs(question);
    const queryEmbedding = await this.embeddingProvider.embedText(
      question,
      accountantId,
    );
    const hits = await this.lawChunkRepository.hybridSearch(
      queryEmbedding,
      question,
      articleRefs,
      maxSources,
    );

    const webSearchAllowed = this.configService.get(
      'LAW_ADVISOR_WEB_SEARCH_ENABLED',
      { infer: true },
    );
    const enableWebSearch = Boolean(dto.useWebSearch && webSearchAllowed);

    if (hits.length === 0 && !enableWebSearch) {
      const chatMeta = this.llmChatProvider.metadata();
      return {
        answer: LAW_ADVISOR_NO_MATCH_ANSWER,
        citations: [],
        webSources: [],
        disclaimer: LAW_ADVISOR_DISCLAIMER,
        provider: chatMeta.provider,
        model: chatMeta.model,
        usage: { inputTokens: 0, outputTokens: 0 },
      };
    }

    const userPrompt = [
      'CONTEXT LEGISLATIV:',
      formatContextBlock(hits),
      '',
      'ÎNTREBARE UTILIZATOR:',
      question,
    ].join('\n');

    const generated = await this.llmChatProvider.generateAnswer({
      systemInstruction: LAW_ADVISOR_SYSTEM_PROMPT,
      userPrompt,
      enableWebSearch,
      accountantId,
    });

    return {
      answer: generated.text || LAW_ADVISOR_NO_MATCH_ANSWER,
      citations: mapCitations(hits),
      webSources: generated.webSources,
      disclaimer: LAW_ADVISOR_DISCLAIMER,
      provider: generated.provider,
      model: generated.model,
      usage: generated.usage,
    };
  }
}
