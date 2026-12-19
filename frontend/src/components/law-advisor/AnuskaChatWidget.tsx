import { useQueryClient } from '@tanstack/react-query';
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type SubmitEvent,
} from 'react';
import { ApiError } from '../../api/client';
import { LawAdvisorMessageRole } from '../../api/enums';
import {
  streamLawAdvisor,
  useDeleteLawAdvisorSession,
  useLawAdvisorMessages,
  useLawAdvisorSessions,
  useRenameLawAdvisorSession,
} from '../../api/hooks/lawAdvisor';
import { keys, removeAccountData } from '../../api/hooks/queryKeys';
import type {
  AnuskaChatMessage,
  LawAdvisorAnswer,
  LawAdvisorMessageView,
  LawAdvisorSessionSummary,
} from '../../api/types';
import {
  LAW_ADVISOR_AUTO_TITLE_MAX_LENGTH,
  LAW_ADVISOR_DISCLAIMER_TEXT,
  LAW_ADVISOR_NETWORK_MESSAGE,
  LAW_ADVISOR_QUESTION_MAX_LENGTH,
  LAW_ADVISOR_QUESTION_MIN_LENGTH,
  LAW_ADVISOR_TOPIC_TIP_TEXT,
} from '../../common/constants';
import { Alert, Button, Icon, TextAreaField } from '../ui';
import { AnuskaAvatar } from './AnuskaAvatar';
import { AnuskaMessageList } from './AnuskaMessageList';
import { AnuskaSessionBar } from './AnuskaSessionBar';

let nextMessageSeq = 1;
function createMessageId(prefix: string): string {
  nextMessageSeq += 1;
  return `${prefix}-${Date.now()}-${nextMessageSeq}`;
}

function toChatMessage(item: LawAdvisorMessageView): AnuskaChatMessage {
  return {
    id: `srv-${item.id}`,
    role: item.role,
    content: item.content,
    createdAt: item.createdAt,
    citations: item.citations,
    webSources: item.webSources,
    warnings: item.warnings,
    usage: item.usage ?? undefined,
  };
}

function buildPreviewSessionTitle(question: string): string {
  const clean = question.replaceAll(/\s+/g, ' ').trim();
  if (clean.length <= LAW_ADVISOR_AUTO_TITLE_MAX_LENGTH) return clean;
  return `${clean.slice(0, LAW_ADVISOR_AUTO_TITLE_MAX_LENGTH).trimEnd()}…`;
}

function toErrorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : LAW_ADVISOR_NETWORK_MESSAGE;
}

function AnuskaConversationBody({
  isLoadingHistory,
  historyLoadError,
  messages,
}: Readonly<{
  isLoadingHistory: boolean;
  historyLoadError: string | null;
  messages: readonly AnuskaChatMessage[];
}>) {
  if (isLoadingHistory) {
    return (
      <p className="anuska-history-state small muted">
        Se încarcă istoricul conversației…
      </p>
    );
  }
  if (historyLoadError) {
    return (
      <Alert
        tone="danger"
        title="Istoricul conversației nu a putut fi încărcat"
      >
        {historyLoadError}
      </Alert>
    );
  }
  return <AnuskaMessageList messages={messages} />;
}

