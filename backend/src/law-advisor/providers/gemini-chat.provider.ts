import {
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GoogleGenAI,
  ThinkingLevel,
  type GenerateContentResponse,
  type Tool,
} from '@google/genai';
import { ApiLogsService } from '../../api-logs/api-logs.service.js';
import { ApiLogMethod, ApiLogService } from '../../api-logs/dto/api-log.enums.js';
import { trackApiCall } from '../../api-logs/track-api-call.js';
import type { Env } from '../../config/env.validation.js';
import {
  GEMINI_3_MODEL_RE,
  GEMINI_MAX_OUTPUT_TOKENS,
  GEMINI_REQUEST_TIMEOUT_MS,
  GEMINI_TEMPERATURE,
  LAW_ADVISOR_UNCONFIGURED_MESSAGE,
} from '../dto/law-advisor.constants.js';
import {
  LawAdvisorOperation,
  LlmProvider,
} from '../dto/law-advisor.enums.js';
import type {
  LawWebSource,
  LlmAnswerRequest,
  LlmAnswerResult,
  LlmToolCall,
} from '../dto/law-advisor.types.js';
import {
  extractHttpStatus,
  extractSafeErrorMessage,
  toUpstreamHttpException,
} from './gemini-error.js';
import { LlmChatProvider } from './llm-chat.provider.js';

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractWebSources(response: GenerateContentResponse): LawWebSource[] {
  const chunks =
    response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: LawWebSource[] = [];

  for (const chunk of chunks) {
    const uri = chunk.web?.uri?.trim();
    if (!uri || seen.has(uri) || !isHttpUrl(uri)) continue;
    seen.add(uri);
    sources.push({
      title: chunk.web?.title?.trim() || uri,
      url: uri,
    });
  }
  return sources;
}

function extractToolCalls(response: GenerateContentResponse): LlmToolCall[] {
  const calls = response.functionCalls ?? [];
  const mapped: LlmToolCall[] = [];
  for (const call of calls) {
    if (!call.name) continue;
    mapped.push({
      name: call.name,
      arguments: (call.args ?? {}) as Record<string, unknown>,
    });
  }
  return mapped;
}

function buildGeminiTools(request: LlmAnswerRequest): Tool[] | undefined {
  const tools: Tool[] = [];
  if (request.enableWebSearch) {
    tools.push({ googleSearch: {} });
  }
  if (request.tools?.length) {
    tools.push({
      functionDeclarations: request.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parametersJsonSchema: tool.parameters,
      })),
    });
  }
  return tools.length > 0 ? tools : undefined;
}

@Injectable()
export class GeminiChatProvider extends LlmChatProvider {
  private client: GoogleGenAI | null = null;

  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly apiLogsService: ApiLogsService,
  ) {
    super();
  }

  isConfigured(): boolean {
    return Boolean(this.configService.get('GEMINI_API_KEY', { infer: true }));
  }

  metadata() {
    return {
      provider: LlmProvider.Gemini,
      model: this.configService.get('GEMINI_MODEL', { infer: true }),
    };
  }

  async generateAnswer(request: LlmAnswerRequest): Promise<LlmAnswerResult> {
    const client = this.requireClient();
    const model = this.configService.get('GEMINI_MODEL', { infer: true });
    const tools = buildGeminiTools(request);
    const thinkingConfig = GEMINI_3_MODEL_RE.test(model)
      ? { thinkingLevel: ThinkingLevel.LOW }
      : undefined;
    const requestPayload = {
      model,
      contents: request.userPrompt,
      systemInstruction: request.systemInstruction,
      temperature: GEMINI_TEMPERATURE,
      maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
      ...(thinkingConfig ? { thinkingConfig } : {}),
      enableWebSearch: Boolean(request.enableWebSearch),
      ...(tools ? { tools } : {}),
    };

    return trackApiCall(
      this.apiLogsService,
      {
        accountantId: request.accountantId ?? null,
        anafConnectionId: null,
        companyId: null,
        service: ApiLogService.Gemini,
        method: ApiLogMethod.Post,
        endpoint: `${LawAdvisorOperation.GenerateAnswer}:${model}`,
        details: { request: requestPayload },
      },
      async (outcome) => {
        try {
          const response = await client.models.generateContent({
            model,
            contents: request.userPrompt,
            config: {
              systemInstruction: request.systemInstruction,
              temperature: GEMINI_TEMPERATURE,
              maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
              ...(thinkingConfig ? { thinkingConfig } : {}),
              ...(tools ? { tools } : {}),
            },
          });
          outcome.statusCode = 200;

          const result: LlmAnswerResult = {
            text: response.text?.trim() ?? '',
            model,
            provider: LlmProvider.Gemini,
            usage: {
              inputTokens: response.usageMetadata?.promptTokenCount ?? null,
              outputTokens:
                response.usageMetadata?.candidatesTokenCount ?? null,
            },
            webSources: extractWebSources(response),
            toolCalls: extractToolCalls(response),
          };
          outcome.details = { response: result };
          return result;
        } catch (error) {
          outcome.statusCode = extractHttpStatus(error);
          outcome.error = extractSafeErrorMessage(error);
          throw toUpstreamHttpException(outcome.statusCode);
        }
      },
    );
  }

  protected createClient(apiKey: string): GoogleGenAI {
    return new GoogleGenAI({
      apiKey,
      httpOptions: { timeout: GEMINI_REQUEST_TIMEOUT_MS },
    });
  }

  private requireClient(): GoogleGenAI {
    const apiKey = this.configService.get('GEMINI_API_KEY', { infer: true });
    if (!apiKey) {
      throw new ServiceUnavailableException(LAW_ADVISOR_UNCONFIGURED_MESSAGE);
    }
    this.client ??= this.createClient(apiKey);
    return this.client;
  }
}
