import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LAW_ADVISOR_NETWORK_MESSAGE,
  LAW_ADVISOR_RATE_LIMIT_MESSAGE,
  LAW_ADVISOR_STREAM_TIMEOUT_MS,
  LAW_ADVISOR_TIMEOUT_MESSAGE,
} from '../../common/constants';
import { accountantPath } from '../../hooks/useAppPath';
import { api, API_URL, ApiError, errorDetails, errorMessage } from '../client';
import { LawAdvisorStreamEvent } from '../enums';
import type {
  CreateLawAdvisorSessionInput,
  LawAdvisorAnswer,
  LawAdvisorMessageView,
  LawAdvisorSessionSummary,
  ParsedSseEvent,
  RenameLawAdvisorSessionInput,
  StreamLawAdvisorOptions,
} from '../types';
import { requirePath, useAccountantApiPath } from './accountantPath';
import { keys } from './queryKeys';

function useLawAdvisorSessionsPath() {
  return useAccountantApiPath('/law-advisor/sessions');
}

export function useLawAdvisorSessions({
  enabled = true,
}: { enabled?: boolean } = {}) {
  const path = useLawAdvisorSessionsPath();
  return useQuery({
    queryKey: keys.lawAdvisorSessions,
    queryFn: () => api<LawAdvisorSessionSummary[]>(requirePath(path)),
    enabled: enabled && Boolean(path),
  });
}

export function useLawAdvisorMessages(
  sessionId: number | null,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const path = useLawAdvisorSessionsPath();
  return useQuery({
    queryKey: keys.lawAdvisorMessages(sessionId ?? 0),
    queryFn: () => {
      if (
        sessionId === null ||
        !Number.isSafeInteger(sessionId) ||
        sessionId < 1
      ) {
        throw new ApiError(404, 'Conversația nu a fost găsită.');
      }
      return api<LawAdvisorMessageView[]>(
        `${requirePath(path)}/${sessionId}/messages`,
      );
    },
    enabled: enabled && Boolean(path) && sessionId !== null && sessionId >= 1,
  });
}

export function useCreateLawAdvisorSession() {
  const queryClient = useQueryClient();
  const path = useLawAdvisorSessionsPath();
  return useMutation({
    mutationFn: (dto: CreateLawAdvisorSessionInput = {}) =>
      api<LawAdvisorSessionSummary>(requirePath(path), {
        method: 'POST',
        json: dto,
      }),
    onSuccess: (created) => {
      queryClient.setQueryData<LawAdvisorSessionSummary[]>(
        keys.lawAdvisorSessions,
        (prev) =>
          prev
            ? [created, ...prev.filter((item) => item.id !== created.id)]
            : [created],
      );
      void queryClient.invalidateQueries({
        queryKey: keys.lawAdvisorSessions,
        exact: true,
      });
    },
  });
}

export function useRenameLawAdvisorSession() {
  const queryClient = useQueryClient();
  const path = useLawAdvisorSessionsPath();
  return useMutation({
    mutationFn: ({ sessionId, title }: RenameLawAdvisorSessionInput) =>
      api<LawAdvisorSessionSummary>(`${requirePath(path)}/${sessionId}`, {
        method: 'PATCH',
        json: { title },
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData<LawAdvisorSessionSummary[]>(
        keys.lawAdvisorSessions,
        (prev) =>
          prev?.map((item) => (item.id === updated.id ? updated : item)),
      );
      void queryClient.invalidateQueries({
        queryKey: keys.lawAdvisorSessions,
        exact: true,
      });
    },
  });
}

export function useDeleteLawAdvisorSession() {
  const queryClient = useQueryClient();
  const path = useLawAdvisorSessionsPath();
  return useMutation({
    mutationFn: (sessionId: number) =>
      api<void>(`${requirePath(path)}/${sessionId}`, { method: 'DELETE' }),
    onSuccess: (_value, sessionId) => {
      queryClient.removeQueries({
        queryKey: keys.lawAdvisorMessages(sessionId),
      });
      queryClient.setQueryData<LawAdvisorSessionSummary[]>(
        keys.lawAdvisorSessions,
        (prev) => prev?.filter((item) => item.id !== sessionId),
      );
      void queryClient.invalidateQueries({
        queryKey: keys.lawAdvisorSessions,
        exact: true,
      });
    },
  });
}

export function parseSseBlock(block: string): ParsedSseEvent | null {
  const lines = block.split('\n');
  let eventName: string = LawAdvisorStreamEvent.Chunk;
  const dataLines: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (!line || line.startsWith(':')) continue;
    if (line.startsWith('event:')) {
      eventName = line.slice('event:'.length).trim();
    } else if (line.startsWith('data:')) {
      const value = line.slice('data:'.length);
      dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
    }
  }

  if (dataLines.length === 0) return null;
  return { event: eventName, data: dataLines.join('\n') };
}

