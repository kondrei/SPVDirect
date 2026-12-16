import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.validation.js';
import type { AskLawAdvisorDto } from '../dto/ask-law-advisor.dto.js';
import {
  ACT_NUMBER_YEAR_RE,
  DEFAULT_MAX_SOURCES,
  HYBRID_CANDIDATE_LIMIT,
  LAW_ADVISOR_DISCLAIMER,
  LAW_ADVISOR_EMBEDDING_MISMATCH_MESSAGE,
  LAW_ADVISOR_NO_MATCH_ANSWER,
  LAW_ADVISOR_NO_SOURCES_MESSAGE,
  LAW_ADVISOR_SYSTEM_PROMPT,
  LAW_ADVISOR_UNCONFIGURED_MESSAGE,
  LAW_CHUNKER_VERSION,
  LAW_CORPUS_MAX_AGE_DAYS,
  LAW_WARNING_OUTDATED_PARSER,
  LAW_WARNING_TRANSITIONAL_SOURCES,
  LAW_WARNING_UNKNOWN_EDITION,
  lawWarningOldSnapshot,
  lawWarningStaleEdition,
  lawWarningYearNotConfirmed,
  MAX_EXCERPT_LENGTH,
  MAX_RETRIEVAL_CONTEXT_QUESTIONS,
  MS_PER_DAY,
  QUESTION_ARTICLE_REF_RE,
  RETRIEVAL_OVERFETCH_FACTOR,
} from '../dto/law-advisor.constants.js';
import { LawAdvisorMessageRole } from '../dto/law-advisor.enums.js';
import type {
  HybridSearchHit,
  LawAdvisorAnswer,
  LawAdvisorStreamCallbacks,
  LawCitation,
  LawCorpusMetadata,
  LawSourceSummary,
  LlmAnswerResult,
  LlmChatMetadata,
  LlmConversationTurn,
  PreparedLawAdvisorAsk,
} from '../dto/law-advisor.types.js';
import { dedupeHits, stripChunkLocationPrefix } from '../helpers/dedupe-hits.js';
import { extractLegalYears } from '../helpers/law-edition.js';
import type { LawDocument } from '../law-document.entity.js';
import { EmbeddingProvider } from '../providers/embedding.provider.js';
import { LlmChatProvider } from '../providers/llm-chat.provider.js';
import { LawChunkRepository } from '../repositories/law-chunk.repository.js';
import { LawDocumentRepository } from '../repositories/law-document.repository.js';
import { LawAdvisorSessionsService } from './law-advisor-sessions.service.js';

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

export function extractQuestionYears(question: string): number[] {
  const withoutActNumbers = question.replaceAll(ACT_NUMBER_YEAR_RE, ' ');
  return extractLegalYears(withoutActNumbers);
}

function resolveArticleRefs(
  question: string,
  history: readonly LlmConversationTurn[],
): string[] {
  const direct = extractArticleRefs(question);
  if (direct.length > 0) return direct;

  for (let index = history.length - 1; index >= 0; index -= 1) {
    const turn = history[index];
    if (turn.role !== LawAdvisorMessageRole.User) continue;
    const inherited = extractArticleRefs(turn.content);
    if (inherited.length > 0) return inherited;
    break;
  }
  return [];
}

function buildRetrievalEmbeddingInput(
  question: string,
  history: readonly LlmConversationTurn[],
): string {
  const recentQuestions = history
    .filter((turn) => turn.role === LawAdvisorMessageRole.User)
    .slice(-MAX_RETRIEVAL_CONTEXT_QUESTIONS)
    .map((turn) => turn.content);
  return recentQuestions.length > 0
    ? [...recentQuestions, question].join('\n')
    : question;
}

function buildExcerpt(content: string): string {
  const clean = stripChunkLocationPrefix(content);
  if (clean.length <= MAX_EXCERPT_LENGTH) return clean;
  return `${clean.slice(0, MAX_EXCERPT_LENGTH).trimEnd()}…`;
}