export function AnuskaChatWidget({
  accountantId,
}: Readonly<{ accountantId: number }>) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [question, setQuestion] = useState('');
  const [inputError, setInputError] = useState<string | undefined>();
  const [streamError, setStreamError] = useState<string | null>(null);
  const [sessionActionError, setSessionActionError] = useState<string | null>(
    null,
  );
  const [isStreaming, setIsStreaming] = useState(false);
  const [localMessages, setLocalMessages] = useState<
    AnuskaChatMessage[] | null
  >([]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const launcherRef = useRef<HTMLButtonElement | null>(null);

  const shouldLoadServerHistory =
    open && activeSessionId !== null && localMessages === null;
  const sessionsQuery = useLawAdvisorSessions({ enabled: open });
  const messagesQuery = useLawAdvisorMessages(activeSessionId, {
    enabled: shouldLoadServerHistory,
  });
  const renameMutation = useRenameLawAdvisorSession();
  const deleteMutation = useDeleteLawAdvisorSession();

  const serverMessages = messagesQuery.data
    ? messagesQuery.data.map((item) => toChatMessage(item))
    : [];
  const messages = localMessages ?? serverMessages;

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [open, messages.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    globalThis.addEventListener('keydown', onKeyDown);
    return () => globalThis.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const stopStream = () => {
    abortControllerRef.current?.abort();
  };

  const closeDrawer = () => {
    setOpen(false);
    globalThis.setTimeout(() => launcherRef.current?.focus(), 0);
  };

  const selectSession = (nextSessionId: number | null) => {
    setInputError(undefined);
    setStreamError(null);
    setSessionActionError(null);
    setActiveSessionId(nextSessionId);
    setLocalMessages(nextSessionId === null ? [] : null);
  };

  const handleRenameSession = async (title: string) => {
    if (activeSessionId === null) return;
    setSessionActionError(null);
    try {
      await renameMutation.mutateAsync({ sessionId: activeSessionId, title });
    } catch (error) {
      setSessionActionError(toErrorMessage(error));
      throw error;
    }
  };

  const handleDeleteSession = async () => {
    if (activeSessionId === null) return;
    setSessionActionError(null);
    try {
      await deleteMutation.mutateAsync(activeSessionId);
      selectSession(null);
    } catch (error) {
      setSessionActionError(toErrorMessage(error));
    }
  };

  const scrollToLatest = () => {
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  };

  const applyChunk = (advisorId: string, delta: string) => {
    setLocalMessages((prev) =>
      (prev ?? []).map((msg) =>
        msg.id === advisorId ? { ...msg, content: msg.content + delta } : msg,
      ),
    );
    scrollToLatest();
  };

  const syncCompletedSession = (
    resolvedSessionId: number,
    askedQuestion: string,
    timestampIso: string,
  ) => {
    queryClient.removeQueries({
      queryKey: keys.lawAdvisorMessages(resolvedSessionId),
      exact: true,
    });
    queryClient.setQueryData<LawAdvisorSessionSummary[]>(
      keys.lawAdvisorSessions,
      (prev) => {
        const existing = prev?.find((item) => item.id === resolvedSessionId);
        const entry: LawAdvisorSessionSummary = existing
          ? { ...existing, updatedAt: timestampIso }
          : {
              id: resolvedSessionId,
              title: buildPreviewSessionTitle(askedQuestion),
              createdAt: timestampIso,
              updatedAt: timestampIso,
            };
        const others = (prev ?? []).filter(
          (item) => item.id !== resolvedSessionId,
        );
        return [entry, ...others];
      },
    );
    setActiveSessionId(resolvedSessionId);
    void queryClient.invalidateQueries({
      queryKey: keys.lawAdvisorSessions,
      exact: true,
    });
  };

  const applyDone = (
    advisorId: string,
    answer: LawAdvisorAnswer,
    askedQuestion: string,
    timestampIso: string,
  ) => {
    setLocalMessages((prev) =>
      (prev ?? []).map((msg) =>
        msg.id === advisorId
          ? {
              ...msg,
              content: answer.answer || msg.content,
              streaming: false,
              citations: answer.citations,
              webSources: answer.webSources,
              warnings: answer.warnings,
              usage: answer.usage,
            }
          : msg,
      ),
    );
    if (typeof answer.sessionId === 'number') {
      syncCompletedSession(answer.sessionId, askedQuestion, timestampIso);
    }
  };

  const handleStreamFailure = (
    error: unknown,
    controller: AbortController,
    advisorId: string,
  ) => {
    if (controller.signal.aborted) {
      setLocalMessages((prev) =>
        (prev ?? []).map((msg) =>
          msg.id === advisorId
            ? { ...msg, streaming: false, stopped: true }
            : msg,
        ),
      );
      return;
    }
    if (error instanceof ApiError && error.status === 401) {
      removeAccountData(queryClient);
      void queryClient.invalidateQueries({ queryKey: keys.me });
    }
    setStreamError(toErrorMessage(error));
    setLocalMessages((prev) =>
      (prev ?? []).filter(
        (msg) => !(msg.id === advisorId && msg.content.length === 0),
      ),
    );
  };

  const submitQuestion = async () => {
    if (isStreaming) return;
    const trimmed = question.trim();
    if (trimmed.length < LAW_ADVISOR_QUESTION_MIN_LENGTH) {
      setInputError(
        `Întrebarea trebuie să aibă cel puțin ${LAW_ADVISOR_QUESTION_MIN_LENGTH} caractere.`,
      );
      return;
    }

    setInputError(undefined);
    setStreamError(null);
    setSessionActionError(null);
    setQuestion('');

    const nowIso = new Date().toISOString();
    const userMessage: AnuskaChatMessage = {
      id: createMessageId('user'),
      role: LawAdvisorMessageRole.User,
      content: trimmed,
      createdAt: nowIso,
    };
    const advisorId = createMessageId('advisor');
    const advisorPlaceholder: AnuskaChatMessage = {
      id: advisorId,
      role: LawAdvisorMessageRole.Advisor,
      content: '',
      createdAt: nowIso,
      streaming: true,
    };

    setLocalMessages([...messages, userMessage, advisorPlaceholder]);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsStreaming(true);

    try {
      await streamLawAdvisor({
        accountantId,
        input: {
          question: trimmed,
          ...(activeSessionId === null ? {} : { sessionId: activeSessionId }),
        },
        signal: controller.signal,
        onChunk: (delta) => applyChunk(advisorId, delta),
        onDone: (answer) => applyDone(advisorId, answer, trimmed, nowIso),
      });
    } catch (error) {
      handleStreamFailure(error, controller, advisorId);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsStreaming(false);
    }
  };

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitQuestion();
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void submitQuestion();
    }
  };

  const isLoadingHistory =
    shouldLoadServerHistory && messagesQuery.isPending && messages.length === 0;
  const historyLoadError =
    shouldLoadServerHistory && messagesQuery.isError && messages.length === 0
      ? toErrorMessage(messagesQuery.error)
      : null;

  return (
    <>
      {open ? null : (
        <button
          ref={launcherRef}
          type="button"
          className="anuska-launcher"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-controls="anuska-drawer"
          aria-label="Deschide chatul cu Anuska, asistent legislativ"
        >
          <AnuskaAvatar size="md" />
          <span className="anuska-launcher-text">
            <span className="anuska-launcher-name">Anuska</span>
            <span className="anuska-launcher-sub">Asistent legislativ</span>
          </span>
        </button>
      )}

      {open ? (
        <aside
          aria-label="Anuska"
          id="anuska-drawer"
          className="anuska-drawer"
          aria-labelledby="anuska-drawer-title"
        >
          <header className="anuska-head">
            <div className="anuska-head-identity">
              <AnuskaAvatar size="md" />
              <div>
                <h2 id="anuska-drawer-title" className="anuska-title">
                  Anuska
                </h2>
                <p className="small muted">Asistent legislativ fiscal</p>
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="anuska-icon-btn"
              onClick={closeDrawer}
              aria-label="Închide panoul Anuska"
              title="Minimizează"
            >
              <Icon name="x" />
            </Button>
          </header>

          <AnuskaSessionBar
            sessions={sessionsQuery.data ?? []}
            activeSessionId={activeSessionId}
            hasDraftMessages={messages.length > 0}
            isLoadingSessions={sessionsQuery.isPending}
            isStreaming={isStreaming}
            isRenaming={renameMutation.isPending}
            isDeleting={deleteMutation.isPending}
            actionError={sessionActionError}
            onSelectSession={selectSession}
            onStartNewSession={() => selectSession(null)}
            onRenameSession={handleRenameSession}
            onDeleteSession={handleDeleteSession}
          />

          <div
            ref={scrollContainerRef}
            className="anuska-messages"
            aria-live="polite"
          >
            <div className="anuska-disclaimer-bar">
              <p className="small muted">{LAW_ADVISOR_DISCLAIMER_TEXT}</p>
            </div>

            <Alert tone="info" className="anuska-tip">
              {LAW_ADVISOR_TOPIC_TIP_TEXT}
            </Alert>

            <AnuskaConversationBody
              isLoadingHistory={isLoadingHistory}
              historyLoadError={historyLoadError}
              messages={messages}
            />
          </div>

          <div className="anuska-foot">
            {streamError ? (
              <Alert tone="danger" title="Răspunsul nu a putut fi generat">
                {streamError}
              </Alert>
            ) : null}

            <form onSubmit={handleSubmit} className="anuska-form" noValidate>
              <TextAreaField
                label="Întrebare pentru Anuska"
                placeholder="Ex.: Care este termenul de emitere a facturii conform art. 319?"
                rows={2}
                value={question}
                maxLength={LAW_ADVISOR_QUESTION_MAX_LENGTH}
                disabled={isStreaming}
                error={inputError}
                onKeyDown={handleTextareaKeyDown}
                onChange={(event) => {
                  const next = event.target.value.slice(
                    0,
                    LAW_ADVISOR_QUESTION_MAX_LENGTH,
                  );
                  setQuestion(next);
                  if (inputError) setInputError(undefined);
                }}
              />
              <div className="anuska-form-bar">
                <span
                  className="anuska-counter mono muted"
                  aria-label="Număr de caractere"
                >
                  {`${question.length} / ${LAW_ADVISOR_QUESTION_MAX_LENGTH}`}
                </span>
                <div className="spv-row">
                  {isStreaming ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon="stop"
                      onClick={stopStream}
                    >
                      Oprește
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      icon="send"
                      disabled={question.trim().length === 0}
                    >
                      Trimite
                    </Button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </aside>
      ) : null}
    </>
  );
}
