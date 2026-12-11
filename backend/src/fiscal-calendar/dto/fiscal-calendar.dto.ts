import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ALLOWED_LEAD_DAYS,
  FISCAL_CALENDAR_MAX_LIMIT,
  FISCAL_CALENDAR_MAX_PAGE,
  FISCAL_CALENDAR_MAX_SEARCH_LENGTH,
  MAX_BULK_PROFILES,
  MAX_UPCOMING_DAYS,
} from './fiscal-calendar.constants.js';
import {
  FiscalMatchStatus,
  IncomeTaxRegime,
  PayrollPeriod,
  VatFilingPeriod,
} from './fiscal-calendar.enums.js';

const ALLOWED_LEAD_DAY_VALUES = [...ALLOWED_LEAD_DAYS];

export class FiscalCalendarQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Pagina trebuie să fie un număr întreg' })
  @Min(1, { message: 'Pagina trebuie să fie cel puțin 1' })
  @Max(FISCAL_CALENDAR_MAX_PAGE, {
    message: `Pagina trebuie să fie cel mult ${FISCAL_CALENDAR_MAX_PAGE}`,
  })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limita trebuie să fie un număr întreg' })
  @Min(1, { message: 'Limita trebuie să fie cel puțin 1' })
  @Max(FISCAL_CALENDAR_MAX_LIMIT, {
    message: `Limita poate fi cel mult ${FISCAL_CALENDAR_MAX_LIMIT}`,
  })
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'ID firmă invalid' })
  @Min(1, { message: 'ID firmă invalid' })
  @Max(2_147_483_647, { message: 'ID firmă invalid' })
  companyId?: number;

  @IsOptional()
  @IsEnum(FiscalMatchStatus, { message: 'Status obligație invalid' })
  status?: FiscalMatchStatus;

  @IsOptional()
  @IsString({ message: 'Termenul de căutare trebuie să fie text' })
  @MaxLength(FISCAL_CALENDAR_MAX_SEARCH_LENGTH, {
    message: `Termenul de căutare poate avea cel mult ${FISCAL_CALENDAR_MAX_SEARCH_LENGTH} de caractere`,
  })
  search?: string;
}

export class UpcomingCalendarQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Numărul de zile trebuie să fie întreg' })
  @Min(1, { message: 'Numărul de zile trebuie să fie cel puțin 1' })
  @Max(MAX_UPCOMING_DAYS, {
    message: `Numărul de zile poate fi cel mult ${MAX_UPCOMING_DAYS}`,
  })
  days?: number;
}

export class UpdateCompanyFiscalProfileDto {
  @IsOptional()
  @IsEnum(IncomeTaxRegime, { message: 'Regim impozit invalid' })
  incomeTaxRegime?: IncomeTaxRegime;

  @IsOptional()
  @IsEnum(VatFilingPeriod, { message: 'Perioadă TVA invalidă' })
  vatFilingPeriod?: VatFilingPeriod;

  @IsOptional()
  @IsEnum(PayrollPeriod, { message: 'Perioadă salarizare D112 invalidă' })
  payrollPeriod?: PayrollPeriod;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru operațiuni intracomunitare' })
  hasIntracommunityOps?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru regim OSS' })
  hasOss?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru accize' })
  hasExcise?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru regim agricultori' })
  agricSpecialRegime?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru regim culte/ONG' })
  cultRegime?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru notificarea clientului' })
  notifyClientByEmail?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru confirmare' })
  confirm?: boolean;
}

export class BulkUpdateFiscalProfilesDto {
  @IsArray({ message: 'Lista de firme trebuie să fie un array' })
  @ArrayMinSize(1, { message: 'Selectați cel puțin o firmă' })
  @ArrayMaxSize(MAX_BULK_PROFILES, {
    message: `Puteți actualiza cel mult ${MAX_BULK_PROFILES} de firme odată`,
  })
  @IsInt({ each: true, message: 'ID firmă invalid' })
  @Min(1, { each: true, message: 'ID firmă invalid' })
  @Max(2_147_483_647, { each: true, message: 'ID firmă invalid' })
  companyIds: number[];

  @IsOptional()
  @IsEnum(IncomeTaxRegime, { message: 'Regim impozit invalid' })
  incomeTaxRegime?: IncomeTaxRegime;

  @IsOptional()
  @IsEnum(VatFilingPeriod, { message: 'Perioadă TVA invalidă' })
  vatFilingPeriod?: VatFilingPeriod;

  @IsOptional()
  @IsEnum(PayrollPeriod, { message: 'Perioadă salarizare D112 invalidă' })
  payrollPeriod?: PayrollPeriod;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru operațiuni intracomunitare' })
  hasIntracommunityOps?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru regim OSS' })
  hasOss?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru accize' })
  hasExcise?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru notificarea clientului' })
  notifyClientByEmail?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru confirmare' })
  confirm?: boolean;
}

export class UpdateNotificationSettingsDto {
  @IsOptional()
  @IsBoolean({ message: 'Valoare invalidă pentru notificările AWS SNS' })
  snsEmailEnabled?: boolean;

  @IsOptional()
  @IsBoolean({
    message: 'Valoare invalidă pentru notificarea automată a firmelor',
  })
  autoNotifyUnconfirmedCompanies?: boolean;

  @IsOptional()
  @IsArray({ message: 'Zilele de avertizare trebuie să fie o listă' })
  @ArrayMinSize(1, { message: 'Selectați cel puțin o zi de avertizare' })
  @ArrayMaxSize(ALLOWED_LEAD_DAY_VALUES.length, {
    message: `Puteți selecta cel mult ${ALLOWED_LEAD_DAY_VALUES.length} zile de avertizare`,
  })
  @IsInt({ each: true, message: 'Zilele de avertizare trebuie să fie numere întregi' })
  @IsIn(ALLOWED_LEAD_DAY_VALUES, {
    each: true,
    message: 'Zile de avertizare invalide',
  })
  leadDays?: number[];
}
