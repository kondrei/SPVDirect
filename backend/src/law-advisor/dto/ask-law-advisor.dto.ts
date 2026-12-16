import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  MAX_MAX_SOURCES,
  MIN_MAX_SOURCES,
  QUESTION_MAX_LENGTH,
  QUESTION_MIN_LENGTH,
} from './law-advisor.constants.js';

export class AskLawAdvisorDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Întrebarea trebuie să fie un text valid.' })
  @MinLength(QUESTION_MIN_LENGTH, {
    message: `Întrebarea trebuie să aibă cel puțin ${QUESTION_MIN_LENGTH} caractere.`,
  })
  @MaxLength(QUESTION_MAX_LENGTH, {
    message: `Întrebarea poate avea cel mult ${QUESTION_MAX_LENGTH} caractere.`,
  })
  question!: string;

  @IsOptional()
  @IsInt({ message: 'Numărul maxim de surse trebuie să fie un număr întreg.' })
  @Min(MIN_MAX_SOURCES, {
    message: `Numărul maxim de surse trebuie să fie cel puțin ${MIN_MAX_SOURCES}.`,
  })
  @Max(MAX_MAX_SOURCES, {
    message: `Numărul maxim de surse poate fi cel mult ${MAX_MAX_SOURCES}.`,
  })
  maxSources?: number;

  @IsOptional()
  @IsBoolean({ message: 'Opțiunea useWebSearch trebuie să fie booleană.' })
  useWebSearch?: boolean;

  @IsOptional()
  @IsInt({
    message: 'Identificatorul conversației trebuie să fie un număr întreg.',
  })
  @Min(1, {
    message: 'Identificatorul conversației trebuie să fie cel puțin 1.',
  })
  sessionId?: number;
}
