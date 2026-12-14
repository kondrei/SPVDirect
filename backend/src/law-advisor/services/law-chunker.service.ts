import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import * as cheerio from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import {
  CHARSET_HEADER_RE,
  CHARSET_META_RE,
  CHUNK_OVERLAP_CHARS,
  LAW_ARTICLE_CAPS_TITLE_RE,
  LAW_ARTICLE_DASHED_RE,
  LAW_ARTICLE_DUPLICATED_RE,
  LAW_ARTICLE_PREFIX_ONLY_RE,
  LAW_CHAPTER_RE,
  LAW_HTML_BLOCK_TAGS,
  LAW_HTML_NOISE_SELECTOR,
  LAW_INLINE_ARTICLE_PREFIX_RE,
  LAW_INLINE_NORME_PREFIX_RE,
  LAW_JUMP_LINK_TEXT_RE,
  LAW_LEADING_ITEM_MARKER_RE,
  LAW_LETTER_LINE_RE,
  LAW_NORMS_START_RE,
  LAW_PARAGRAPH_LINE_RE,
  LAW_SECTION_RE,
  LAW_SUP_NUMBER_HTML_RE,
  LAW_TITLE_RE,
  LAW_TOC_SUFFIX_RE,
  MAX_CHUNK_CHARS,
  MAX_HEADING_LINE_LENGTH,
  NORM_ARTICLE_REF_RE,
  NORM_CODUL_FISCAL_RE,
  NORM_POINT_PREFIX_RE,
  NORM_POINT_WITH_PARAGRAPH_RE,
  PARAGRAPH_REF_RESERVE_CHARS,
  REPEALED_STRIP_CHARS_RE,
  REPEALED_TOKEN,
} from '../dto/law-advisor.constants.js';
import { LawCode } from '../dto/law-advisor.enums.js';
import type {
  AlineatBlock,
  ChunkerSectionState,
  LawChunkingResult,
  LawEditionInfo,
  ParsedLawChunk,
} from '../dto/law-advisor.types.js';
import { parseLawEdition } from '../helpers/law-edition.js';
import { extractTemporalMetadata } from '../helpers/law-temporal.js';

function normalizeLine(text: string): string {
  return text.replaceAll('\u00a0', ' ').replaceAll(/\s+/g, ' ').trim();
}

