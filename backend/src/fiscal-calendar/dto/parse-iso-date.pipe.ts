import {
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

@Injectable()
export class ParseIsoDatePipe implements PipeTransform<string, string> {
  transform(value: string): string {
    const match = ISO_DATE_PATTERN.exec(value);
    if (!match) {
      throw new BadRequestException(
        'Dată scadentă invalidă (format așteptat YYYY-MM-DD)',
      );
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() + 1 !== month ||
      date.getUTCDate() !== day
    ) {
      throw new BadRequestException('Dată calendaristică invalidă');
    }
    return value;
  }
}
