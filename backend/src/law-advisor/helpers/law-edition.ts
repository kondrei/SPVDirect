import {
  EDITION_SCAN_LINES,
  LAW_EDITION_PREFIX,
  LAW_YEAR_RE,
  MAX_LEGAL_YEAR,
  MIN_LEGAL_YEAR,
  NORMS_EDITION_HINT_RE,
} from '../dto/law-advisor.constants.js';
import type { LawEditionInfo } from '../dto/law-advisor.types.js';

export function extractLegalYears(text: string): number[] {
  const seen = new Set<number>();
  const regex = new RegExp(LAW_YEAR_RE.source, 'g');
  let match = regex.exec(text);

  while (match !== null) {
    const year = Number(match[1]);
    if (year >= MIN_LEGAL_YEAR && year <= MAX_LEGAL_YEAR) {
      seen.add(year);
    }
    match = regex.exec(text);
  }
  return [...seen].sort((a, b) => a - b);
}

function extractEditionValue(line: string): string | null {
  if (!line.toLowerCase().startsWith(LAW_EDITION_PREFIX)) {
    return null;
  }
  const colonIdx = line.indexOf(':', LAW_EDITION_PREFIX.length);
  if (colonIdx === -1) return null;
  const remainder = line.slice(LAW_EDITION_PREFIX.length, colonIdx).trim();
  if (remainder.length > 0) return null;
  const editionValue = line.slice(colonIdx + 1).trim();
  return editionValue.length > 0 ? editionValue : null;
}

export function parseLawEdition(lines: readonly string[]): LawEditionInfo {
  const limit = Math.min(lines.length, EDITION_SCAN_LINES);
  let lawEdition: string | null = null;
  let normsEdition: string | null = null;
  let sawNormsHeader = false;

  for (let i = 0; i < limit; i += 1) {
    const line = lines[i];
    const editionValue = extractEditionValue(line);
    if (editionValue === null) {
      if (NORMS_EDITION_HINT_RE.test(line)) {
        sawNormsHeader = true;
      }
      continue;
    }

    const looksLikeNorms =
      sawNormsHeader ||
      (lawEdition !== null && NORMS_EDITION_HINT_RE.test(editionValue));

    if (looksLikeNorms && normsEdition === null) {
      normsEdition = editionValue;
      sawNormsHeader = false;
    } else if (lawEdition === null) {
      lawEdition = editionValue;
    } else {
      normsEdition ??= editionValue;
    }
  }

  const editionYears = [lawEdition, normsEdition]
    .filter((value): value is string => value !== null)
    .flatMap((value) => extractLegalYears(value));

  return {
    lawEdition,
    normsEdition,
    asOfYear: editionYears.length > 0 ? Math.max(...editionYears) : null,
  };
}
