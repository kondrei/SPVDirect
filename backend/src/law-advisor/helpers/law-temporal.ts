import {
  ACT_SIGNED_DATE_RE,
  FISCAL_YEAR_NOUN_RE,
  MAX_LEGAL_YEAR,
  MIN_LEGAL_YEAR,
  MONITORUL_OFICIAL_DATE_RE,
  OPEN_START_DATE_RE,
  OPEN_START_DIRECT_RE,
  POINT_YEAR_AFERENT_RE,
  POINT_YEAR_DEC31_RE,
  POINT_YEAR_FOR_IN_RE,
  ROMANIAN_MONTHS,
  TRANSITIONAL_HEADING_RE,
  UNTIL_DATE_YEAR_RE,
  UNTIL_YEAR_DIRECT_RE,
  WORD_BEFORE_YEAR_RE,
} from '../dto/law-advisor.constants.js';
import type { LawTemporalMetadata } from '../dto/law-advisor.types.js';

function collectRegexYears(patterns: readonly RegExp[], text: string): number[] {
  const years = new Set<number>();
  for (const pattern of patterns) {
    const regex = new RegExp(pattern.source, pattern.flags);
    let match = regex.exec(text);
    while (match !== null) {
      const year = Number(match[1]);
      if (year >= MIN_LEGAL_YEAR && year <= MAX_LEGAL_YEAR) {
        years.add(year);
      }
      match = regex.exec(text);
    }
  }
  return [...years].sort((a, b) => a - b);
}

function collectMonthYears(text: string): number[] {
  const years = new Set<number>();
  const regex = new RegExp(
    WORD_BEFORE_YEAR_RE.source,
    WORD_BEFORE_YEAR_RE.flags,
  );
  let match = regex.exec(text);
  while (match !== null) {
    if (ROMANIAN_MONTHS.has(match[1].toLowerCase())) {
      const year = Number(match[2]);
      if (year >= MIN_LEGAL_YEAR && year <= MAX_LEGAL_YEAR) {
        years.add(year);
      }
    }
    match = regex.exec(text);
  }
  return [...years].sort((a, b) => a - b);
}

export function extractTemporalMetadata(
  text: string,
  headingContext: string,
  asOfYear: number | null,
): LawTemporalMetadata {
  const sanitized = text
    .replaceAll(MONITORUL_OFICIAL_DATE_RE, ' ')
    .replaceAll(ACT_SIGNED_DATE_RE, ' ');

  const dateYears = [
    ...collectRegexYears([FISCAL_YEAR_NOUN_RE], sanitized),
    ...collectMonthYears(sanitized),
  ];
  const untilYears = collectRegexYears(
    [UNTIL_YEAR_DIRECT_RE, UNTIL_DATE_YEAR_RE],
    sanitized,
  );
  const pointYears = collectRegexYears(
    [POINT_YEAR_FOR_IN_RE, POINT_YEAR_AFERENT_RE, POINT_YEAR_DEC31_RE],
    sanitized,
  );
  const openStartYears = collectRegexYears(
    [OPEN_START_DIRECT_RE, OPEN_START_DATE_RE],
    sanitized,
  );

  const allYears = new Set<number>([
    ...dateYears,
    ...untilYears,
    ...pointYears,
    ...openStartYears,
  ]);
  const referencedYears = [...allYears].sort((a, b) => a - b);

  const baselineYear = asOfYear ?? new Date().getUTCFullYear();
  const hasTransitionalHeading = TRANSITIONAL_HEADING_RE.test(headingContext);
  const hasActiveEndYear =
    untilYears.length > 0 && Math.max(...untilYears) >= baselineYear;
  const hasExpiredEndYear = untilYears.length > 0 && !hasActiveEndYear;
  const hasOnlyPastPointYears =
    !hasActiveEndYear &&
    pointYears.length > 0 &&
    Math.max(...pointYears) < baselineYear &&
    openStartYears.length === 0;

  return {
    referencedYears,
    isTransitional:
      hasTransitionalHeading || hasExpiredEndYear || hasOnlyPastPointYears,
  };
}
