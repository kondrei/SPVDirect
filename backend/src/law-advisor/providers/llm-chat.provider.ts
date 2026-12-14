import type {
  LlmAnswerRequest,
  LlmAnswerResult,
  LlmChatMetadata,
  LlmStreamAnswerRequest,
} from '../dto/law-advisor.types.js';

export abstract class LlmChatProvider {
  abstract isConfigured(): boolean;
  abstract metadata(): LlmChatMetadata;
  abstract generateAnswer(request: LlmAnswerRequest): Promise<LlmAnswerResult>;
  abstract streamAnswer(
    request: LlmStreamAnswerRequest,
  ): Promise<LlmAnswerResult>;
}
