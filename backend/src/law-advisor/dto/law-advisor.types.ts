import type {
  EmbeddingProviderName,
  LawDocumentKey,
  LlmProvider,
} from './law-advisor.enums.js';

export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface LawWebSource {
  title: string;
  url: string;
}

export interface LlmTokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface LlmAnswerRequest {
  systemInstruction: string;
  userPrompt: string;
  enableWebSearch?: boolean;
  tools?: LlmToolDefinition[];
  accountantId?: number;
}

export interface LlmAnswerResult {
  text: string;
  model: string;
  provider: LlmProvider;
  usage: LlmTokenUsage;
  webSources: LawWebSource[];
  toolCalls: LlmToolCall[];
}

export interface LlmChatMetadata {
  provider: LlmProvider;
  model: string;
}

export interface EmbeddingMetadata {
  provider: EmbeddingProviderName;
  model: string;
  dimensions: number;
}

export interface ParsedLawChunk {
  chunkIndex: number;
  articleRef: string | null;
  headingPath: string;
  content: string;
  contentHash: string;
}

export interface HybridSearchHit {
  chunkId: number;
  documentId: number;
  documentKey: string;
  documentTitle: string;
  sourceUrl: string;
  articleRef: string | null;
  headingPath: string;
  content: string;
  score: number;
}

export interface LawCitation {
  article: string | null;
  heading: string;
  excerpt: string;
  sourceUrl: string;
  documentTitle: string;
}

export interface LawAdvisorAnswer {
  answer: string;
  citations: LawCitation[];
  webSources: LawWebSource[];
  disclaimer: string;
  provider: LlmProvider;
  model: string;
  usage: LlmTokenUsage;
}

export interface LawSourceSummary {
  key: string;
  title: string;
  sourceUrl: string;
  embeddingProvider: string;
  embeddingModel: string;
  embeddingDimensions: number;
  chunkCount: number;
  ingestedAt: string;
}

export interface UpsertLawDocumentInput {
  key: LawDocumentKey | string;
  title: string;
  sourceUrl: string;
  sourceHash: string;
  embeddingProvider: EmbeddingProviderName;
  embeddingModel: string;
  embeddingDimensions: number;
  chunkCount: number;
  ingestedAt: Date;
}

export interface InsertLawChunkInput {
  documentId: number;
  chunkIndex: number;
  articleRef: string | null;
  headingPath: string;
  content: string;
  contentHash: string;
  embedding: number[];
}

export interface LawIngestionOptions {
  key: LawDocumentKey | string;
  title: string;
  sourceUrl: string;
  filePath?: string;
  dryRun?: boolean;
}

export interface LawIngestionResult {
  key: string;
  title: string;
  sourceUrl: string;
  totalChunks: number;
  embeddedChunks: number;
  reusedChunks: number;
  dryRun: boolean;
}

export interface ExistingChunkEmbeddingRow {
  contentHash: string;
  embeddingText: string;
}

export interface HybridSearchRawRow {
  chunkId: number | string;
  documentId: number | string;
  documentKey: string;
  documentTitle: string;
  sourceUrl: string;
  articleRef: string | null;
  headingPath: string;
  content: string;
  score: number | string;
}

export interface ChunkerSectionState {
  title: string;
  chapter: string;
  section: string;
  articleRef: string | null;
  lines: string[];
}

