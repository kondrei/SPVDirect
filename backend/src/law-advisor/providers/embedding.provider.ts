import type { EmbeddingMetadata } from '../dto/law-advisor.types.js';

export abstract class EmbeddingProvider {
  abstract isConfigured(): boolean;
  abstract metadata(): EmbeddingMetadata;
  abstract embedText(text: string, accountantId?: number): Promise<number[]>;
  abstract embedTexts(
    texts: readonly string[],
    accountantId?: number,
  ): Promise<number[][]>;
}
