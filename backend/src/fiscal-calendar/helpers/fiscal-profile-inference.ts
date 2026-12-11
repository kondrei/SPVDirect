import type { Company } from '../../companies/company.entity.js';
import {
  ENERGY_CAEN_CODES,
  MICRO_TURNOVER_EUR_CAP_RON,
  ONG_LEGAL_KEYWORDS,
  PFA_LEGAL_KEYWORDS,
  QUARTERLY_VAT_TURNOVER_RON,
} from '../dto/fiscal-calendar.constants.js';
import {
  IncomeTaxRegime,
  PayrollPeriod,
  VatFilingPeriod,
} from '../dto/fiscal-calendar.enums.js';
import type {
  AnafEnrichmentResult,
  InferredProfileDefaults,
} from '../dto/fiscal-calendar.types.js';

function normalizeAsciiUpper(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .normalize('NFKD')
    .replaceAll(/[\u0300-\u036F]/g, '')
    .toUpperCase();
}

export function isEnergyCaen(caenCode: string | null | undefined): boolean {
  if (!caenCode) return false;
  return ENERGY_CAEN_CODES.has(caenCode.trim().slice(0, 4));
}

export function hasCancelledVatCode(company: Company): boolean {
  if (company.vatPayer) return false;
  const periods = company.anafData?.inregistrare_scop_Tva?.perioade_TVA;
  if (!Array.isArray(periods) || periods.length === 0) return false;
  return periods.some((period) => Boolean(period.data_anul_imp_ScpTVA?.trim()));
}

export function inferFiscalProfile(
  company: Company,
  enrichment?: Partial<AnafEnrichmentResult>,
  hasRecentIntraEu = false,
): InferredProfileDefaults {
  const agricSpecialRegime = enrichment?.agricSpecialRegime ?? false;
  const cultRegime = enrichment?.cultRegime ?? false;
  const bilantEmployeesHint = enrichment?.bilantEmployeesHint ?? null;
  const bilantTurnoverHint = enrichment?.bilantTurnoverHint ?? null;

  const legalForm = normalizeAsciiUpper(
    [
      company.anafData?.date_generale?.forma_juridica,
      company.anafData?.date_generale?.forma_organizare,
    ]
      .filter(Boolean)
      .join(' '),
  );

  let incomeTaxRegime: IncomeTaxRegime;
  if (
    cultRegime ||
    ONG_LEGAL_KEYWORDS.some((keyword) => legalForm.includes(keyword))
  ) {
    incomeTaxRegime = IncomeTaxRegime.OngCult;
  } else if (PFA_LEGAL_KEYWORDS.some((keyword) => legalForm.includes(keyword))) {
    incomeTaxRegime = IncomeTaxRegime.IncomePfa;
  } else if (
    bilantTurnoverHint !== null &&
    bilantTurnoverHint > MICRO_TURNOVER_EUR_CAP_RON
  ) {
    incomeTaxRegime = IncomeTaxRegime.Profit;
  } else {
    incomeTaxRegime = IncomeTaxRegime.Micro;
  }

  let vatFilingPeriod: VatFilingPeriod;
  if (!company.vatPayer) {
    vatFilingPeriod = VatFilingPeriod.None;
  } else if (
    bilantTurnoverHint !== null &&
    bilantTurnoverHint > QUARTERLY_VAT_TURNOVER_RON
  ) {
    vatFilingPeriod = VatFilingPeriod.Monthly;
  } else {
    vatFilingPeriod = VatFilingPeriod.Quarterly;
  }

  let payrollPeriod: PayrollPeriod;
  if (bilantEmployeesHint !== null && bilantEmployeesHint > 0) {
    const eligibleForQuarterlyD112 =
      bilantEmployeesHint <= 3 &&
      (incomeTaxRegime === IncomeTaxRegime.Micro ||
        incomeTaxRegime === IncomeTaxRegime.OngCult ||
        incomeTaxRegime === IncomeTaxRegime.IncomePfa);
    payrollPeriod = eligibleForQuarterlyD112
      ? PayrollPeriod.Quarterly
      : PayrollPeriod.Monthly;
  } else {
    payrollPeriod = PayrollPeriod.None;
  }

  return {
    incomeTaxRegime,
    vatFilingPeriod,
    payrollPeriod,
    hasIntracommunityOps: hasRecentIntraEu,
    hasOss: false,
    hasExcise: false,
    agricSpecialRegime,
    cultRegime,
    bilantEmployeesHint,
    bilantTurnoverHint,
  };
}
