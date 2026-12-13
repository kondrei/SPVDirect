import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isAxiosError } from 'axios';
import { ApiLogsService } from '../../api-logs/api-logs.service.js';
import { ApiLogMethod, ApiLogService } from '../../api-logs/dto/api-log.enums.js';
import { trackApiCall } from '../../api-logs/track-api-call.js';
import type { Env } from '../../config/env.validation.js';
import {
  ANAF_CALENDAR_MAX_BYTES,
  ANAF_CALENDAR_MAX_SHIFT_DAYS,
  ANAF_HTTP_TIMEOUT_MS,
  FISCAL_OBLIGATION_CATALOG,
  HTML_ENTITY_MAP,
  ROMANIAN_MONTH_MAP,
  ROMANIAN_WEEKDAY_MAP,
} from '../dto/fiscal-calendar.constants.js';
import { FiscalObligationCode } from '../dto/fiscal-calendar.enums.js';
import type { AnafCalendarParsedOverride } from '../dto/fiscal-calendar.types.js';
import {
  computeDeadlineDate,
  daysBetweenIso,
  formatIsoDate,
} from '../helpers/romanian-holidays.js';
import { FiscalCalendarOverrideRepository } from '../repositories/fiscal-calendar-override.repository.js';

const H1_PATTERN = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i;
const CARD_SPLIT_PATTERN = /<div\b[^>]*\bclass="card"[^>]*>/i;
const DATE_VALUE_PATTERN = /<div\b[^>]*\bclass="date-value"[^>]*>([\s\S]*?)<\/div>/i;
const COL0_CELL_PATTERN = /<td\b[^>]*\bdata-col="0"[^>]*>([\s\S]*?)<\/td>/gi;
const YEAR_PATTERN = /\b(20\d{2})\b/;
const NUMERIC_DATE_PATTERN = /\b(\d{2})\.(\d{2})\.(20\d{2})\b/;
const HTML_ENTITY_PATTERN = /&(?:nbsp|amp|quot|#39);/g;

const TEXT_DATE_PATTERN = new RegExp(
  `(?:\\b(${[...ROMANIAN_WEEKDAY_MAP.keys()].join('|')})\\s+)?\\b(\\d{1,2})\\s+(${[...ROMANIAN_MONTH_MAP.keys()].join('|')})(?:\\s+(20\\d{2}))?\\b`,
);

function normalizeAscii(raw: string): string {
  return raw.normalize('NFKD').replaceAll(/[\u0300-\u036F]/g, '');
}

export function stripHtmlText(raw: string): string {
  const withoutTags: string[] = [];
  let inTag = false;
  for (const ch of raw) {
    if (ch === '<') {
      inTag = true;
      withoutTags.push(' ');
    } else if (ch === '>') {
      inTag = false;
    } else if (!inTag) {
      withoutTags.push(ch);
    }
  }
  return withoutTags
    .join('')
    .replaceAll(
      HTML_ENTITY_PATTERN,
      (entity) => HTML_ENTITY_MAP.get(entity) ?? entity,
    )
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

function isValidCalendarDate(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return dt;
}

function parseCardDate(
  dateText: string,
  expectedYear: number,
  headerYearVerified: boolean,
): string | null {
  const numMatch = NUMERIC_DATE_PATTERN.exec(dateText);
  if (numMatch) {
    const day = Number(numMatch[1]);
    const month = Number(numMatch[2]);
    const year = Number(numMatch[3]);
    if (year !== expectedYear || !isValidCalendarDate(year, month, day)) {
      return null;
    }
    return formatIsoDate(year, month, day);
  }

  const normalized = normalizeAscii(dateText).toLowerCase();
  const textMatch = TEXT_DATE_PATTERN.exec(normalized);
  if (!textMatch) return null;

  const weekdayName = textMatch[1];
  const day = Number(textMatch[2]);
  const monthName = textMatch[3];
  const explicitYear = textMatch[4] ? Number(textMatch[4]) : null;

  if (!explicitYear && !headerYearVerified && !weekdayName) {
    return null;
  }
  const year = explicitYear ?? expectedYear;
  if (year !== expectedYear) return null;

  const month = ROMANIAN_MONTH_MAP.get(monthName);
  if (!month) return null;

  const dt = isValidCalendarDate(year, month, day);
  if (!dt) return null;

  if (weekdayName) {
    const expectedDow = ROMANIAN_WEEKDAY_MAP.get(weekdayName);
    if (expectedDow === undefined || dt.getUTCDay() !== expectedDow) {
      return null;
    }
  }

  return formatIsoDate(year, month, day);
}

function matchesNumericForm(upperText: string, code: string): boolean {
  const numericCode = code.replace(/^D/, '');
  return new RegExp(
    `(?:FORMULAR(?:UL)?(?:\\s+ELECTRONIC)?\\s+D?|DECLARATIA\\s+D?|\\bD)${numericCode}\\b`,
  ).test(upperText);
}

function matchObligationCodes(obligationText: string): FiscalObligationCode[] {
  const upper = normalizeAscii(obligationText).toUpperCase();
  const isOng101 =
    upper.includes('NONPROFIT') || upper.includes('ONG') || upper.includes('CULT');
  const matched: FiscalObligationCode[] = [];

  for (const def of FISCAL_OBLIGATION_CATALOG) {
    if (def.code === FiscalObligationCode.AccizeMonthly) {
      if (/\bACCIZ[EA]\b/.test(upper) && !/\bRESTITUIRE\b/.test(upper)) {
        matched.push(def.code);
      }
      continue;
    }

    if (def.code === FiscalObligationCode.D101OngAnnual && !isOng101) {
      continue;
    }
    if (def.code === FiscalObligationCode.D101Annual && isOng101) {
      continue;
    }

    const hitsAlias = def.aliases.some((alias) => {
      const cleaned = alias.toUpperCase().replaceAll(/[^A-Z0-9]/g, '');
      return matchesNumericForm(upper, cleaned);
    });
    if (hitsAlias) matched.push(def.code);
  }

  return matched;
}

function findClosestStatutoryMonth(
  expectedYear: number,
  parsedIso: string,
  obligationCode: FiscalObligationCode,
): { month: number; distance: number } | null {
  const def = FISCAL_OBLIGATION_CATALOG.find((item) => item.code === obligationCode);
  if (!def) return null;

  let best: { month: number; distance: number } | null = null;
  for (const month of def.rule.months) {
    const computed = computeDeadlineDate(expectedYear, month, def.rule);
    if (!computed) continue;
    const distance = Math.abs(daysBetweenIso(computed.dueDate, parsedIso));
    if (distance > ANAF_CALENDAR_MAX_SHIFT_DAYS) continue;
    if (!best || distance < best.distance) {
      best = { month, distance };
    }
  }
  return best;
}

function headerYearState(
  html: string,
  expectedYear: number,
): 'verified' | 'unverified' | 'mismatch' {
  const h1Match = H1_PATTERN.exec(html);
  if (!h1Match) return 'unverified';
  const yearMatch = YEAR_PATTERN.exec(stripHtmlText(h1Match[1]));
  if (!yearMatch) return 'unverified';
  return Number(yearMatch[1]) === expectedYear ? 'verified' : 'mismatch';
}

function recordCardOverrides(
  bySlot: Map<string, { override: AnafCalendarParsedOverride; distance: number }>,
  card: string,
  expectedYear: number,
  headerYearVerified: boolean,
  sourceUrl: string,
): void {
  const dateMatch = DATE_VALUE_PATTERN.exec(card);
  if (!dateMatch) return;
  const parsedIso = parseCardDate(
    stripHtmlText(dateMatch[1]),
    expectedYear,
    headerYearVerified,
  );
  if (!parsedIso) return;

  for (const cellMatch of card.matchAll(COL0_CELL_PATTERN)) {
    for (const obligationCode of matchObligationCodes(stripHtmlText(cellMatch[1]))) {
      const mapped = findClosestStatutoryMonth(
        expectedYear,
        parsedIso,
        obligationCode,
      );
      if (!mapped) continue;

      const slotKey = `${expectedYear}-${mapped.month}-${obligationCode}`;
      const existing = bySlot.get(slotKey);
      if (!existing || mapped.distance < existing.distance) {
        bySlot.set(slotKey, {
          override: {
            year: expectedYear,
            month: mapped.month,
            obligationCode,
            dueDate: parsedIso,
            sourceUrl,
          },
          distance: mapped.distance,
        });
      }
    }
  }
}

function describeFetchError(err: unknown): string {
  if (isAxiosError(err)) {
    return err.code ?? err.message;
  }
  return err instanceof Error ? err.message : String(err);
}

export function parseAnafCalendarHtml(
  html: string,
  expectedYear: number,
  sourceUrl: string,
): AnafCalendarParsedOverride[] {
  const headerState = headerYearState(html, expectedYear);
  if (headerState === 'mismatch') return [];

  const headerYearVerified = headerState === 'verified';
  const cards = html.split(CARD_SPLIT_PATTERN).slice(1);
  const bySlot = new Map<
    string,
    { override: AnafCalendarParsedOverride; distance: number }
  >();

  for (const card of cards) {
    recordCardOverrides(bySlot, card, expectedYear, headerYearVerified, sourceUrl);
  }

  return [...bySlot.values()].map((entry) => entry.override);
}

@Injectable()
export class AnafCalendarSyncService {
  private readonly logger = new Logger(AnafCalendarSyncService.name);

  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly httpService: HttpService,
    private readonly apiLogsService: ApiLogsService,
    private readonly fiscalCalendarOverrideRepository: FiscalCalendarOverrideRepository,
  ) {}

  async syncYear(year: number): Promise<{ verified: number; sourceUrl: string }> {
    const baseUrl = this.configService.get('ANAF_CALENDAR_BASE_URL', {
      infer: true,
    });
    const primaryUrl = `${baseUrl}/Calendar_obligatii_fiscale_${year}.htm`;
    let sourceUrl = primaryUrl;
    const html = await this.fetchCalendarHtml(primaryUrl);
    let parsed = html ? parseAnafCalendarHtml(html, year, sourceUrl) : [];

    if (!parsed.length) {
      const fallbackUrl = `${baseUrl}/Calendar_obligatii_fiscale_${year - 1}.htm`;
      const fallbackHtml = await this.fetchCalendarHtml(fallbackUrl);
      if (fallbackHtml) {
        const fallbackParsed = parseAnafCalendarHtml(
          fallbackHtml,
          year,
          fallbackUrl,
        );
        if (fallbackParsed.length) {
          sourceUrl = fallbackUrl;
          parsed = fallbackParsed;
        }
      }
    }

    if (!parsed.length) {
      return { verified: 0, sourceUrl };
    }

    const now = new Date();
    await this.fiscalCalendarOverrideRepository.upsertMany(
      parsed.map((item) => ({
        ...item,
        anafVerifiedAt: now,
      })),
    );

    return { verified: parsed.length, sourceUrl };
  }

  private async fetchCalendarHtml(url: string): Promise<string | null> {
    return trackApiCall(
      this.apiLogsService,
      {
        accountantId: null,
        anafConnectionId: null,
        companyId: null,
        service: ApiLogService.AnafCalendar,
        method: ApiLogMethod.Get,
        endpoint: new URL(url).pathname,
      },
      async (outcome) => {
        try {
          const response = await this.httpService.axiosRef.get<string>(url, {
            timeout: ANAF_HTTP_TIMEOUT_MS,
            maxContentLength: ANAF_CALENDAR_MAX_BYTES,
            responseType: 'text',
            transformResponse: [(data: unknown) => data],
            validateStatus: () => true,
          });
          outcome.statusCode = response.status;
          if (response.status !== 200) {
            outcome.error = `HTTP ${response.status}`;
            return null;
          }
          if (
            typeof response.data !== 'string' ||
            Buffer.byteLength(response.data, 'utf8') > ANAF_CALENDAR_MAX_BYTES
          ) {
            outcome.error = 'Răspuns ANAF invalid sau prea mare';
            return null;
          }
          return response.data;
        } catch (err) {
          outcome.statusCode = isAxiosError(err)
            ? (err.response?.status ?? null)
            : null;
          outcome.error = describeFetchError(err);
          this.logger.warn(`Fetching ANAF calendar failed (${url}): ${outcome.error}`);
          return null;
        }
      },
    );
  }
}
