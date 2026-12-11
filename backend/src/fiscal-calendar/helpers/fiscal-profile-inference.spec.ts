import type { Company } from '../../companies/company.entity.js';
import { anafTvaRecord } from '../../testing/anaf-tva-record.js';
import {
  IncomeTaxRegime,
  PayrollPeriod,
  VatFilingPeriod,
} from '../dto/fiscal-calendar.enums.js';
import {
  hasCancelledVatCode,
  inferFiscalProfile,
  isEnergyCaen,
} from './fiscal-profile-inference.js';

function makeCompany(overrides: Partial<Company> = {}): Company {
  return {
    id: 1,
    accountantId: 1,
    cui: '12345678',
    name: 'EXEMPLU SRL',
    vatPayer: true,
    vatOnCollection: false,
    inactive: false,
    caenCode: '6201',
    anafData: anafTvaRecord(),
    ...overrides,
  } as Company;
}

describe('fiscal-profile-inference', () => {
  it('infers quarterly VAT and micro regime for standard small SRL without bilant', () => {
    const inferred = inferFiscalProfile(makeCompany());
    expect(inferred).toEqual({
      incomeTaxRegime: IncomeTaxRegime.Micro,
      vatFilingPeriod: VatFilingPeriod.Quarterly,
      payrollPeriod: PayrollPeriod.None,
      hasIntracommunityOps: false,
      hasOss: false,
      hasExcise: false,
      agricSpecialRegime: false,
      cultRegime: false,
      bilantEmployeesHint: null,
      bilantTurnoverHint: null,
    });
  });

  it('infers profit tax, monthly VAT, monthly payroll when bilant exceeds thresholds', () => {
    const inferred = inferFiscalProfile(
      makeCompany(),
      {
        bilantEmployeesHint: 14,
        bilantTurnoverHint: 2_500_000,
        agricSpecialRegime: true,
      },
      true,
    );
    expect(inferred.incomeTaxRegime).toBe(IncomeTaxRegime.Profit);
    expect(inferred.vatFilingPeriod).toBe(VatFilingPeriod.Monthly);
    expect(inferred.payrollPeriod).toBe(PayrollPeriod.Monthly);
    expect(inferred.hasIntracommunityOps).toBe(true);
    expect(inferred.agricSpecialRegime).toBe(true);
  });

  it('infers quarterly D112 when micro/ONG has 1..3 employees', () => {
    const inferred = inferFiscalProfile(makeCompany(), {
      bilantEmployeesHint: 2,
      bilantTurnoverHint: 180_000,
    });
    expect(inferred.incomeTaxRegime).toBe(IncomeTaxRegime.Micro);
    expect(inferred.payrollPeriod).toBe(PayrollPeriod.Quarterly);
    expect(inferred.vatFilingPeriod).toBe(VatFilingPeriod.Quarterly);
  });

  it('infers ONG/cult regime from cultRegime flag or legal form keywords', () => {
    const byCult = inferFiscalProfile(makeCompany(), { cultRegime: true });
    expect(byCult.incomeTaxRegime).toBe(IncomeTaxRegime.OngCult);

    const byName = inferFiscalProfile(
      makeCompany({
        vatPayer: false,
        anafData: anafTvaRecord(111, { forma_juridica: 'ASOCIAȚIE NONPROFIT' }),
      }),
    );
    expect(byName.incomeTaxRegime).toBe(IncomeTaxRegime.OngCult);
    expect(byName.vatFilingPeriod).toBe(VatFilingPeriod.None);
  });

  it('infers PFA/II regime from legal form', () => {
    const pfa = inferFiscalProfile(
      makeCompany({
        vatPayer: false,
        anafData: anafTvaRecord(111, {
          forma_juridica: 'PERSOANĂ FIZICĂ AUTORIZATĂ',
        }),
      }),
    );
    expect(pfa.incomeTaxRegime).toBe(IncomeTaxRegime.IncomePfa);
  });

  it('detects cancelled VAT registration (D311) and energy CAEN (089)', () => {
    const record = anafTvaRecord();
    record.inregistrare_scop_Tva.perioade_TVA = [
      {
        data_inceput_ScpTVA: '2020-01-01',
        data_sfarsit_ScpTVA: '2025-06-01',
        data_anul_imp_ScpTVA: '2025-06-01',
        mesaj_ScpTVA: 'Anulat din oficiu',
      },
    ];
    expect(
      hasCancelledVatCode(makeCompany({ vatPayer: false, anafData: record })),
    ).toBe(true);
    expect(
      hasCancelledVatCode(makeCompany({ vatPayer: true, anafData: record })),
    ).toBe(false);
    expect(isEnergyCaen('3514')).toBe(true);
    expect(isEnergyCaen('6201')).toBe(false);
  });
});
