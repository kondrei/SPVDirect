import { Fragment, type ReactNode } from 'react';

const INLINE_TOKEN_RE = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g;
const BULLET_LINE_RE = /^[ \t]*[-*•][ \t]+([^ \t].*)$/;
const ORDERED_LINE_RE = /^[ \t]*\d+[.)][ \t]+(\S.*)$/;
const HEADING_LINE_RE = /^[ \t]*#{1,4}[ \t]+(\S.*)$/;

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts = text.split(INLINE_TOKEN_RE);
  const nodes: ReactNode[] = [];

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      nodes.push(<strong key={i}>{part.slice(2, -2)}</strong>);
    } else if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      nodes.push(
        <code key={i} className="anuska-md-code">
          {part.slice(1, -1)}
        </code>,
      );
    } else {
      nodes.push(<Fragment key={i}>{part}</Fragment>);
    }
  }

  return nodes;
}

interface MarkdownBlock {
  kind: 'paragraph' | 'ul' | 'ol' | 'heading';
  lines: string[];
}

function classifyLine(
  rawLine: string,
): { kind: MarkdownBlock['kind']; text: string } | null {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;

  const heading = HEADING_LINE_RE.exec(rawLine);
  if (heading) return { kind: 'heading', text: heading[1].trim() };

  const bullet = BULLET_LINE_RE.exec(rawLine);
  if (bullet) return { kind: 'ul', text: bullet[1].trim() };

  const ordered = ORDERED_LINE_RE.exec(rawLine);
  if (ordered) return { kind: 'ol', text: ordered[1].trim() };

  return { kind: 'paragraph', text: trimmed };
}

function parseMarkdownBlocks(content: string): MarkdownBlock[] {
  const rawLines = content.replaceAll('\r\n', '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let current: MarkdownBlock | null = null;

  for (const rawLine of rawLines) {
    const classified = classifyLine(rawLine);
    if (!classified) {
      current = null;
      continue;
    }

    const canAppend =
      current !== null &&
      classified.kind !== 'heading' &&
      current.kind === classified.kind;

    if (canAppend && current) {
      current.lines.push(classified.text);
    } else {
      current = { kind: classified.kind, lines: [classified.text] };
      blocks.push(current);
    }
  }

  return blocks;
}

function renderParagraphLines(lines: readonly string[]): ReactNode {
  return lines.map((line, index) => (
    <Fragment key={index}>
      {index > 0 ? <br /> : null}
      {renderInlineMarkdown(line)}
    </Fragment>
  ));
}

export function SafeMarkdown({
  content,
}: Readonly<{ content: string }>) {
  const blocks = parseMarkdownBlocks(content);
  if (blocks.length === 0) return null;

  return (
    <div className="anuska-md">
      {blocks.map((block, index) => {
        if (block.kind === 'heading') {
          return (
            <p key={index} className="anuska-md-heading">
              <strong>{renderInlineMarkdown(block.lines[0])}</strong>
            </p>
          );
        }
        if (block.kind === 'ul') {
          return (
            <ul key={index} className="anuska-md-list">
              {block.lines.map((item, itemIdx) => (
                <li key={itemIdx}>{renderInlineMarkdown(item)}</li>
              ))}
            </ul>
          );
        }
        if (block.kind === 'ol') {
          return (
            <ol key={index} className="anuska-md-list">
              {block.lines.map((item, itemIdx) => (
                <li key={itemIdx}>{renderInlineMarkdown(item)}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={index} className="anuska-md-p">
            {renderParagraphLines(block.lines)}
          </p>
        );
      })}
    </div>
  );
}
