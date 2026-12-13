import { BadRequestException } from '@nestjs/common';
import { FiscalObligationCode } from './fiscal-calendar.enums.js';
import { ParseObligationCodePipe } from './parse-obligation-code.pipe.js';

describe('ParseObligationCodePipe', () => {
  const pipe = new ParseObligationCodePipe();

  it('accepts valid obligation codes', () => {
    expect(pipe.transform(FiscalObligationCode.D300Monthly)).toBe(
      FiscalObligationCode.D300Monthly,
    );
    expect(pipe.transform(FiscalObligationCode.D398Oss)).toBe(
      FiscalObligationCode.D398Oss,
    );
  });

  it('rejects unknown obligation codes with BadRequestException', () => {
    expect(() => pipe.transform('D999_FAKE')).toThrow(BadRequestException);
    expect(() => pipe.transform('')).toThrow(BadRequestException);
  });
});
