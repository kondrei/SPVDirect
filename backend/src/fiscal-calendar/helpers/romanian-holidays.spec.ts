import { FiscalDeadlineRuleKind } from '../dto/fiscal-calendar.enums.js';
import {
  addDaysIso,
  addMonthsIso,
  computeDeadlineDate,
  daysBetweenIso,
  formatRoDate,
  isNonWorkingDay,
  orthodoxEasterSunday,
  romanianPublicHolidays,
  todayInBucharest,
} from './romanian-holidays.js';

describe('romanian-holidays', () => {
  it('computes Orthodox Easter Sunday accurately for 2025, 2026, and 2027', () => {
    expect(orthodoxEasterSunday(2025)).toBe('2025-04-20');
    expect(orthodoxEasterSunday(2026)).toBe('2026-04-12');
    expect(orthodoxEasterSunday(2027)).toBe('2027-05-02');
  });

  it('includes Jan 6, Jan 7, Good Friday, Easter Monday, and Pentecost in public holidays', () => {
    const holidays2026 = romanianPublicHolidays(2026);
    expect(holidays2026.has('2026-01-06')).toBe(true);
    expect(holidays2026.has('2026-01-07')).toBe(true);
    expect(holidays2026.has('2026-04-10')).toBe(true); // Good Friday
    expect(holidays2026.has('2026-04-13')).toBe(true); // Easter Monday
    expect(holidays2026.has('2026-06-01')).toBe(true); // Pentecost Monday & Children Day
    expect(holidays2026.has('2026-12-01')).toBe(true);
  });

  it('shifts deadlines falling on weekends or public holidays to next working day when enabled', () => {
    // January 25, 2026 is Sunday -> Monday January 26, 2026
    const jan25 = computeDeadlineDate(2026, 1, {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: [1],
      shiftToNextWorkingDay: true,
    });
    expect(jan25).toEqual({
      statutoryDate: '2026-01-25',
      dueDate: '2026-01-26',
    });

    // January 24, 2026 is Unirea + Saturday; let's verify Saturday Oct 25, 2025 -> Monday Oct 27
    const oct25_2025 = computeDeadlineDate(2025, 10, {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: [10],
      shiftToNextWorkingDay: true,
    });
    expect(oct25_2025).toEqual({
      statutoryDate: '2025-10-25',
      dueDate: '2025-10-27',
    });
  });

  it('does NOT shift D398 OSS last day of month even on weekends or holidays', () => {
    // January 31, 2026 is Saturday — OSS D398 must remain 2026-01-31!
    const oss = computeDeadlineDate(2026, 1, {
      kind: FiscalDeadlineRuleKind.LastDayOfMonth,
      months: [1, 4, 7, 10],
      shiftToNextWorkingDay: false,
    });
    expect(oss).toEqual({
      statutoryDate: '2026-01-31',
      dueDate: '2026-01-31',
    });
    expect(isNonWorkingDay('2026-01-31')).toBe(true);
  });

  it('resolves Bucharest date across UTC midnight boundaries and formats DD.MM.YYYY', () => {
    // 2026-03-24T22:30:00Z is 2026-03-25 00:30 EET in Bucharest
    expect(todayInBucharest(new Date('2026-03-24T22:30:00Z'))).toBe('2026-03-25');
    expect(addDaysIso('2026-02-28', 1)).toBe('2026-03-01');
    expect(addMonthsIso('2026-03-25', 12)).toBe('2027-03-25');
    expect(addMonthsIso('2024-02-29', 12)).toBe('2025-02-28');
    expect(daysBetweenIso('2026-03-18', '2026-03-25')).toBe(7);
    expect(formatRoDate('2026-03-25')).toBe('25.03.2026');
  });
});