function cleanHeading(text: string): string {
  return text.replace(LAW_TOC_SUFFIX_RE, '').trim();
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function isRepealedBodyLine(line: string): boolean {
  const withoutMarker = line.replace(LAW_LEADING_ITEM_MARKER_RE, '');
  const compact = withoutMarker.replaceAll(REPEALED_STRIP_CHARS_RE, '');
  return compact.toLowerCase() === REPEALED_TOKEN;
}

function isRepealedArticleHeading(line: string): boolean {
  const prefixMatch = LAW_ARTICLE_PREFIX_ONLY_RE.exec(line);
  if (!prefixMatch) return false;
  const tail = line.slice(prefixMatch[0].length);
  const compact = tail.replaceAll(REPEALED_STRIP_CHARS_RE, '');
  return compact.toLowerCase().endsWith(REPEALED_TOKEN);
}

function parseArticleHeadingNumber(line: string): string | null {
  const dashed = LAW_ARTICLE_DASHED_RE.exec(line)?.[1];
  if (dashed) return dashed;
  const duplicated = LAW_ARTICLE_DUPLICATED_RE.exec(line)?.[1];
  if (duplicated) return duplicated;
  const caps = LAW_ARTICLE_CAPS_TITLE_RE.exec(line)?.[1];
  if (caps) return caps;
  if (isRepealedArticleHeading(line)) {
    return LAW_ARTICLE_PREFIX_ONLY_RE.exec(line)?.[1] ?? null;
  }
  return null;
}

function splitInlineArticleBody(
  line: string,
): { header: string; body: string } | null {
  const prefixMatch = LAW_INLINE_ARTICLE_PREFIX_RE.exec(line);
  if (!prefixMatch) return null;
  const remainder = line.slice(prefixMatch[0].length).trim();
  if (!LAW_PARAGRAPH_LINE_RE.test(remainder)) return null;
  return {
    header: prefixMatch[1].trim(),
    body: remainder,
  };
}

function parseNormPointNumber(line: string): string | null {
  const withFirstParagraph = NORM_POINT_WITH_PARAGRAPH_RE.exec(line)?.[1];
  if (withFirstParagraph) return withFirstParagraph;
  const prefix = NORM_POINT_PREFIX_RE.exec(line)?.[1];
  if (!prefix) return null;
  if (NORM_ARTICLE_REF_RE.test(line) && NORM_CODUL_FISCAL_RE.test(line)) {
    return prefix;
  }
  return null;
}

function buildHeadingPath(state: ChunkerSectionState): string {
  return [state.title, state.chapter, state.section]
    .filter((part) => part.length > 0)
    .join(' · ');
}

function formatLawLabel(
  lawCode: LawCode,
  isMethodologicalNorm: boolean,
): string {
  return isMethodologicalNorm ? `${lawCode} (Norme metodologice)` : lawCode;
}

function buildPrefix(
  lawCode: LawCode,
  isMethodologicalNorm: boolean,
  headingPath: string,
  articleRef: string | null,
  paragraphRef: string | null,
): string {
  const parts = [
    formatLawLabel(lawCode, isMethodologicalNorm),
    headingPath,
    articleRef,
    paragraphRef,
  ].filter((part): part is string => Boolean(part && part.length > 0));
  return `[${parts.join(' · ')}]\n`;
}

function formatParagraphRef(
  normPointRef: string | null,
  labels: readonly string[],
): string | null {
  const uniqueLabels = [...new Set(labels)];
  let alinPart: string | null = null;
  if (uniqueLabels.length === 1) {
    alinPart = `alin. (${uniqueLabels[0]})`;
  } else if (uniqueLabels.length > 1) {
    alinPart = `alin. (${uniqueLabels[0]})-(${uniqueLabels.at(-1)})`;
  }

  if (normPointRef && alinPart) return `${normPointRef} ${alinPart}`;
  return normPointRef ?? alinPart;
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
  const overlap = Math.min(
    CHUNK_OVERLAP_CHARS,
    Math.floor(effectiveMax * 0.25),
  );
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
    cursor += Math.max(1, cut - overlap);
  }

  return slices;
}

function extractLetterItems(lines: readonly string[]): string[] {
  const items: string[] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (LAW_LETTER_LINE_RE.test(line) && current.length > 0) {
      items.push(current.join('\n'));
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) {
    items.push(current.join('\n'));
  }
  return items;
}

function packTextPieces(items: readonly string[], budget: number): string[] {
  const packed: string[] = [];
  let acc = '';

  for (const item of items) {
    if (item.length > budget) {
      if (acc) {
        packed.push(acc);
        acc = '';
      }
      packed.push(...splitLongText(item, budget));
      continue;
    }
    const candidate = acc ? `${acc}\n${item}` : item;
    if (candidate.length <= budget) {
      acc = candidate;
    } else {
      packed.push(acc);
      acc = item;
    }
  }
  if (acc) packed.push(acc);
  return packed;
}

function splitOversizedBlock(
  block: AlineatBlock,
  maxChars: number,
): AlineatBlock[] {
  if (block.text.length <= maxChars) return [block];

  const lines = block.text.split('\n');
  const firstLetterIdx = lines.findIndex((line) =>
    LAW_LETTER_LINE_RE.test(line),
  );

  if (firstLetterIdx <= 0) {
    return splitLongText(block.text, maxChars).map((piece) => ({
      label: block.label,
      text: piece,
    }));
  }

  const leadIn = lines.slice(0, firstLetterIdx).join('\n');
  const letterItems = extractLetterItems(lines.slice(firstLetterIdx));

  if (leadIn.length < Math.floor(maxChars * 0.45)) {
    const itemBudget = Math.max(200, maxChars - leadIn.length - 1);
    return packTextPieces(letterItems, itemBudget).map((chunkText) => ({
      label: block.label,
      text: `${leadIn}\n${chunkText}`,
    }));
  }

  const pieces = [
    ...splitLongText(leadIn, maxChars),
    ...packTextPieces(letterItems, maxChars),
  ];
  return pieces.map((piece) => ({
    label: block.label,
    text: piece,
  }));
}

function detectParagraphLabel(line: string): string | null {
  const paragraphMatch = LAW_PARAGRAPH_LINE_RE.exec(line);
  if (paragraphMatch) return paragraphMatch[1];
  return NORM_POINT_WITH_PARAGRAPH_RE.test(line) ? '1' : null;
}

