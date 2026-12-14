import { useQueryClient } from '@tanstack/react-query';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { ApiError } from '../../api/client';
import { streamLawAdvisor } from '../../api/hooks/lawAdvisor';
import { keys, removeAccountData } from '../../api/hooks/queryKeys';
import type { AnuskaChatMessage, LawAdvisorAnswer } from '../../api/types';
import {
  LAW_ADVISOR_DISCLAIMER_TEXT,
  LAW_ADVISOR_NETWORK_MESSAGE,
  LAW_ADVISOR_QUESTION_MAX_LENGTH,
  LAW_ADVISOR_QUESTION_MIN_LENGTH,
} from '../../common/constants';
import { Alert, Button, Icon, TextAreaField } from '../ui';
import { AnuskaAvatar } from './AnuskaAvatar';
import { AnuskaMessageList } from './AnuskaMessageList';

let nextMessageSeq = 1;
function createMessageId(prefix: string): string {
  nextMessageSeq += 1;
  return `${prefix}-${Date.now()}-${nextMessageSeq}`;
}

export function AnuskaChatWidget({
  accountantId,
}: Readonly<{ accountantId: number }>) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [inputError, setInputError] = useState<string | undefined>();
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [messages, setMessages] = useState<AnuskaChatMessage[]>([]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const launcherRef = useRef<HTMLButtonElement | null>(null);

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
  }, [messages, open]);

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

  const applyChunk = (advisorId: string, delta: string) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === advisorId ? { ...msg, content: msg.content + delta } : msg,
      ),
    );
  };

  const applyDone = (advisorId: string, answer: LawAdvisorAnswer) => {
    setMessages((prev) =>
      prev.map((msg) =>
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
    setQuestion('');

    const nowIso = new Date().toISOString();
    const userMessage: AnuskaChatMessage = {
      id: createMessageId('user'),
      role: 'user',
      content: trimmed,
      createdAt: nowIso,
    };
    const advisorId = createMessageId('advisor');
    const advisorPlaceholder: AnuskaChatMessage = {
      id: advisorId,
      role: 'advisor',
      content: '',
      createdAt: nowIso,
      streaming: true,
    };

    setMessages((prev) => [...prev, userMessage, advisorPlaceholder]);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsStreaming(true);

    try {
      await streamLawAdvisor({
        accountantId,
        input: { question: trimmed },
        signal: controller.signal,
        onChunk: (delta) => applyChunk(advisorId, delta),
        onDone: (answer) => applyDone(advisorId, answer),
      });
    } catch (error) {
      if (controller.signal.aborted) {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === advisorId
              ? { ...msg, streaming: false, stopped: true }
              : msg,
          ),
        );
      } else {
        if (error instanceof ApiError && error.status === 401) {
          removeAccountData(queryClient);
          void queryClient.invalidateQueries({ queryKey: keys.me });
        }
        const message =
          error instanceof ApiError
            ? error.message
            : LAW_ADVISOR_NETWORK_MESSAGE;
        setStreamError(message);
        setMessages((prev) =>
          prev.filter(
            (msg) => !(msg.id === advisorId && msg.content.length === 0),
          ),
        );
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsStreaming(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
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
          id="anuska-drawer"
          className="anuska-drawer"
          role="dialog"
          aria-modal="false"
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
              onClick={closeDrawer}
              aria-label="Închide panoul Anuska"
              title="Minimizează"
            >
              <Icon name="x" />
            </Button>
          </header>

          <div className="anuska-disclaimer-bar">
            <p className="small muted">{LAW_ADVISOR_DISCLAIMER_TEXT}</p>
          </div>

          <div
            ref={scrollContainerRef}
            className="anuska-messages"
            aria-live="polite"
          >
            <AnuskaMessageList messages={messages} />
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
