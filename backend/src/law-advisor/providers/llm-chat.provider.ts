import type {
  LlmAnswerRequest,
  LlmAnswerResult,
  LlmChatMetadata,
} from '../dto/law-advisor.types.js';

export abstract class LlmChatProvider {
  abstract isConfigured(): boolean;
  abstract metadata(): LlmChatMetadata;
  abstract generateAnswer(request: LlmAnswerRequest): Promise<LlmAnswerResult>;
}