function buildAlineatBlocks(lines: readonly string[]): AlineatBlock[] {
  const rawBlocks: { label: string | null; lines: string[] }[] = [];

  for (const line of lines) {
    const label = detectParagraphLabel(line);
    const last = rawBlocks.at(-1);
    if (label !== null || !last) {
      rawBlocks.push({ label, lines: [line] });
    } else {
      last.lines.push(line);
    }
  }

  if (
    rawBlocks.length >= 2 &&
    rawBlocks[0].label === null &&
    rawBlocks[1].label !== null
  ) {
    rawBlocks[1].lines = [...rawBlocks[0].lines, ...rawBlocks[1].lines];
    rawBlocks.shift();
  }

  return rawBlocks.map((entry) => ({
    label: entry.label,
    text: entry.lines.join('\n').trim(),
  }));
}

function packBlocks(
  lines: readonly string[],
  maxChars: number,
): { text: string; labels: string[] }[] {
  const effectiveMax = Math.max(200, maxChars);
  const blocks = buildAlineatBlocks(lines)
    .flatMap((block) => splitOversizedBlock(block, effectiveMax))
    .filter((block) => block.text.length > 0);

  const groups: { text: string; labels: string[] }[] = [];
  let currentTexts: string[] = [];
  let currentLabels: string[] = [];
  let currentLen = 0;

  for (const block of blocks) {
    const nextLen =
      currentTexts.length === 0
        ? block.text.length
        : currentLen + 1 + block.text.length;

    if (currentTexts.length > 0 && nextLen > effectiveMax) {
      groups.push({ text: currentTexts.join('\n'), labels: currentLabels });
      currentTexts = [];
      currentLabels = [];
      currentLen = 0;
    }

    currentTexts.push(block.text);
    if (block.label) currentLabels.push(block.label);
    currentLen =
      currentTexts.length === 1
        ? block.text.length
        : currentLen + 1 + block.text.length;
  }

  if (currentTexts.length > 0) {
    groups.push({ text: currentTexts.join('\n'), labels: currentLabels });
  }

  return groups;
}

function extractPlainText(nodes: readonly AnyNode[]): string {
  const parts: string[] = [];
  for (const node of nodes) {
    if (node.type === 'text') {
      parts.push(node.data);
    } else if (node.type === 'tag') {
      parts.push(extractPlainText(node.children));
    }
  }
  return parts.join('');
}

function handleTagNode(
  node: Element,
  lines: string[],
  inline: string[],
  flushInline: () => void,
): void {
  const tag = node.name.toLowerCase();
  if (tag === 'br') {
    flushInline();
    return;
  }

  if (tag === 'sup') {
    const supText = normalizeLine(extractPlainText(node.children));
    if (supText.length > 0 && supText.length <= 4 && !supText.includes(' ')) {
      inline.push(`^${supText}`);
    } else {
      collectDomLines(node.children, lines, inline);
    }
    return;
  }

  if (LAW_HTML_BLOCK_TAGS.has(tag)) {
    flushInline();
    collectDomLines(node.children, lines, inline);
    flushInline();
    return;
  }

  collectDomLines(node.children, lines, inline);
}

function collectDomLines(
  nodes: readonly AnyNode[],
  lines: string[],
  inline: string[],
): void {
  const flushInline = () => {
    if (inline.length === 0) return;
    const text = normalizeLine(inline.join(''));
    inline.length = 0;
    if (text) lines.push(text);
  };

  for (const node of nodes) {
    if (node.type === 'text') {
      inline.push(node.data);
    } else if (node.type === 'tag') {
      handleTagNode(node, lines, inline, flushInline);
    }
  }
}

