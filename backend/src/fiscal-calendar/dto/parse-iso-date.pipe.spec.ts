import { BadRequestException } from '@nestjs/common';
import { ParseIsoDatePipe } from './parse-iso-date.pipe.js';

describe('ParseIsoDatePipe', () => {
  const pipe = new ParseIsoDatePipe();

  it('accepts valid YYYY-MM-DD dates including leap day', () => {
    expect(pipe.transform('2026-03-25')).toBe('2026-03-25');
    expect(pipe.transform('2024-02-29')).toBe('2024-02-29');
  });

  it('rejects malformed strings and impossible calendar dates', () => {
    expect(() => pipe.transform('25.03.2026')).toThrow(BadRequestException);
    expect(() => pipe.transform('2026-02-30')).toThrow(BadRequestException);
    expect(() => pipe.transform('2025-02-29')).toThrow(BadRequestException);
    expect(() => pipe.transform('2026-13-01')).toThrow(BadRequestException);
  });
});