function summarizeCorpus(documents: readonly LawDocument[]): {
  corpus: LawCorpusMetadata;
  latestFetchedAt: Date | null;
} {
  const lawEditions = documents
    .map((doc) => doc.lawEdition)
    .filter((val): val is string => Boolean(val));
  const normsEditions = documents
    .map((doc) => doc.normsEdition)
    .filter((val): val is string => Boolean(val));
  const years = documents
    .map((doc) => doc.asOfYear)
    .filter((val): val is number => typeof val === 'number');

  let latestFetchedAt: Date | null = null;
  for (const doc of documents) {
    const candidate = doc.fetchedAt ?? doc.ingestedAt ?? null;
    if (
      candidate instanceof Date &&
      (latestFetchedAt === null ||
        candidate.getTime() > latestFetchedAt.getTime())
    ) {
      latestFetchedAt = candidate;
    }
  }

  return {
    corpus: {
      lawEdition: lawEditions.length > 0 ? lawEditions.join('; ') : null,
      normsEdition: normsEditions.length > 0 ? normsEditions.join('; ') : null,
      asOfYear: years.length > 0 ? Math.max(...years) : null,
      fetchedAt: latestFetchedAt ? latestFetchedAt.toISOString() : null,
    },
    latestFetchedAt,
  };
}

function buildCorpusWarnings(params: {
  documents: readonly LawDocument[];
  corpus: LawCorpusMetadata;
  latestFetchedAt: Date | null;
  hits: readonly HybridSearchHit[];
  questionYears: readonly number[];
  now: Date;
}): string[] {
  const { documents, corpus, latestFetchedAt, hits, questionYears, now } =
    params;
  const warnings: string[] = [];
  const currentYear = now.getUTCFullYear();

  if (documents.some((doc) => (doc.chunkerVersion ?? 0) < LAW_CHUNKER_VERSION)) {
    warnings.push(LAW_WARNING_OUTDATED_PARSER);
  }

  if (corpus.lawEdition === null && corpus.normsEdition === null) {
    warnings.push(LAW_WARNING_UNKNOWN_EDITION);
  } else if (corpus.asOfYear !== null && corpus.asOfYear < currentYear) {
    warnings.push(lawWarningStaleEdition(corpus.asOfYear, currentYear));
  }

  if (latestFetchedAt) {
    const ageDays = Math.floor(
      (now.getTime() - latestFetchedAt.getTime()) / MS_PER_DAY,
    );
    if (ageDays > LAW_CORPUS_MAX_AGE_DAYS) {
      warnings.push(
        lawWarningOldSnapshot(
          latestFetchedAt.toISOString().slice(0, 10),
          ageDays,
        ),
      );
    }
  }

  for (const year of questionYears) {
    if (corpus.asOfYear === null || corpus.asOfYear < year) {
      warnings.push(lawWarningYearNotConfirmed(year));
    }
  }

  const citesUnexpectedTransitional = hits.some(
    (hit) =>
      hit.isTransitional &&
      !hit.referencedYears.some((year) => questionYears.includes(year)),
  );
  if (citesUnexpectedTransitional) {
    warnings.push(LAW_WARNING_TRANSITIONAL_SOURCES);
  }

  return warnings;
}

function formatCorpusHeader(
  corpus: LawCorpusMetadata,
  questionYears: readonly number[],
  warnings: readonly string[],
): string {
  const editionParts: string[] = [];
  if (corpus.lawEdition) {
    editionParts.push(`Codul Fiscal (${corpus.lawEdition})`);
  }
  if (corpus.normsEdition) {
    editionParts.push(`Norme metodologice (${corpus.normsEdition})`);
  }
  const editionText =
    editionParts.length > 0 ? editionParts.join('; ') : 'neidentificată';
  const fetchedDate = corpus.fetchedAt ? corpus.fetchedAt.slice(0, 10) : 'n/a';

  const lines = [`EDIȚIE CORPUS: ${editionText}; preluat la ${fetchedDate}`];

  for (const year of questionYears) {
    const confirmed = corpus.asOfYear !== null && corpus.asOfYear >= year;
    lines.push(
      `ACOPERIRE AN ${year}: ${
        confirmed
          ? 'confirmată în corpusul indexat'
          : 'neconfirmată în corpusul indexat'
      }`,
    );
  }

  if (warnings.length > 0) {
    lines.push(`ATENȚIONĂRI CORPUS: ${warnings.join(' | ')}`);
  }

  return lines.join('\n');
}

