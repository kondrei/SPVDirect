import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { ThinkingLevel, type GoogleGenAI } from '@google/genai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiLogsService } from '../../api-logs/api-logs.service.js';
import { ApiLogMethod, ApiLogService } from '../../api-logs/dto/api-log.enums.js';
import type { Env } from '../../config/env.validation.js';
import {
  GEMINI_MAX_OUTPUT_TOKENS,
  GEMINI_TEMPERATURE,
} from '../dto/law-advisor.constants.js';
import {
  LawAdvisorMessageRole,
  LlmProvider,
} from '../dto/law-advisor.enums.js';
import { GeminiChatProvider } from './gemini-chat.provider.js';

class TestGeminiChatProvider extends GeminiChatProvider {
  constructor(
    configService: ConfigService<Env, true>,
    apiLogsService: ApiLogsService,
    private readonly fakeClient: GoogleGenAI,
  ) {
    super(configService, apiLogsService);
  }

  protected override createClient(): GoogleGenAI {
    return this.fakeClient;
  }
}

describe('GeminiChatProvider', () => {
  let configValues: Record<string, unknown>;
  let configService: ConfigService<Env, true>;
  let recordLog: ReturnType<typeof vi.fn>;
  let generateContent: ReturnType<typeof vi.fn>;
  let generateContentStream: ReturnType<typeof vi.fn>;
  let provider: TestGeminiChatProvider;

  beforeEach(() => {
    configValues = {
      GEMINI_API_KEY: 'AIzaSySecretApiKeyValue1234567890',
      GEMINI_MODEL: 'gemini-3.8-flash',
    };
    configService = {
      get: vi.fn((key: string) => configValues[key]),
    } as unknown as ConfigService<Env, true>;

    recordLog = vi.fn().mockResolvedValue(undefined);
    const apiLogsService = { record: recordLog } as unknown as ApiLogsService;

    generateContent = vi.fn().mockResolvedValue({
      text: '  Răspuns conform art. 291.  ',
      usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 80 },
      candidates: [
        {
          groundingMetadata: {
            groundingChunks: [
              { web: { uri: 'https://anaf.ro/art291', title: 'ANAF Art 291' } },
              { web: { uri: 'https://anaf.ro/art291', title: 'Duplicate' } },
              { web: { uri: 'javascript:alert(1)', title: 'Bad' } },
            ],
          },
        },
      ],
      functionCalls: [{ name: 'list_companies', args: { vatOnly: true } }],
    });

    generateContentStream = vi.fn().mockImplementation(async () =>
      (async function* () {
        yield {
          text: '  Răspuns ',
          candidates: [
            {
              groundingMetadata: {
                groundingChunks: [
                  {
                    web: { uri: 'https://anaf.ro/art291', title: 'ANAF Art 291' },
                  },
                ],
              },
            },
          ],
        };
        yield {
          text: 'conform art. 291.  ',
          usageMetadata: { promptTokenCount: 520, candidatesTokenCount: 85 },
          candidates: [
            {
              groundingMetadata: {
                groundingChunks: [
                  {
                    web: { uri: 'https://anaf.ro/art291', title: 'Duplicate' },
                  },
                ],
              },
            },
          ],
        };
      })(),
    );

    provider = new TestGeminiChatProvider(configService, apiLogsService, {
      models: { generateContent, generateContentStream },
    } as unknown as GoogleGenAI);
  });

  it('reports configuration state and metadata', () => {
    expect(provider.isConfigured()).toBe(true);
    expect(provider.metadata()).toEqual({
      provider: LlmProvider.Gemini,
      model: 'gemini-3.8-flash',
    });

    configValues.GEMINI_API_KEY = '';
    expect(provider.isConfigured()).toBe(false);
  });

  it('sends systemInstruction, temperature, maxOutputTokens, low thinkingLevel, optional tools/web search, and audits via trackApiCall without secrets', async () => {
    const result = await provider.generateAnswer({
      systemInstruction: 'SYSTEM RULES',
      userPrompt: 'Întrebare sensibilă client CUI 123',
      enableWebSearch: true,
      tools: [
        {
          name: 'list_companies',
          description: 'List companies',
          parameters: { type: 'object', properties: {} },
        },
      ],
      accountantId: 12,
    });

    expect(generateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gemini-3.8-flash',
        contents: 'Întrebare sensibilă client CUI 123',
        config: expect.objectContaining({
          systemInstruction: 'SYSTEM RULES',
          temperature: GEMINI_TEMPERATURE,
          maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          tools: [
            { googleSearch: {} },
            {
              functionDeclarations: [
                {
                  name: 'list_companies',
                  description: 'List companies',
                  parametersJsonSchema: { type: 'object', properties: {} },
                },
              ],
            },
          ],
        }),
      }),
    );

    expect(result).toEqual({
      text: 'Răspuns conform art. 291.',
      model: 'gemini-3.8-flash',
      provider: LlmProvider.Gemini,
      usage: { inputTokens: 500, outputTokens: 80 },
      webSources: [{ title: 'ANAF Art 291', url: 'https://anaf.ro/art291' }],
      toolCalls: [{ name: 'list_companies', arguments: { vatOnly: true } }],
    });

    expect(recordLog).toHaveBeenCalledWith(
      expect.objectContaining({
        accountantId: 12,
        anafConnectionId: null,
        companyId: null,
        service: ApiLogService.Gemini,
        method: ApiLogMethod.Post,
        endpoint: 'generateContent:gemini-3.8-flash',
        statusCode: 200,
        error: null,
        details: {
          request: {
            model: 'gemini-3.8-flash',
            contents: 'Întrebare sensibilă client CUI 123',
            systemInstruction: 'SYSTEM RULES',
            temperature: GEMINI_TEMPERATURE,
            maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            enableWebSearch: true,
            tools: [
              { googleSearch: {} },
              {
                functionDeclarations: [
                  {
                    name: 'list_companies',
                    description: 'List companies',
                    parametersJsonSchema: { type: 'object', properties: {} },
                  },
                ],
              },
            ],
          },
          response: result,
        },
      }),
    );
    const logged = JSON.stringify(recordLog.mock.calls);
    expect(logged).not.toContain('AIzaSySecretApiKeyValue1234567890');
  });

  it('omits tools and thinkingConfig when web search is disabled and a non-Gemini-3 model is configured', async () => {
    configValues.GEMINI_MODEL = 'gemini-2.5-flash';
    await provider.generateAnswer({
      systemInstruction: 'SYSTEM RULES',
      userPrompt: 'Care este cota standard de TVA?',
      enableWebSearch: false,
    });

    const callArg = generateContent.mock.calls[0][0] as {
      config: Record<string, unknown>;
    };
    expect(callArg.config).not.toHaveProperty('tools');
    expect(callArg.config).not.toHaveProperty('thinkingConfig');
    expect(callArg.config).toHaveProperty(
      'maxOutputTokens',
      GEMINI_MAX_OUTPUT_TOKENS,
    );
  });

  it('throws 503 when GEMINI_API_KEY is missing', async () => {
    configValues.GEMINI_API_KEY = '';

    await expect(
      provider.generateAnswer({
        systemInstruction: 'sys',
        userPrompt: 'user',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('sanitizes upstream error bodies before saving to api_logs and maps 429 to 503 / 500 to 502', async () => {
    generateContent.mockRejectedValueOnce(
      Object.assign(
        new Error(
          JSON.stringify({
            error: {
              status: 'RESOURCE_EXHAUSTED',
              message: 'Echoed client Ion Popescu key=AIzaSyLeak123456789012345',
            },
          }),
        ),
        { status: 429 },
      ),
    );
    await expect(
      provider.generateAnswer({ systemInstruction: 'sys', userPrompt: 'u' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(recordLog).toHaveBeenLastCalledWith(
      expect.objectContaining({
        service: ApiLogService.Gemini,
        statusCode: 429,
        error: 'HTTP 429 (RESOURCE_EXHAUSTED)',
      }),
    );

    generateContent.mockRejectedValueOnce(
      Object.assign(new Error('Raw HTML body with client CUI 999'), {
        status: 500,
      }),
    );
    await expect(
      provider.generateAnswer({ systemInstruction: 'sys', userPrompt: 'u' }),
    ).rejects.toBeInstanceOf(BadGatewayException);

    expect(recordLog).toHaveBeenLastCalledWith(
      expect.objectContaining({
        service: ApiLogService.Gemini,
        statusCode: 500,
        error: 'HTTP 500',
        details: {
          request: {
            model: 'gemini-3.8-flash',
            contents: 'u',
            systemInstruction: 'sys',
            temperature: GEMINI_TEMPERATURE,
            maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            enableWebSearch: false,
          },
        },
      }),
    );

    const allLogged = JSON.stringify(recordLog.mock.calls);
    expect(allLogged).not.toContain('Ion Popescu');
    expect(allLogged).not.toContain('CUI 999');
    expect(allLogged).not.toContain('AIzaSyLeak');
  });

  it('streams chunks via generateContentStream, tracks usage and webSources in api_logs, and forwards abortSignal', async () => {
    const chunks: string[] = [];
    const controller = new AbortController();

    const result = await provider.streamAnswer({
      systemInstruction: 'SYSTEM RULES',
      userPrompt: 'Care sunt cotele de TVA?',
      enableWebSearch: true,
      accountantId: 12,
      signal: controller.signal,
      onChunk: (delta) => chunks.push(delta),
    });

    expect(chunks).toEqual(['  Răspuns ', 'conform art. 291.  ']);
    expect(result).toEqual({
      text: 'Răspuns conform art. 291.',
      model: 'gemini-3.8-flash',
      provider: LlmProvider.Gemini,
      usage: { inputTokens: 520, outputTokens: 85 },
      webSources: [{ title: 'ANAF Art 291', url: 'https://anaf.ro/art291' }],
      toolCalls: [],
    });
    expect(generateContentStream).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gemini-3.8-flash',
        config: expect.objectContaining({
          abortSignal: controller.signal,
        }),
      }),
    );
    expect(recordLog).toHaveBeenLastCalledWith(
      expect.objectContaining({
        accountantId: 12,
        service: ApiLogService.Gemini,
        method: ApiLogMethod.Post,
        endpoint: 'generateContentStream:gemini-3.8-flash',
        statusCode: 200,
        error: null,
      }),
    );
  });

  it('records client abort in api_logs without throwing 502 when stream is cancelled mid-flight', async () => {
    const controller = new AbortController();
    generateContentStream.mockImplementationOnce(async () =>
      (async function* () {
        yield { text: 'Parțial ' };
        controller.abort();
        throw new Error('AbortError');
      })(),
    );

    const chunks: string[] = [];
    await expect(
      provider.streamAnswer({
        systemInstruction: 'sys',
        userPrompt: 'u',
        signal: controller.signal,
        onChunk: (d) => chunks.push(d),
      }),
    ).rejects.toThrow('AbortError');

    expect(chunks).toEqual(['Parțial ']);
    expect(recordLog).toHaveBeenLastCalledWith(
      expect.objectContaining({
        service: ApiLogService.Gemini,
        statusCode: null,
        error: 'Client aborted stream',
      }),
    );
  });

  it('formats prior session history turns as Gemini user/model Content[] items before the current prompt', async () => {
    await provider.streamAnswer({
      systemInstruction: 'sys',
      userPrompt: 'CONTEXT LEGISLATIV:\n...\nÎNTREBARE UTILIZATOR:\nDar cota redusă?',
      history: [
        {
          role: LawAdvisorMessageRole.User,
          content: 'Care este cota standard de TVA?',
        },
        {
          role: LawAdvisorMessageRole.Advisor,
          content: 'Cota standard este 19%.',
        },
      ],
      onChunk: () => undefined,
    });

    expect(generateContentStream).toHaveBeenCalledWith(
      expect.objectContaining({
        contents: [
          {
            role: 'user',
            parts: [{ text: 'Care este cota standard de TVA?' }],
          },
          {
            role: 'model',
            parts: [{ text: 'Cota standard este 19%.' }],
          },
          {
            role: 'user',
            parts: [
              {
                text: 'CONTEXT LEGISLATIV:\n...\nÎNTREBARE UTILIZATOR:\nDar cota redusă?',
              },
            ],
          },
        ],
      }),
    );
  });
});
