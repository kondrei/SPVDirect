import type { Company } from '../../companies/company.entity.js';
import type { CompanyRepository } from '../../companies/repositories/company.repository.js';
import type { InvoiceRepository } from '../../invoices/repositories/invoice.repository.js';
import { anafTvaRecord } from '../../testing/anaf-tva-record.js';
import type { CompanyFiscalProfile } from '../company-fiscal-profile.entity.js';
import {
  FiscalObligationCode,
  FiscalProfileSource,
  IncomeTaxRegime,
  PayrollPeriod,
  VatFilingPeriod,
} from '../dto/fiscal-calendar.enums.js';
import type { CompanyFiscalProfileRepository } from '../repositories/company-fiscal-profile.repository.js';
import type { CompanyObligationCompletionRepository } from '../repositories/company-obligation-completion.repository.js';
import type { FiscalCalendarOverrideRepository } from '../repositories/fiscal-calendar-override.repository.js';
import { FiscalEligibilityService } from './fiscal-eligibility.service.js';

function makeCompany(overrides: Partial<Company> = {}): Company {
  return {
    id: 10,
    accountantId: 1,
    cui: '1001001',
    name: 'ALFA SRL',
    email: 'client@alfa.ro',
    vatPayer: true,
    vatOnCollection: false,
    inactive: false,
    caenCode: '6201',
    anafData: anafTvaRecord(),
    deletedAt: null,
    ...overrides,
  } as Company;
}

function makeService({
  companies = [makeCompany()],
  profiles = [] as Partial<CompanyFiscalProfile>[],
  completions = [] as {
    companyId: number;
    obligationCode: FiscalObligationCode;
    dueDate: string;
    completedAt: Date;
  }[],
  intraEuIds = [] as number[],
  overrides = [] as {
    year: number;
    month: number;
    obligationCode: FiscalObligationCode;
    dueDate: string;
    sourceUrl: string;
    anafVerifiedAt: Date;
  }[],
} = {}) {
  const companyRepo = {
    listByName: vi.fn().mockResolvedValue(companies),
  } as unknown as CompanyRepository;
  const profileRepo = {
    findByCompanyIds: vi.fn().mockResolvedValue(profiles),
  } as unknown as CompanyFiscalProfileRepository;
  const completionRepo = {
    findForCompaniesInRange: vi.fn().mockResolvedValue(completions),
  } as unknown as CompanyObligationCompletionRepository;
  const overrideRepo = {
    findForYearMonth: vi.fn().mockResolvedValue([]),
    findForYears: vi.fn().mockResolvedValue(overrides),
  } as unknown as FiscalCalendarOverrideRepository;
  const invoiceRepo = {
    companiesWithIntraEuInPeriod: vi.fn().mockResolvedValue(intraEuIds),
  } as unknown as InvoiceRepository;

  return new FiscalEligibilityService(
    companyRepo,
    profileRepo,
    completionRepo,
    overrideRepo,
    invoiceRepo,
  );
}