function formatHitHeader(hit: HybridSearchHit, index: number): string {
  const sourceType = hit.isMethodologicalNorm
    ? '[Norme metodologice]'
    : '[Cod fiscal - Lege]';
  const parts: string[] = [
    sourceType,
    hit.lawCode || hit.documentTitle,
    hit.headingPath,
  ];
  if (hit.articleRef) parts.push(hit.articleRef);
  if (hit.paragraphRef) parts.push(hit.paragraphRef);
  if (hit.isTransitional) parts.push('[TRANZITORIU / ISTORIC]');
  if (hit.referencedYears.length > 0) {
    parts.push(`[ani menționați: ${hit.referencedYears.join(', ')}]`);
  }
  if (hit.effectiveFrom || hit.effectiveTo) {
    parts.push(
      `[aplicabil: ${hit.effectiveFrom ?? '…'} – ${hit.effectiveTo ?? 'prezent'}]`,
    );
  }
  return `--- SURSA ${index + 1}: ${parts.filter(Boolean).join(' · ')} ---`;
}

function formatContextBlock(hits: readonly HybridSearchHit[]): string {
  if (hits.length === 0) {
    return '(Nu au fost identificate fragmente relevante în baza legislativă locală.)';
  }
  return hits
    .map((hit, index) => `${formatHitHeader(hit, index)}\n${hit.content}`)
    .join('\n\n');
}

function mapCitations(hits: readonly HybridSearchHit[]): LawCitation[] {
  return hits.map((hit) => ({
    article: hit.articleRef,
    paragraph: hit.paragraphRef,
    heading: hit.headingPath,
    isMethodologicalNorm: hit.isMethodologicalNorm,
    isTransitional: hit.isTransitional,
    excerpt: buildExcerpt(hit.content),
    sourceUrl: hit.sourceUrl,
    documentTitle: hit.documentTitle,
  }));
}

function buildUserPrompt(prepared: PreparedLawAdvisorAsk): string {
  return [
    'CONTEXT LEGISLATIV:',
    formatCorpusHeader(
      prepared.corpus,
      prepared.questionYears,
      prepared.warnings,
    ),
    '',
    formatContextBlock(prepared.hits),
    '',
    'ÎNTREBARE UTILIZATOR:',
    prepared.question,
  ].join('\n');
}

function buildNoMatchAnswer(
  prepared: PreparedLawAdvisorAsk,
  chatMeta: LlmChatMetadata,
): LawAdvisorAnswer {
  return {
    answer: LAW_ADVISOR_NO_MATCH_ANSWER,
    citations: [],
    webSources: [],
    warnings: prepared.warnings,
    corpus: prepared.corpus,
    disclaimer: LAW_ADVISOR_DISCLAIMER,
    provider: chatMeta.provider,
    model: chatMeta.model,
    usage: { inputTokens: 0, outputTokens: 0 },
  };
}

function buildGeneratedAnswer(
  prepared: PreparedLawAdvisorAsk,
  generated: LlmAnswerResult,
): LawAdvisorAnswer {
  return {
    answer: generated.text || LAW_ADVISOR_NO_MATCH_ANSWER,
    citations: mapCitations(prepared.hits),
    webSources: generated.webSources,
    warnings: prepared.warnings,
    corpus: prepared.corpus,
    disclaimer: LAW_ADVISOR_DISCLAIMER,
    provider: generated.provider,
    model: generated.model,
    usage: generated.usage,
  };
}

