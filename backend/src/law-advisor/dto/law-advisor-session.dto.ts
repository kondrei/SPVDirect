import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { LAW_ADVISOR_SESSION_TITLE_MAX_LENGTH } from './law-advisor.constants.js';

export class CreateLawAdvisorSessionDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Titlul conversației trebuie să fie un text valid.' })
  @MinLength(1, { message: 'Titlul conversației nu poate fi gol.' })
  @MaxLength(LAW_ADVISOR_SESSION_TITLE_MAX_LENGTH, {
    message: `Titlul conversației poate avea cel mult ${LAW_ADVISOR_SESSION_TITLE_MAX_LENGTH} de caractere.`,
  })
  title?: string;
}

export class RenameLawAdvisorSessionDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Titlul conversației trebuie să fie un text valid.' })
  @MinLength(1, { message: 'Titlul conversației nu poate fi gol.' })
  @MaxLength(LAW_ADVISOR_SESSION_TITLE_MAX_LENGTH, {
    message: `Titlul conversației poate avea cel mult ${LAW_ADVISOR_SESSION_TITLE_MAX_LENGTH} de caractere.`,
  })
  title!: string;
}