function resetArticleScope(state: ChunkerSectionState): void {
  state.articleRef = null;
  state.articleHeaderLine = null;
  state.normPointRef = null;
  state.isMethodologicalNorm = state.inNormsPart;
  state.lawCode = state.inNormsPart
    ? LawCode.NormeMetodologice
    : LawCode.CodFiscal;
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
    return this.parseHtml(html).chunks;
  }

  parseHtml(html: string): LawChunkingResult {
    const lines = this.extractLines(html);
    const edition = parseLawEdition(lines);
    const chunks: ParsedLawChunk[] = [];
    const counters = { droppedChunks: 0, hasSeenHeading: false };
    const preambleLines: string[] = [];

    const state: ChunkerSectionState = {
      lawCode: LawCode.CodFiscal,
      title: '',
      chapter: '',
      section: '',
      articleRef: null,
      articleHeaderLine: null,
      isMethodologicalNorm: false,
      inNormsPart: false,
      normPointRef: null,
      bodyLines: [],
    };

    for (const line of lines) {
      this.consumeLine(line, state, chunks, edition, counters, preambleLines);
    }
    this.flushSection(state, chunks, edition, counters);

    if (
      !counters.hasSeenHeading &&
      chunks.length === 0 &&
      preambleLines.length > 0
    ) {
      state.bodyLines = [...preambleLines];
      this.flushSection(state, chunks, edition, counters);
    } else if (counters.hasSeenHeading && preambleLines.length > 0) {
      counters.droppedChunks += 1;
    }

    return {
      chunks,
      droppedChunks: counters.droppedChunks,
      edition,
    };
  }

  private extractLines(html: string): string[] {
    const preNormalized = html.replaceAll(LAW_SUP_NUMBER_HTML_RE, '^$1');
    const $ = cheerio.load(preNormalized);
    $(LAW_HTML_NOISE_SELECTOR).remove();
    $('a[href^="#"]')
      .filter((_, element) =>
        LAW_JUMP_LINK_TEXT_RE.test(normalizeLine($(element).text())),
      )
      .remove();

    const body = $('body');
    const roots =
      body.length > 0
        ? body.contents().toArray()
        : $.root().contents().toArray();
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
    edition: LawEditionInfo,
    counters: { droppedChunks: number; hasSeenHeading: boolean },
    preambleLines: string[],
  ): void {
    if (
      line.length <= MAX_HEADING_LINE_LENGTH &&
      this.tryConsumeStructuralHeading(line, state, chunks, edition, counters)
    ) {
      return;
    }

    if (state.inNormsPart) {
      this.consumeNormsPartLine(line, state, chunks, edition, counters);
      return;
    }

    if (this.tryConsumeCodeMarkerLine(line, state, chunks, edition, counters)) {
      return;
    }

    if (counters.hasSeenHeading) {
      state.bodyLines.push(line);
    } else {
      preambleLines.push(line);
    }
  }

  private tryConsumeStructuralHeading(
    line: string,
    state: ChunkerSectionState,
    chunks: ParsedLawChunk[],
    edition: LawEditionInfo,
    counters: { droppedChunks: number; hasSeenHeading: boolean },
  ): boolean {
    if (LAW_NORMS_START_RE.test(line)) {
      counters.hasSeenHeading = true;
      this.flushSection(state, chunks, edition, counters);
      state.inNormsPart = true;
      state.title = '';
      state.chapter = '';
      state.section = '';
      resetArticleScope(state);
      return true;
    }

    if (LAW_TITLE_RE.test(line)) {
      counters.hasSeenHeading = true;
      this.flushSection(state, chunks, edition, counters);
      state.title = cleanHeading(line);
      state.chapter = '';
      state.section = '';
      resetArticleScope(state);
      return true;
    }

    if (LAW_CHAPTER_RE.test(line)) {
      counters.hasSeenHeading = true;
      this.flushSection(state, chunks, edition, counters);
      state.chapter = cleanHeading(line);
      state.section = '';
      resetArticleScope(state);
      return true;
    }

    if (LAW_SECTION_RE.test(line)) {
      counters.hasSeenHeading = true;
      this.flushSection(state, chunks, edition, counters);
      state.section = cleanHeading(line);
      resetArticleScope(state);
      return true;
    }

    return false;
  }

  private tryConsumeCodeMarkerLine(
    line: string,
    state: ChunkerSectionState,
    chunks: ParsedLawChunk[],
    edition: LawEditionInfo,
    counters: { droppedChunks: number; hasSeenHeading: boolean },
  ): boolean {
    const articleNum =
      line.length <= MAX_HEADING_LINE_LENGTH
        ? parseArticleHeadingNumber(line)
        : null;
    if (articleNum !== null) {
      counters.hasSeenHeading = true;
      this.flushSection(state, chunks, edition, counters);
      state.articleRef = `Art. ${articleNum}`;
      state.normPointRef = null;
      state.isMethodologicalNorm = false;
      state.lawCode = LawCode.CodFiscal;

      if (isRepealedArticleHeading(line)) {
        state.articleHeaderLine = line;
        return true;
      }

      const inlineSplit = splitInlineArticleBody(line);
      if (inlineSplit) {
        state.articleHeaderLine = inlineSplit.header;
        state.bodyLines.push(inlineSplit.body);
      } else {
        state.articleHeaderLine = line;
      }
      return true;
    }

    if (LAW_INLINE_NORME_PREFIX_RE.test(line)) {
      counters.hasSeenHeading = true;
      this.flushSection(state, chunks, edition, counters);
      state.articleHeaderLine = null;
      state.normPointRef = null;
      state.isMethodologicalNorm = true;
      state.lawCode = LawCode.NormeMetodologice;
      const colonIdx = line.indexOf(':');
      if (colonIdx !== -1 && line.slice(colonIdx + 1).trim().length > 0) {
        state.bodyLines.push(line);
      }
      return true;
    }

    return false;
  }

  private consumeNormsPartLine(
    line: string,
    state: ChunkerSectionState,
    chunks: ParsedLawChunk[],
    edition: LawEditionInfo,
    counters: { droppedChunks: number; hasSeenHeading: boolean },
  ): void {
    const normPointNum = parseNormPointNumber(line);
    if (normPointNum !== null) {
      this.flushSection(state, chunks, edition, counters);
      state.normPointRef = `pct. ${normPointNum}`;
      const referencedArt = NORM_ARTICLE_REF_RE.exec(line);
      state.articleRef = referencedArt ? `Art. ${referencedArt[1]}` : null;
      state.articleHeaderLine = null;
      state.bodyLines.push(line);
      return;
    }

    const hasHierarchy =
      state.title.length > 0 ||
      state.chapter.length > 0 ||
      state.section.length > 0 ||
      state.normPointRef !== null;
    if (hasHierarchy) {
      state.bodyLines.push(line);
    }
  }

  private flushSection(
    state: ChunkerSectionState,
    chunks: ParsedLawChunk[],
    edition: LawEditionInfo,
    counters: { droppedChunks: number; hasSeenHeading: boolean },
  ): void {
    const rawBodyLines = state.bodyLines;
    const headerLine = state.articleHeaderLine;
    state.bodyLines = [];
    state.articleHeaderLine = null;

    const normativeLines = rawBodyLines.filter(
      (line) => !isRepealedBodyLine(line),
    );

    if (normativeLines.length === 0) {
      if (headerLine !== null || rawBodyLines.length > 0) {
        counters.droppedChunks += 1;
      }
      return;
    }

    const linesToPack = headerLine
      ? [headerLine, ...normativeLines]
      : normativeLines;

    const defaultHeading = state.isMethodologicalNorm
      ? 'Norme metodologice Codul Fiscal'
      : 'Codul Fiscal';
    const headingPath = buildHeadingPath(state) || defaultHeading;

    const basePrefix = buildPrefix(
      state.lawCode,
      state.isMethodologicalNorm,
      headingPath,
      state.articleRef,
      null,
    );
    const maxBodyChars = Math.max(
      200,
      MAX_CHUNK_CHARS - basePrefix.length - PARAGRAPH_REF_RESERVE_CHARS,
    );
    const groups = packBlocks(linesToPack, maxBodyChars);
    const headingContext = [headingPath, headerLine ?? '']
      .filter(Boolean)
      .join(' ');

    for (const group of groups) {
      const paragraphRef = formatParagraphRef(state.normPointRef, group.labels);
      const prefix = buildPrefix(
        state.lawCode,
        state.isMethodologicalNorm,
        headingPath,
        state.articleRef,
        paragraphRef,
      );
      const content = `${prefix}${group.text}`;
      const temporal = extractTemporalMetadata(
        group.text,
        headingContext,
        edition.asOfYear,
      );

      chunks.push({
        chunkIndex: chunks.length,
        lawCode: state.lawCode,
        title: state.title,
        chapter: state.chapter,
        section: state.section,
        articleRef: state.articleRef,
        paragraphRef,
        headingPath,
        isMethodologicalNorm: state.isMethodologicalNorm,
        isTransitional: temporal.isTransitional,
        referencedYears: temporal.referencedYears,
        effectiveFrom: null,
        effectiveTo: null,
        content,
        contentHash: sha256(content),
      });
    }
  }
}