@Injectable()
export class LawAdvisorService {
  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly llmChatProvider: LlmChatProvider,
    private readonly embeddingProvider: EmbeddingProvider,
    private readonly lawDocumentRepository: LawDocumentRepository,
    private readonly lawChunkRepository: LawChunkRepository,
    private readonly lawAdvisorSessionsService: LawAdvisorSessionsService,
  ) {}

  async listSources(): Promise<LawSourceSummary[]> {
    const documents = await this.lawDocumentRepository.listAll();
    return documents.map((document) => ({
      key: document.key,
      title: document.title,
      sourceUrl: document.sourceUrl,
      sourceHash: document.sourceHash,
      fetchedAt: (document.fetchedAt ?? document.ingestedAt).toISOString(),
      lawEdition: document.lawEdition ?? null,
      normsEdition: document.normsEdition ?? null,
      asOfYear: document.asOfYear ?? null,
      chunkerVersion: document.chunkerVersion ?? 0,
      embeddingProvider: document.embeddingProvider,
      embeddingModel: document.embeddingModel,
      embeddingDimensions: document.embeddingDimensions,
      chunkCount: document.chunkCount,
      ingestedAt: document.ingestedAt.toISOString(),
    }));
  }

  async prepareAsk(
    accountantId: number,
    dto: AskLawAdvisorDto,
  ): Promise<PreparedLawAdvisorAsk> {
    const askedAt = new Date();
    const history =
      dto.sessionId === undefined
        ? []
        : await this.lawAdvisorSessionsService.loadHistoryForSession(
            accountantId,
            dto.sessionId,
          );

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
    const articleRefs = resolveArticleRefs(question, history);
    const questionYears = extractQuestionYears(question);
    const embeddingInput = buildRetrievalEmbeddingInput(question, history);
    const queryEmbedding = await this.embeddingProvider.embedText(
      embeddingInput,
      accountantId,
    );

    const overfetchLimit = Math.min(
      HYBRID_CANDIDATE_LIMIT,
      maxSources * RETRIEVAL_OVERFETCH_FACTOR,
    );
    const rawHits = await this.lawChunkRepository.hybridSearch(
      queryEmbedding,
      question,
      articleRefs,
      overfetchLimit,
      questionYears,
    );
    const hits = dedupeHits(rawHits, maxSources);

    const { corpus, latestFetchedAt } = summarizeCorpus(documents);
    const warnings = buildCorpusWarnings({
      documents,
      corpus,
      latestFetchedAt,
      hits,
      questionYears,
      now: askedAt,
    });

    const webSearchAllowed = this.configService.get(
      'LAW_ADVISOR_WEB_SEARCH_ENABLED',
      { infer: true },
    );
    const enableWebSearch = Boolean(dto.useWebSearch && webSearchAllowed);

    return {
      question,
      questionYears,
      hits,
      corpus,
      warnings,
      enableWebSearch,
      sessionId: dto.sessionId ?? null,
      history,
      askedAt,
    };
  }

  async ask(
    accountantId: number,
    dto: AskLawAdvisorDto,
  ): Promise<LawAdvisorAnswer> {
    const prepared = await this.prepareAsk(accountantId, dto);
    const answer =
      prepared.hits.length === 0 && !prepared.enableWebSearch
        ? buildNoMatchAnswer(prepared, this.llmChatProvider.metadata())
        : buildGeneratedAnswer(
            prepared,
            await this.llmChatProvider.generateAnswer({
              systemInstruction: LAW_ADVISOR_SYSTEM_PROMPT,
              userPrompt: buildUserPrompt(prepared),
              ...(prepared.history.length > 0
                ? { history: prepared.history }
                : {}),
              enableWebSearch: prepared.enableWebSearch,
              accountantId,
            }),
          );

    if (prepared.sessionId === null) {
      return answer;
    }

    const savedSessionId = await this.lawAdvisorSessionsService.recordExchange({
      accountantId,
      sessionId: prepared.sessionId,
      question: prepared.question,
      askedAt: prepared.askedAt,
      answer,
    });
    return { ...answer, sessionId: savedSessionId };
  }

  async streamPreparedAsk(
    accountantId: number,
    prepared: PreparedLawAdvisorAsk,
    callbacks: LawAdvisorStreamCallbacks,
  ): Promise<LawAdvisorAnswer> {
    let answer: LawAdvisorAnswer;

    if (prepared.hits.length === 0 && !prepared.enableWebSearch) {
      callbacks.onChunk(LAW_ADVISOR_NO_MATCH_ANSWER);
      answer = buildNoMatchAnswer(prepared, this.llmChatProvider.metadata());
    } else {
      const generated = await this.llmChatProvider.streamAnswer({
        systemInstruction: LAW_ADVISOR_SYSTEM_PROMPT,
        userPrompt: buildUserPrompt(prepared),
        ...(prepared.history.length > 0 ? { history: prepared.history } : {}),
        enableWebSearch: prepared.enableWebSearch,
        accountantId,
        onChunk: callbacks.onChunk,
        signal: callbacks.signal,
      });

      if (!generated.text) {
        callbacks.onChunk(LAW_ADVISOR_NO_MATCH_ANSWER);
      }

      answer = buildGeneratedAnswer(prepared, generated);
    }

    if (callbacks.signal?.aborted) {
      return answer;
    }

    const savedSessionId = await this.lawAdvisorSessionsService.recordExchange({
      accountantId,
      sessionId: prepared.sessionId,
      question: prepared.question,
      askedAt: prepared.askedAt,
      answer,
    });
    return { ...answer, sessionId: savedSessionId };
  }
}
