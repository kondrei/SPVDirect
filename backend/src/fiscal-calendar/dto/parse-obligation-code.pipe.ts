import {
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import { FiscalObligationCode } from './fiscal-calendar.enums.js';

const VALID_CODES = new Set<string>(Object.values(FiscalObligationCode));

@Injectable()
export class ParseObligationCodePipe
  implements PipeTransform<string, FiscalObligationCode>
{
  transform(value: string): FiscalObligationCode {
    if (!VALID_CODES.has(value)) {
      throw new BadRequestException('Cod obligație fiscală invalid');
    }
    return value as FiscalObligationCode;
  }
}