describe('FiscalEligibilityService', () => {
  it('excludes unconfirmed companies from scheduled notifications unless autoNotifyUnconfirmedCompanies is enabled', async () => {
    const company = makeCompany({ id: 10, email: 'client@alfa.ro' });
    const unconfirmedProfile: Partial<CompanyFiscalProfile> = {
      companyId: 10,
      incomeTaxRegime: IncomeTaxRegime.Micro,
      vatFilingPeriod: VatFilingPeriod.Monthly,
      payrollPeriod: PayrollPeriod.Monthly,
      hasIntracommunityOps: false,
      hasOss: false,
      hasExcise: false,
      agricSpecialRegime: false,
      cultRegime: false,
      notifyClientByEmail: true,
      profileConfirmedAt: null,
    };
    const svc = makeService({
      companies: [company],
      profiles: [unconfirmedProfile],
    });

    const skipped = await svc.matchDueDatePortfolio(
      { id: 1, email: 'c@spv.ro', name: 'Contabil' },
      '2026-03-25',
      3,
      false,
      'https://spvdirect.ro',
    );
    expect(skipped).toBeNull();

    const notified = await svc.matchDueDatePortfolio(
      { id: 1, email: 'c@spv.ro', name: 'Contabil' },
      '2026-03-25',
      3,
      true,
      'https://spvdirect.ro',
    );
    expect(notified).not.toBeNull();
    expect(notified?.digest.groups.map((g) => g.obligationCode)).toEqual(
      expect.arrayContaining([
        FiscalObligationCode.D112Monthly,
        FiscalObligationCode.D300Monthly,
      ]),
    );
    expect(notified?.clientReminders).toHaveLength(1);
    expect(notified?.clientReminders[0].companyEmail).toBe('client@alfa.ro');
  });

  it('excludes inactive companies, skips completed obligations, and respects confirmed intra-EU flags', async () => {
    const activeConfirmed = makeCompany({ id: 1, email: null });
    const inactiveCompany = makeCompany({ id: 2, inactive: true });

    const confirmedProfile: Partial<CompanyFiscalProfile> = {
      companyId: 1,
      incomeTaxRegime: IncomeTaxRegime.Micro,
      vatFilingPeriod: VatFilingPeriod.Monthly,
      payrollPeriod: PayrollPeriod.Monthly,
      hasIntracommunityOps: false,
      hasOss: false,
      hasExcise: false,
      agricSpecialRegime: false,
      cultRegime: false,
      notifyClientByEmail: false,
      profileConfirmedAt: new Date('2026-02-01T10:00:00Z'),
    };

    const svc = makeService({
      companies: [activeConfirmed, inactiveCompany],
      profiles: [confirmedProfile],
      intraEuIds: [1], // confirmed profile says hasIntracommunityOps=false -> must not override
      completions: [
        {
          companyId: 1,
          obligationCode: FiscalObligationCode.D300Monthly,
          dueDate: '2026-03-25',
          completedAt: new Date(),
        },
      ],
    });

    const match = await svc.matchDueDatePortfolio(
      { id: 1, email: 'c@spv.ro', name: 'Contabil' },
      '2026-03-25',
      1,
      false,
      'https://spvdirect.ro',
    );

    expect(match?.digest.groups.map((g) => g.obligationCode)).toEqual([
      FiscalObligationCode.D112Monthly,
    ]);
    expect(match?.clientReminders).toEqual([]);
  });

  it('groups 50 companies into a single accountant digest payload while showing estimated vs confirmed status in UI view', async () => {
    const companies = Array.from({ length: 50 }, (_, idx) =>
      makeCompany({ id: idx + 1, name: `Firma ${idx + 1}`, cui: String(1000 + idx) }),
    );
    const svc = makeService({ companies });

    const deadlines = await svc.deadlinesForMonth(2026, 4);
    const evaluated = await svc.evaluateDeadlines(1, deadlines, true);

    expect(evaluated.totalCompanies).toBe(50);
    expect(evaluated.unconfirmedCompanies).toBe(50);
    const d100 = evaluated.deadlines.find(
      (d) => d.obligationCode === FiscalObligationCode.D100Quarterly,
    );
    expect(d100?.companies).toHaveLength(50);
    expect(d100?.companies[0].source).toBe(FiscalProfileSource.Estimated);
    expect(d100?.companies[0].wouldAutoNotify).toBe(true);
  });

  it('includes previous month shifted deadline (2026-03-02) in March calendar and keeps portfolio unconfirmedCompanies', async () => {
    const confirmed = makeCompany({ id: 1, name: 'Confirmata SRL', vatPayer: true });
    const unconfirmed = makeCompany({ id: 2, name: 'Neconfirmata SRL', vatPayer: false });
    const svc = makeService({
      companies: [confirmed, unconfirmed],
      profiles: [
        {
          companyId: 1,
          incomeTaxRegime: IncomeTaxRegime.Micro,
          vatFilingPeriod: VatFilingPeriod.Monthly,
          payrollPeriod: PayrollPeriod.None,
          hasIntracommunityOps: false,
          hasOss: false,
          hasExcise: false,
          agricSpecialRegime: false,
          cultRegime: false,
          notifyClientByEmail: false,
          profileConfirmedAt: new Date('2026-02-01T00:00:00Z'),
        },
        {
          companyId: 2,
          incomeTaxRegime: IncomeTaxRegime.Micro,
          vatFilingPeriod: VatFilingPeriod.Monthly,
          payrollPeriod: PayrollPeriod.None,
          hasIntracommunityOps: false,
          hasOss: false,
          hasExcise: false,
          agricSpecialRegime: false,
          cultRegime: false,
          notifyClientByEmail: false,
          profileConfirmedAt: null,
        },
      ],
    });

    const marchDeadlines = await svc.deadlinesForMonth(2026, 3);
    expect(
      marchDeadlines.some(
        (d) =>
          d.obligation.code === FiscalObligationCode.D406SaftMonthly &&
          d.dueDate === '2026-03-02',
      ),
    ).toBe(true);

    const filtered = await svc.evaluateDeadlines(1, marchDeadlines, false, {
      companyId: 1,
    });
    expect(filtered.totalCompanies).toBe(2);
    expect(filtered.unconfirmedCompanies).toBe(1);

    const emptyDeadlines = await svc.evaluateDeadlines(1, [], false);
    expect(emptyDeadlines.totalCompanies).toBe(2);
    expect(emptyDeadlines.unconfirmedCompanies).toBe(1);

    const nonVatMatch = await svc.matchDueDatePortfolio(
      { id: 1, email: 'c@spv.ro', name: null },
      '2026-03-02',
      1,
      true,
      'https://spvdirect.ro',
    );
    expect(nonVatMatch?.digest.accountantName).toBe('c@spv.ro');
    expect(nonVatMatch?.digest.groups[0].companies.map((c) => c.companyId)).toEqual([1]);
  });

  it('applies D301Monthly strictly to non-VAT-payer intra-EU companies while applying D390Vies to both', async () => {
    const svc = makeService({
      companies: [
        makeCompany({ id: 1, vatPayer: true, name: 'Platitor SRL' }),
        makeCompany({ id: 2, vatPayer: false, name: 'Neplatitor SRL' }),
      ],
      profiles: [
        {
          companyId: 1,
          incomeTaxRegime: IncomeTaxRegime.Micro,
          vatFilingPeriod: VatFilingPeriod.Monthly,
          payrollPeriod: PayrollPeriod.None,
          hasIntracommunityOps: true,
          hasOss: false,
          hasExcise: false,
          agricSpecialRegime: false,
          cultRegime: false,
          notifyClientByEmail: false,
          profileConfirmedAt: new Date('2026-02-01T00:00:00Z'),
        },
        {
          companyId: 2,
          incomeTaxRegime: IncomeTaxRegime.Micro,
          vatFilingPeriod: VatFilingPeriod.Monthly,
          payrollPeriod: PayrollPeriod.None,
          hasIntracommunityOps: true,
          hasOss: false,
          hasExcise: false,
          agricSpecialRegime: false,
          cultRegime: false,
          notifyClientByEmail: false,
          profileConfirmedAt: new Date('2026-02-01T00:00:00Z'),
        },
      ],
    });

    const deadlines = await svc.deadlinesForMonth(2026, 3);
    const evaluated = await svc.evaluateDeadlines(1, deadlines, false);
    const d301 = evaluated.deadlines.find(
      (d) => d.obligationCode === FiscalObligationCode.D301Monthly,
    );
    const d390 = evaluated.deadlines.find(
      (d) => d.obligationCode === FiscalObligationCode.D390Vies,
    );

    expect(d301?.companies.map((c) => c.companyId)).toEqual([2]);
    expect(d390?.companies.map((c) => c.companyId)).toEqual([1, 2]);
  });

  it('uses ANAF calendar override dueDate and marks overriddenByAnaf when different from statutory date', async () => {
    const svc = makeService({
      overrides: [
        {
          year: 2026,
          month: 3,
          obligationCode: FiscalObligationCode.D300Monthly,
          dueDate: '2026-03-27',
          sourceUrl: 'https://static.anaf.ro/...',
          anafVerifiedAt: new Date('2026-03-01T00:00:00Z'),
        },
      ],
    });

    const deadlines = await svc.deadlinesForMonth(2026, 3);
    const d300 = deadlines.find(
      (d) => d.obligation.code === FiscalObligationCode.D300Monthly,
    );

    expect(d300?.dueDate).toBe('2026-03-27');
    expect(d300?.statutoryDate).toBe('2026-03-25');
    expect(d300?.overriddenByAnaf).toBe(true);
  });
});
