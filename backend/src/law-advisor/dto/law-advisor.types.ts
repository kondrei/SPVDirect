import type {
  EmbeddingProviderName,
  LawAdvisorMessageRole,
  LawCode,
  LawDocumentKey,
  LawIngestionOutcome,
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

export interface LlmConversationTurn {
  role: LawAdvisorMessageRole;
  content: string;
}

export interface LlmAnswerRequest {
  systemInstruction: string;
  userPrompt: string;
  history?: readonly LlmConversationTurn[];
  enableWebSearch?: boolean;
  tools?: LlmToolDefinition[];
  accountantId?: number;
}

export interface LlmStreamAnswerRequest extends LlmAnswerRequest {
  onChunk: (textDelta: string) => void;
  signal?: AbortSignal;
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

export interface LawEditionInfo {
  lawEdition: string | null;
  normsEdition: string | null;
  asOfYear: number | null;
}

export interface LawTemporalMetadata {
  referencedYears: number[];
  isTransitional: boolean;
}

export interface AlineatBlock {
  label: string | null;
  text: string;
}

export interface ParsedLawChunk {
  chunkIndex: number;
  lawCode: LawCode;
  title: string;
  chapter: string;
  section: string;
  articleRef: string | null;
  paragraphRef: string | null;
  headingPath: string;
  isMethodologicalNorm: boolean;
  isTransitional: boolean;
  referencedYears: number[];
  effectiveFrom: string | null;
  effectiveTo: string | null;
  content: string;
  contentHash: string;
}

export interface LawChunkingResult {
  chunks: ParsedLawChunk[];
  droppedChunks: number;
  edition: LawEditionInfo;
}

export interface HybridSearchHit {
  chunkId: number;
  documentId: number;
  documentKey: string;
  documentTitle: string;
  sourceUrl: string;
  sourceHash: string;
  documentFetchedAt: Date;
  lawEdition: string | null;
  normsEdition: string | null;
  asOfYear: number | null;
  lawCode: string;
  title: string;
  chapter: string;
  section: string;
  articleRef: string | null;
  paragraphRef: string | null;
  headingPath: string;
  isMethodologicalNorm: boolean;
  isTransitional: boolean;
  referencedYears: number[];
  effectiveFrom: string | null;
  effectiveTo: string | null;
  content: string;
  contentHash: string;
  score: number;
}

export interface LawCitation {
  article: string | null;
  paragraph: string | null;
  heading: string;
  isMethodologicalNorm: boolean;
  isTransitional: boolean;
  excerpt: string;
  sourceUrl: string;
  documentTitle: string;
}

export interface LawCorpusMetadata {
  lawEdition: string | null;
  normsEdition: string | null;
  asOfYear: number | null;
  fetchedAt: string | null;
}

export interface LawAdvisorAnswer {
  answer: string;
  citations: LawCitation[];
  webSources: LawWebSource[];
  warnings: string[];
  corpus: LawCorpusMetadata;
  disclaimer: string;
  provider: LlmProvider;
  model: string;
  usage: LlmTokenUsage;
  sessionId?: number;
}

export interface PreparedLawAdvisorAsk {
  question: string;
  questionYears: number[];
  hits: HybridSearchHit[];
  corpus: LawCorpusMetadata;
  warnings: string[];
  enableWebSearch: boolean;
  sessionId: number | null;
  history: LlmConversationTurn[];
  askedAt: Date;
}

export interface LawAdvisorSessionSummary {
  id: number;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface LawAdvisorMessageView {
  id: number;
  sessionId: number;
  role: LawAdvisorMessageRole;
  content: string;
  citations: LawCitation[];
  webSources: LawWebSource[];
  warnings: string[];
  usage: LlmTokenUsage | null;
  createdAt: string;
}

export interface InsertLawAdvisorMessageInput {
  sessionId: number;
  role: LawAdvisorMessageRole;
  content: string;
  citations?: LawCitation[];
  webSources?: LawWebSource[];
  warnings?: string[];
  tokenUsage?: LlmTokenUsage | null;
  createdAt?: Date;
}

export interface ExportedLawAdvisorSession extends LawAdvisorSessionSummary {
  messages: LawAdvisorMessageView[];
}

export interface LawAdvisorStreamCallbacks {
  onChunk: (textDelta: string) => void;
  signal?: AbortSignal;
}

export interface LawSourceSummary {
  key: string;
  title: string;
  sourceUrl: string;
  sourceHash: string;
  fetchedAt: string;
  lawEdition: string | null;
  normsEdition: string | null;
  asOfYear: number | null;
  chunkerVersion: number;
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
  fetchedAt: Date;
  lawEdition: string | null;
  normsEdition: string | null;
  asOfYear: number | null;
  chunkerVersion: number;
  embeddingProvider: EmbeddingProviderName;
  embeddingModel: string;
  embeddingDimensions: number;
  chunkCount: number;
  ingestedAt: Date;
}

export interface InsertLawChunkInput {
  documentId: number;
  chunkIndex: number;
  lawCode: LawCode | string;
  title: string;
  chapter: string;
  section: string;
  articleRef: string | null;
  paragraphRef: string | null;
  headingPath: string;
  isMethodologicalNorm: boolean;
  isTransitional: boolean;
  referencedYears: number[];
  effectiveFrom: string | null;
  effectiveTo: string | null;
  content: string;
  contentHash: string;
  embedding: number[];
}

export interface CreateLawIngestionRunInput {
  documentKey: string;
  sourceUrl: string;
  sourceHash: string | null;
  fetchedAt: Date;
  lawEdition: string | null;
  normsEdition: string | null;
  asOfYear: number | null;
  chunkerVersion: number;
  outcome: LawIngestionOutcome;
  totalChunks: number;
  embeddedChunks: number;
  reusedChunks: number;
  droppedChunks: number;
  errorMessage?: string | null;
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
  sourceHash: string;
  fetchedAt: string;
  lawEdition: string | null;
  normsEdition: string | null;
  asOfYear: number | null;
  chunkerVersion: number;
  outcome: LawIngestionOutcome;
  totalChunks: number;
  embeddedChunks: number;
  reusedChunks: number;
  droppedChunks: number;
  warnings: string[];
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
  sourceHash: string;
  documentFetchedAt: Date | string;
  lawEdition: string | null;
  normsEdition: string | null;
  asOfYear: number | string | null;
  lawCode: string;
  title: string;
  chapter: string;
  section: string;
  articleRef: string | null;
  paragraphRef: string | null;
  headingPath: string;
  isMethodologicalNorm: boolean;
  isTransitional: boolean;
  referencedYears: (number | string)[] | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  content: string;
  contentHash: string;
  score: number | string;
}

export interface ChunkerSectionState {
  lawCode: LawCode;
  title: string;
  chapter: string;
  section: string;
  articleRef: string | null;
  articleHeaderLine: string | null;
  isMethodologicalNorm: boolean;
  inNormsPart: boolean;
  normPointRef: string | null;
  bodyLines: string[];
}