function handleSseEvent(
  parsed: ParsedSseEvent,
  options: Pick<StreamLawAdvisorOptions, 'onChunk' | 'onDone'>,
): boolean {
  if (parsed.event === LawAdvisorStreamEvent.Chunk) {
    const payload = JSON.parse(parsed.data) as { text?: unknown };
    if (typeof payload.text === 'string' && payload.text.length > 0) {
      options.onChunk(payload.text);
    }
    return false;
  }

  if (parsed.event === LawAdvisorStreamEvent.Done) {
    const answer = JSON.parse(parsed.data) as LawAdvisorAnswer;
    options.onDone(answer);
    return true;
  }

  if (parsed.event === LawAdvisorStreamEvent.Error) {
    const payload = JSON.parse(parsed.data) as { message?: unknown };
    const message =
      typeof payload.message === 'string' && payload.message.trim()
        ? payload.message
        : LAW_ADVISOR_NETWORK_MESSAGE;
    throw new ApiError(502, message);
  }

  return false;
}

async function throwHttpResponseError(res: Response): Promise<never> {
  const text = await res.text();
  let body: unknown = text;
  if (text && res.headers.get('content-type')?.includes('application/json')) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (res.status === 429) {
    throw new ApiError(429, LAW_ADVISOR_RATE_LIMIT_MESSAGE, errorDetails(body));
  }
  throw new ApiError(
    res.status,
    errorMessage(res.status, body),
    errorDetails(body),
  );
}

async function readEventStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  options: Pick<StreamLawAdvisorOptions, 'onChunk' | 'onDone'>,
): Promise<boolean> {
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let receivedDone = false;

  while (true) {
    const { value, done } = await reader.read();
    buffer += value
      ? decoder.decode(value, { stream: !done })
      : decoder.decode();
    buffer = buffer.replaceAll('\r\n', '\n');

    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const rawBlock = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const parsed = parseSseBlock(rawBlock);
      if (parsed && handleSseEvent(parsed, options)) {
        receivedDone = true;
      }
      boundary = buffer.indexOf('\n\n');
    }

    if (done) break;
  }

  const trailing = buffer.trim();
  if (trailing) {
    const parsed = parseSseBlock(trailing);
    if (parsed && handleSseEvent(parsed, options)) {
      receivedDone = true;
    }
  }

  return receivedDone;
}

export async function streamLawAdvisor(
  options: StreamLawAdvisorOptions,
): Promise<void> {
  const { accountantId, input, signal, onChunk, onDone } = options;
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => controller.abort();
  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener('abort', onCallerAbort, { once: true });
  }

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, LAW_ADVISOR_STREAM_TIMEOUT_MS);

  try {
    const res = await fetchLawAdvisorResponse(
      String(accountantId),
      input,
      controller,
      signal,
      () => timedOut,
    );
    await handleLawAdvisorResponse(
      res,
      { onChunk, onDone },
      signal,
      () => timedOut,
    );
  } finally {
    globalThis.clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

async function fetchLawAdvisorResponse(
  accountantId: string,
  input: StreamLawAdvisorOptions['input'],
  controller: AbortController,
  signal: AbortSignal | undefined,
  hasTimedOut: () => boolean,
): Promise<Response> {
  try {
    return await fetch(
      `${API_URL}${accountantPath(accountantId, '/law-advisor/ask/stream')}`,
      {
        method: 'POST',
        credentials: 'include',
        signal: controller.signal,
        headers: {
          Accept: 'text/event-stream',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(input),
      },
    );
  } catch (error) {
    if (hasTimedOut()) throw new ApiError(408, LAW_ADVISOR_TIMEOUT_MESSAGE);
    if (signal?.aborted) throw error;
    throw new ApiError(0, LAW_ADVISOR_NETWORK_MESSAGE);
  }
}

async function handleLawAdvisorResponse(
  res: Response,
  options: Pick<StreamLawAdvisorOptions, 'onChunk' | 'onDone'>,
  signal: AbortSignal | undefined,
  hasTimedOut: () => boolean,
): Promise<void> {
  if (!res.ok) await throwHttpResponseError(res);
  if (!res.body) throw new ApiError(502, LAW_ADVISOR_NETWORK_MESSAGE);

  try {
    const receivedDone = await readEventStream(res.body.getReader(), options);
    if (!receivedDone && !signal?.aborted) {
      throw new ApiError(502, LAW_ADVISOR_NETWORK_MESSAGE);
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (hasTimedOut()) throw new ApiError(408, LAW_ADVISOR_TIMEOUT_MESSAGE);
    if (signal?.aborted) throw error;
    throw new ApiError(0, LAW_ADVISOR_NETWORK_MESSAGE);
  }
}
