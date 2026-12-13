import { CRON_TIME_ZONE } from '../../common/constants.js';
import { FiscalDeadlineRuleKind } from '../dto/fiscal-calendar.enums.js';
import type { FiscalDeadlineRule } from '../dto/fiscal-calendar.types.js';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function formatRoDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}.${month}.${year}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function parseIsoDateParts(isoDate: string): {
  year: number;
  month: number;
  day: number;
} {
  const [y, m, d] = isoDate.split('-').map(Number);
  return { year: y, month: m, day: d };
}

export function addDaysIso(isoDate: string, days: number): string {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return formatIsoDate(
    dt.getUTCFullYear(),
    dt.getUTCMonth() + 1,
    dt.getUTCDate(),
  );
}

export function addMonthsIso(isoDate: string, months: number): string {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const totalMonths = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const targetDay = Math.min(day, daysInMonth(targetYear, targetMonth));
  return formatIsoDate(targetYear, targetMonth, targetDay);
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const from = parseIsoDateParts(fromIso);
  const to = parseIsoDateParts(toIso);
  const ms =
    Date.UTC(to.year, to.month - 1, to.day) -
    Date.UTC(from.year, from.month - 1, from.day);
  return Math.round(ms / 86_400_000);
}

export function todayInBucharest(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CRON_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function currentMonthInBucharest(now = new Date()): {
  year: number;
  month: number;
} {
  const iso = todayInBucharest(now);
  const { year, month } = parseIsoDateParts(iso);
  return { year, month };
}

export function orthodoxEasterSunday(year: number): string {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  const century = Math.floor(year / 100);
  const julianToGregorianOffset =
    10 + (century - 16) - Math.floor((century - 16) / 4);
  return addDaysIso(formatIsoDate(year, month, day), julianToGregorianOffset);
}

const holidayCache = new Map<number, Set<string>>();

export function romanianPublicHolidays(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;

  const easter = orthodoxEasterSunday(year);
  const holidays = new Set<string>([
    formatIsoDate(year, 1, 1), // Anul Nou
    formatIsoDate(year, 1, 2), // Anul Nou (ziua 2)
    formatIsoDate(year, 1, 6), // Boboteaza
    formatIsoDate(year, 1, 7), // Sfântul Ioan Botezătorul
    formatIsoDate(year, 1, 24), // Ziua Unirii Principatelor Române
    addDaysIso(easter, -2), // Vinerea Mare
    easter, // Paștele Ortodox
    addDaysIso(easter, 1), // A doua zi de Paște
    formatIsoDate(year, 5, 1), // Ziua Muncii
    formatIsoDate(year, 6, 1), // Ziua Copilului
    addDaysIso(easter, 49), // Rusalii
    addDaysIso(easter, 50), // A doua zi de Rusalii
    formatIsoDate(year, 8, 15), // Adormirea Maicii Domnului
    formatIsoDate(year, 11, 30), // Sfântul Andrei
    formatIsoDate(year, 12, 1), // Ziua Națională a României
    formatIsoDate(year, 12, 25), // Crăciunul
    formatIsoDate(year, 12, 26), // A doua zi de Crăciun
  ]);
  holidayCache.set(year, holidays);
  return holidays;
}

export function isWeekendIso(isoDate: string): boolean {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return dow === 0 || dow === 6;
}

export function isNonWorkingDay(isoDate: string): boolean {
  if (isWeekendIso(isoDate)) return true;
  const { year } = parseIsoDateParts(isoDate);
  return romanianPublicHolidays(year).has(isoDate);
}

export function shiftToNextWorkingDay(isoDate: string): string {
  let current = isoDate;
  while (isNonWorkingDay(current)) {
    current = addDaysIso(current, 1);
  }
  return current;
}

export function computeDeadlineDate(
  year: number,
  month: number,
  rule: FiscalDeadlineRule,
): { statutoryDate: string; dueDate: string } | null {
  if (!rule.months.includes(month)) return null;

  const lastDay = daysInMonth(year, month);
  const day =
    rule.kind === FiscalDeadlineRuleKind.LastDayOfMonth
      ? lastDay
      : Math.min(rule.dayOfMonth, lastDay);
  const statutoryDate = formatIsoDate(year, month, day);
  const dueDate = rule.shiftToNextWorkingDay
    ? shiftToNextWorkingDay(statutoryDate)
    : statutoryDate;
  return { statutoryDate, dueDate };
}
