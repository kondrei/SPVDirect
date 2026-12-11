import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import * as cheerio from 'cheerio';
import type { AnyNode } from 'domhandler';
import {
  CHARSET_HEADER_RE,
  CHARSET_META_RE,
  CHUNK_OVERLAP_CHARS,
  LAW_ARTICLE_LINE_RE,
  LAW_CHAPTER_RE,
  LAW_HTML_BLOCK_TAGS,
  LAW_HTML_NOISE_SELECTOR,
  LAW_SECTION_RE,
  LAW_TITLE_RE,
  MAX_CHUNK_CHARS,
  MAX_HEADING_LINE_LENGTH,
} from '../dto/law-advisor.constants.js';
import type {
  ChunkerSectionState,
  ParsedLawChunk,
} from '../dto/law-advisor.types.js';

function normalizeLine(text: string): string {
  return text.replaceAll('\u00a0', ' ').replaceAll(/\s+/g, ' ').trim();
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function buildHeadingPath(state: ChunkerSectionState): string {
  return [state.title, state.chapter, state.section]
    .filter((part) => part.length > 0)
    .join(' · ');
}

function buildPrefix(headingPath: string, articleRef: string | null): string {
  const parts = [headingPath, articleRef].filter(
    (part): part is string => Boolean(part),
  );
  return parts.length > 0 ? `[${parts.join(' · ')}]\n` : '';
}

function findSplitPoint(text: string, limit: number): number {
  if (text.length <= limit) return text.length;
  const minCut = Math.floor(limit * 0.5);
  const newlineIdx = text.lastIndexOf('\n', limit);
  if (newlineIdx >= minCut) return newlineIdx;
  const sentenceIdx = text.lastIndexOf('. ', limit);
  if (sentenceIdx >= minCut) return sentenceIdx + 1;
  const spaceIdx = text.lastIndexOf(' ', limit);
  if (spaceIdx >= minCut) return spaceIdx;
  return limit;
}

function splitLongText(text: string, maxChars: number): string[] {
  const effectiveMax = Math.max(200, maxChars);
  const overlap = Math.min(CHUNK_OVERLAP_CHARS, Math.floor(effectiveMax * 0.25));
  const slices: string[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const remaining = text.slice(cursor);
    if (remaining.length <= effectiveMax) {
      const trimmed = remaining.trim();
      if (trimmed) slices.push(trimmed);
      break;
    }

    const cut = findSplitPoint(remaining, effectiveMax);
    const piece = remaining.slice(0, cut).trim();
    if (piece) slices.push(piece);

    const step = Math.max(1, cut - overlap);
    cursor += step;
  }

  return slices;
}

function collectDomLines(nodes: AnyNode[], lines: string[], inline: string[]): void {
  const flushInline = () => {
    if (inline.length === 0) return;
    const text = normalizeLine(inline.join(''));
    inline.length = 0;
    if (text) lines.push(text);
  };

  for (const node of nodes) {
    if (node.type === 'text') {
      inline.push(node.data);
      continue;
    }
    if (node.type !== 'tag') continue;

    const tag = node.name.toLowerCase();
    if (tag === 'br') {
      flushInline();
      continue;
    }

    if (LAW_HTML_BLOCK_TAGS.has(tag)) {
      flushInline();
      collectDomLines(node.children, lines, inline);
      flushInline();
    } else {
      collectDomLines(node.children, lines, inline);
    }
  }
}

@Injectable()
export class LawChunkerService {
  decodeHtmlBuffer(buffer: Buffer, contentType?: string): string {
    const headerCharset = contentType
      ? CHARSET_HEADER_RE.exec(contentType)?.[1]
      : undefined;
    const headLatin1 = buffer.subarray(0, 4096).toString('latin1');
    const metaCharset = CHARSET_META_RE.exec(headLatin1)?.[1];
    const charset = (headerCharset ?? metaCharset ?? 'utf-8').toLowerCase();

    try {
      return new TextDecoder(charset).decode(buffer);
    } catch {
      return new TextDecoder('utf-8').decode(buffer);
    }
  }

  chunkHtml(html: string): ParsedLawChunk[] {
    const lines = this.extractLines(html);
    const chunks: ParsedLawChunk[] = [];
    const state: ChunkerSectionState = {
      title: '',
      chapter: '',
      section: '',
      articleRef: null,
      lines: [],
    };

    for (const line of lines) {
      this.consumeLine(line, state, chunks);
    }
    this.flushSection(state, chunks);

    return chunks;
  }

  private extractLines(html: string): string[] {
    const $ = cheerio.load(html);
    $(LAW_HTML_NOISE_SELECTOR).remove();

    const body = $('body');
    const roots = body.length > 0 ? body.contents().toArray() : $.root().contents().toArray();
    const lines: string[] = [];
    const inline: string[] = [];
    collectDomLines(roots, lines, inline);
    const trailing = normalizeLine(inline.join(''));
    if (trailing) lines.push(trailing);
    return lines;
  }

  private consumeLine(
    line: string,
    state: ChunkerSectionState,
    chunks: ParsedLawChunk[],
  ): void {
    const isHeadingLength = line.length <= MAX_HEADING_LINE_LENGTH;

    if (isHeadingLength && LAW_TITLE_RE.test(line)) {
      this.flushSection(state, chunks);
      state.title = line;
      state.chapter = '';
      state.section = '';
      state.articleRef = null;
      return;
    }

    if (isHeadingLength && LAW_CHAPTER_RE.test(line)) {
      this.flushSection(state, chunks);
      state.chapter = line;
      state.section = '';
      state.articleRef = null;
      return;
    }

    if (isHeadingLength && LAW_SECTION_RE.test(line)) {
      this.flushSection(state, chunks);
      state.section = line;
      state.articleRef = null;
      return;
    }

    const articleMatch = isHeadingLength
      ? LAW_ARTICLE_LINE_RE.exec(line)
      : null;
    if (articleMatch) {
      this.flushSection(state, chunks);
      state.articleRef = `Art. ${articleMatch[1]}`;
      state.lines.push(line);
      return;
    }

    state.lines.push(line);
  }

  private flushSection(
    state: ChunkerSectionState,
    chunks: ParsedLawChunk[],
  ): void {
    if (state.lines.length === 0) return;

    const body = state.lines.join('\n').trim();
    state.lines = [];
    if (!body) return;

    const headingPath = buildHeadingPath(state) || 'Codul Fiscal';
    const prefix = buildPrefix(headingPath, state.articleRef);
    const maxBodyChars = Math.max(200, MAX_CHUNK_CHARS - prefix.length);
    const parts = splitLongText(body, maxBodyChars);

    for (const part of parts) {
      const content = `${prefix}${part}`;
      chunks.push({
        chunkIndex: chunks.length,
        articleRef: state.articleRef,
        headingPath,
        content,
        contentHash: sha256(content),
      });
    }
  }
}
