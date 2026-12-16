import { useState } from 'react';
import { LawAdvisorMessageRole } from '../../api/enums';
import type {
  AnuskaChatMessage,
  LawCitation,
  LawWebSource,
  LlmTokenUsage,
} from '../../api/types';
import { formatDateTime } from '../../lib/format';
import { SafeMarkdown } from '../../lib/safeMarkdown';
import { Button } from '../ui';
import { AnuskaAvatar } from './AnuskaAvatar';

const tokenFmt = new Intl.NumberFormat('ro-RO');

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatCitationLabel(citation: LawCitation): string {
  const prefix = citation.isMethodologicalNorm
    ? 'Norme metodologice'
    : citation.documentTitle || 'Codul Fiscal';
  const refParts = [citation.article, citation.paragraph].filter(Boolean);
  const reference =
    refParts.length > 0 ? refParts.join(' ') : citation.heading;
  return reference ? `${prefix} — ${reference}` : prefix;
}

function dedupeCitations(citations: readonly LawCitation[]): LawCitation[] {
  const seen = new Set<string>();
  const unique: LawCitation[] = [];
  for (const citation of citations) {
    const key = `${citation.isMethodologicalNorm ? 'N' : 'L'}|${citation.article ?? ''}|${citation.paragraph ?? ''}|${citation.heading}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(citation);
  }
  return unique;
}

function formatTokenUsage(usage: LlmTokenUsage | undefined): string | null {
  if (!usage) return null;
  const { inputTokens, outputTokens } = usage;
  if (inputTokens === null && outputTokens === null) return null;
  const total = (inputTokens ?? 0) + (outputTokens ?? 0);
  if (inputTokens !== null && outputTokens !== null) {
    return `Tokeni: ${tokenFmt.format(total)} total (${tokenFmt.format(inputTokens)} intrare · ${tokenFmt.format(outputTokens)} ieșire)`;
  }
  return `Tokeni: ${tokenFmt.format(total)} total`;
}

function CopyAnswerButton({ text }: Readonly<{ text: string }>) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      globalThis.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard write unavailable in insecure contexts.
    }
  };

  return (
    <Button
      variant="ghost"
      size="sm"
      icon={copied ? 'check' : 'copy'}
      onClick={handleCopy}
    >
      {copied ? 'Copiat' : 'Copiază'}
    </Button>
  );
}

function AdvisorSourcesList({
  citations,
  webSources,
}: Readonly<{
  citations: readonly LawCitation[];
  webSources: readonly LawWebSource[];
}>) {
  const uniqueCitations = dedupeCitations(citations);
  if (uniqueCitations.length === 0 && webSources.length === 0) return null;

  return (
    <div className="anuska-sources">
      <span className="anuska-sources-title">Surse:</span>
      <ul className="anuska-sources-list">
        {uniqueCitations.map((citation, idx) => {
          const label = formatCitationLabel(citation);
          return (
            <li key={`cit-${idx}`}>
              {isSafeHttpUrl(citation.sourceUrl) ? (
                <a
                  href={citation.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="spv-link"
                  title={citation.excerpt}
                >
                  {label}
                </a>
              ) : (
                <span title={citation.excerpt}>{label}</span>
              )}
            </li>
          );
        })}
        {webSources.map((source, idx) =>
          isSafeHttpUrl(source.url) ? (
            <li key={`web-${idx}`}>
              <a
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                className="spv-link"
              >
                {source.title}
              </a>
            </li>
          ) : null,
        )}
      </ul>
    </div>
  );
}

function AdvisorMessageFooter({
  message,
}: Readonly<{ message: AnuskaChatMessage }>) {
  const citations = message.citations ?? [];
  const webSources = message.webSources ?? [];
  const warnings = message.warnings ?? [];
  const tokenText = formatTokenUsage(message.usage);
  const hasContent = message.content.trim().length > 0;
  const showFooter =
    !message.streaming &&
    (hasContent ||
      citations.length > 0 ||
      webSources.length > 0 ||
      tokenText !== null);

  if (!showFooter) return null;

  return (
    <div className="anuska-msg-footer">
      <AdvisorSourcesList citations={citations} webSources={webSources} />
      {warnings.length > 0 ? (
        <div className="anuska-warnings">
          {warnings.map((warning, idx) => (
            <p key={idx} className="small muted">
              {warning}
            </p>
          ))}
        </div>
      ) : null}
      <div className="anuska-meta-bar">
        {tokenText ? <span className="anuska-tokens">{tokenText}</span> : <span />}
        {hasContent ? <CopyAnswerButton text={message.content} /> : null}
      </div>
    </div>
  );
}

export function AnuskaMessageList({
  messages,
}: Readonly<{ messages: readonly AnuskaChatMessage[] }>) {
  if (messages.length === 0) {
    return (
      <div className="anuska-welcome">
        <AnuskaAvatar size="md" />
        <h3 className="h3">Bună! Sunt Anuska.</h3>
        <p className="small muted">
          Întreabă-mă despre Codul Fiscal și Normele metodologice — de exemplu
          termene de facturare, plafoane microîntreprinderi, cote de TVA sau
          obligații declarative.
        </p>
      </div>
    );
  }

  return (
    <div className="anuska-messages-inner">
      {messages.map((message) =>
        message.role === LawAdvisorMessageRole.User ? (
          <article
            key={message.id}
            className="anuska-msg anuska-msg-user"
            aria-label="Întrebarea dvs."
          >
            <div className="anuska-msg-meta anuska-msg-meta-user">
              <time dateTime={message.createdAt}>
                {formatDateTime(message.createdAt)}
              </time>
            </div>
            <div className="anuska-bubble anuska-bubble-user">
              <p className="anuska-user-text">{message.content}</p>
            </div>
          </article>
        ) : (
          <article
            key={message.id}
            className="anuska-msg anuska-msg-advisor"
            aria-label="Răspuns Anuska"
          >
            <div className="anuska-msg-meta">
              <AnuskaAvatar size="sm" />
              <span className="strong">Anuska</span>
              <time dateTime={message.createdAt}>
                {formatDateTime(message.createdAt)}
              </time>
            </div>
            <div className="anuska-bubble anuska-bubble-advisor">
              {message.content ? (
                <SafeMarkdown content={message.content} />
              ) : (
                <p className="small muted">
                  {message.stopped
                    ? 'Răspuns oprit.'
                    : 'Se redactează răspunsul…'}
                </p>
              )}
              {message.stopped && message.content ? (
                <p className="anuska-stopped-note small muted">
                  Răspuns oprit la cerere.
                </p>
              ) : null}
              <AdvisorMessageFooter message={message} />
            </div>
          </article>
        ),
      )}
    </div>
  );
}
