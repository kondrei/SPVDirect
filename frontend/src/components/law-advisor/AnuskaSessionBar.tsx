import { useState, type SubmitEvent } from 'react';
import type { LawAdvisorSessionSummary } from '../../api/types';
import { LAW_ADVISOR_SESSION_TITLE_MAX_LENGTH } from '../../common/constants';
import { SelectField } from '../SelectField';
import { Alert, Button, Icon, TextField } from '../ui';

export function AnuskaSessionBar({
  sessions,
  activeSessionId,
  hasDraftMessages,
  isLoadingSessions,
  isStreaming,
  isRenaming,
  isDeleting,
  actionError,
  onSelectSession,
  onStartNewSession,
  onRenameSession,
  onDeleteSession,
}: Readonly<{
  sessions: readonly LawAdvisorSessionSummary[];
  activeSessionId: number | null;
  hasDraftMessages: boolean;
  isLoadingSessions: boolean;
  isStreaming: boolean;
  isRenaming: boolean;
  isDeleting: boolean;
  actionError: string | null;
  onSelectSession: (sessionId: number | null) => void;
  onStartNewSession: () => void;
  onRenameSession: (title: string) => Promise<void>;
  onDeleteSession: () => Promise<void>;
}>) {
  const [editingSessionId, setEditingSessionId] = useState<number | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [titleError, setTitleError] = useState<string | undefined>();

  const activeSession =
    activeSessionId === null
      ? undefined
      : sessions.find((item) => item.id === activeSessionId);
  const showRenameForm =
    activeSessionId !== null && editingSessionId === activeSessionId;

  const openRenameForm = () => {
    if (activeSessionId === null) return;
    setEditingSessionId(activeSessionId);
    setDraftTitle(activeSession?.title ?? '');
    setTitleError(undefined);
  };

  const closeRenameForm = () => {
    setEditingSessionId(null);
    setDraftTitle('');
    setTitleError(undefined);
  };

  const handleRenameSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = draftTitle.trim();
    if (!trimmed) {
      setTitleError('Titlul conversației nu poate fi gol.');
      return;
    }
    setTitleError(undefined);
    try {
      await onRenameSession(trimmed);
      closeRenameForm();
    } catch {
      // Error banner is displayed via actionError from parent.
    }
  };

  return (
    <div className="anuska-session-bar">
      <div className="anuska-session-controls">
        <div className="anuska-session-select">
          <SelectField
            label="Conversație"
            value={activeSessionId === null ? '' : String(activeSessionId)}
            disabled={isStreaming}
            onChange={(event) => {
              closeRenameForm();
              const raw = event.target.value;
              onSelectSession(raw ? Number(raw) : null);
            }}
          >
            <option value="">
              {isLoadingSessions && sessions.length === 0
                ? 'Conversație nouă (se încarcă…)'
                : 'Conversație nouă'}
            </option>
            {activeSessionId !== null && !activeSession ? (
              <option value={String(activeSessionId)}>
                Conversație activă
              </option>
            ) : null}
            {sessions.map((session) => (
              <option key={session.id} value={String(session.id)}>
                {session.title}
              </option>
            ))}
          </SelectField>
        </div>

        <div className="anuska-session-actions">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon="plus"
            disabled={
              isStreaming || (activeSessionId === null && !hasDraftMessages)
            }
            onClick={() => {
              closeRenameForm();
              onStartNewSession();
            }}
          >
            Conversație nouă
          </Button>
          {activeSessionId === null ? null : (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="anuska-icon-btn"
                disabled={isStreaming || isDeleting}
                onClick={openRenameForm}
                aria-label="Redenumește conversația"
                title="Redenumește conversația"
              >
                <Icon name="edit" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="anuska-icon-btn"
                loading={isDeleting}
                disabled={isStreaming || isDeleting}
                onClick={() => {
                  closeRenameForm();
                  void onDeleteSession();
                }}
                aria-label="Șterge conversația"
                title="Șterge conversația"
              >
                <Icon name="trash" />
              </Button>
            </>
          )}
        </div>
      </div>

      {showRenameForm ? (
        <form
          className="anuska-rename-form"
          onSubmit={(event) => void handleRenameSubmit(event)}
          noValidate
        >
          <TextField
            label="Titlu conversație"
            value={draftTitle}
            maxLength={LAW_ADVISOR_SESSION_TITLE_MAX_LENGTH}
            disabled={isRenaming}
            error={titleError}
            onChange={(event) => {
              setDraftTitle(
                event.target.value.slice(0, LAW_ADVISOR_SESSION_TITLE_MAX_LENGTH),
              );
              if (titleError) setTitleError(undefined);
            }}
          />
          <div className="anuska-rename-actions">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isRenaming}
              onClick={closeRenameForm}
            >
              Anulează
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={isRenaming}
              disabled={draftTitle.trim().length === 0}
            >
              Salvează
            </Button>
          </div>
        </form>
      ) : null}

      {actionError ? <Alert tone="danger">{actionError}</Alert> : null}
    </div>
  );
}
