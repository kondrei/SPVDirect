import { Injectable } from '@nestjs/common';
import type { Accountant } from '../../accountants/accountant.entity.js';
import type { Company } from '../../companies/company.entity.js';
import { CompanyRepository } from '../../companies/repositories/company.repository.js';
import { InvoiceRepository } from '../../invoices/repositories/invoice.repository.js';
import type { CompanyFiscalProfile } from '../company-fiscal-profile.entity.js';
import type { CompanyObligationCompletion } from '../company-obligation-completion.entity.js';
import { FISCAL_OBLIGATION_CATALOG } from '../dto/fiscal-calendar.constants.js';
import {
  FiscalMatchStatus,
  FiscalObligationCode,
  FiscalProfileSource,
  IncomeTaxRegime,
  PayrollPeriod,
  VatFilingPeriod,
} from '../dto/fiscal-calendar.enums.js';
import type {
  AccountantPortfolioMatch,
  ClientReminderObligation,
  ClientReminderPayload,
  FiscalCalendarCompanyMatch,
  FiscalCalendarDeadlineItem,
  InferredProfileDefaults,
  MatchedObligationDigestGroup,
  MaterializedDeadline,
} from '../dto/fiscal-calendar.types.js';
import type { FiscalCalendarOverride } from '../fiscal-calendar-override.entity.js';
import {
  hasCancelledVatCode,
  inferFiscalProfile,
  isEnergyCaen,
} from '../helpers/fiscal-profile-inference.js';
import {
  addDaysIso,
  computeDeadlineDate,
  daysInMonth,
  formatIsoDate,
  parseIsoDateParts,
} from '../helpers/romanian-holidays.js';
import { CompanyFiscalProfileRepository } from '../repositories/company-fiscal-profile.repository.js';
import { CompanyObligationCompletionRepository } from '../repositories/company-obligation-completion.repository.js';
import { FiscalCalendarOverrideRepository } from '../repositories/fiscal-calendar-override.repository.js';

function monthsBetween(fromIso: string, toIso: string): { year: number; month: number }[] {
  const from = parseIsoDateParts(fromIso);
  const to = parseIsoDateParts(toIso);
  const startIndex = from.year * 12 + (from.month - 1) - 1;
  const endIndex = to.year * 12 + (to.month - 1);

  const result: { year: number; month: number }[] = [];
  for (let index = startIndex; index <= endIndex; index += 1) {
    result.push({
      year: Math.floor(index / 12),
      month: (index % 12) + 1,
    });
  }
  return result;
}

function completionKey(
  companyId: number,
  obligationCode: FiscalObligationCode,
  dueDate: string,
): string {
  return `${companyId}|${obligationCode}|${dueDate}`;
}

function matchesStatusFilter(
  completed: boolean,
  statusFilter?: FiscalMatchStatus,
): boolean {
  if (statusFilter === FiscalMatchStatus.Pending) return !completed;
  if (statusFilter === FiscalMatchStatus.Completed) return completed;
  return true;
}

export function resolveEffectiveProfile(
  company: Company,
  stored: CompanyFiscalProfile | undefined,
  intraEuIds: Set<number>,
): {
  effective: InferredProfileDefaults;
  confirmed: boolean;
  notifyClientByEmail: boolean;
} {
  const hasIntraEu = intraEuIds.has(company.id);
  const inferred = inferFiscalProfile(company, stored ?? undefined, hasIntraEu);

  if (!stored) {
    return {
      effective: inferred,
      confirmed: false,
      notifyClientByEmail: false,
    };
  }

  const confirmed = stored.profileConfirmedAt !== null;
  return {
    effective: {
      incomeTaxRegime: stored.incomeTaxRegime,
      vatFilingPeriod: stored.vatFilingPeriod,
      payrollPeriod: stored.payrollPeriod,
      hasIntracommunityOps: confirmed
        ? stored.hasIntracommunityOps
        : stored.hasIntracommunityOps || hasIntraEu,
      hasOss: stored.hasOss,
      hasExcise: stored.hasExcise,
      agricSpecialRegime: stored.agricSpecialRegime,
      cultRegime: stored.cultRegime,
      bilantEmployeesHint: stored.bilantEmployeesHint,
      bilantTurnoverHint: stored.bilantTurnoverHint,
    },
    confirmed,
    notifyClientByEmail: stored.notifyClientByEmail,
  };
}

export function companyAppliesToObligation(
  company: Company,
  effective: InferredProfileDefaults,
  code: FiscalObligationCode,
): boolean {
  if (company.deletedAt !== null || company.inactive === true) {
    return false;
  }

  switch (code) {
    case FiscalObligationCode.D100Quarterly:
      return (
        effective.incomeTaxRegime === IncomeTaxRegime.Micro ||
        effective.incomeTaxRegime === IncomeTaxRegime.Profit
      );
    case FiscalObligationCode.D101Annual:
      return effective.incomeTaxRegime === IncomeTaxRegime.Profit;
    case FiscalObligationCode.D101OngAnnual:
      return effective.incomeTaxRegime === IncomeTaxRegime.OngCult;
    case FiscalObligationCode.D112Monthly:
      return effective.payrollPeriod === PayrollPeriod.Monthly;
    case FiscalObligationCode.D112Quarterly:
      return effective.payrollPeriod === PayrollPeriod.Quarterly;
    case FiscalObligationCode.D300Monthly:
    case FiscalObligationCode.D394Monthly:
    case FiscalObligationCode.D406SaftMonthly:
      return (
        Boolean(company.vatPayer) &&
        effective.vatFilingPeriod === VatFilingPeriod.Monthly
      );
    case FiscalObligationCode.D300Quarterly:
    case FiscalObligationCode.D394Quarterly:
    case FiscalObligationCode.D406SaftQuarterly:
    case FiscalObligationCode.F094Turnover:
      return (
        Boolean(company.vatPayer) &&
        effective.vatFilingPeriod === VatFilingPeriod.Quarterly
      );
    case FiscalObligationCode.D300Semiannual:
      return (
        Boolean(company.vatPayer) &&
        effective.vatFilingPeriod === VatFilingPeriod.Semiannual
      );
    case FiscalObligationCode.D300Annual:
      return (
        Boolean(company.vatPayer) &&
        effective.vatFilingPeriod === VatFilingPeriod.Annual
      );
    case FiscalObligationCode.D301Monthly:
      return !company.vatPayer && effective.hasIntracommunityOps;
    case FiscalObligationCode.D311CancelledVat:
      return hasCancelledVatCode(company);
    case FiscalObligationCode.D390Vies:
      return effective.hasIntracommunityOps;
    case FiscalObligationCode.D398Oss:
      return effective.hasOss;
    case FiscalObligationCode.F097TvaIncasare:
      return Boolean(company.vatPayer) && Boolean(company.vatOnCollection);
    case FiscalObligationCode.F087Agric:
      return effective.agricSpecialRegime;
    case FiscalObligationCode.F089Energy:
      return isEnergyCaen(company.caenCode);
    case FiscalObligationCode.AccizeMonthly:
      return effective.hasExcise;
  }
}

@Injectable()
export class FiscalEligibilityService {
  constructor(
    private readonly companyRepository: CompanyRepository,
    private readonly companyFiscalProfileRepository: CompanyFiscalProfileRepository,
    private readonly companyObligationCompletionRepository: CompanyObligationCompletionRepository,
    private readonly fiscalCalendarOverrideRepository: FiscalCalendarOverrideRepository,
    private readonly invoiceRepository: InvoiceRepository,
  ) {}

  async deadlinesForMonth(
    year: number,
    month: number,
  ): Promise<MaterializedDeadline[]> {
    const fromIso = formatIsoDate(year, month, 1);
    const toIso = formatIsoDate(year, month, daysInMonth(year, month));
    return this.deadlinesInDateRange(fromIso, toIso);
  }

  async deadlinesInDateRange(
    fromIso: string,
    toIso: string,
  ): Promise<MaterializedDeadline[]> {
    const months = monthsBetween(fromIso, toIso);
    const years = [...new Set(months.map((m) => m.year))];
    const overrides =
      await this.fiscalCalendarOverrideRepository.findForYears(years);
    const seen = new Set<string>();
    const results: MaterializedDeadline[] = [];

    for (const { year, month } of months) {
      const monthOverrides = overrides.filter(
        (o) => o.year === year && o.month === month,
      );
      for (const item of this.materializeForMonth(year, month, monthOverrides)) {
        if (item.dueDate < fromIso || item.dueDate > toIso) continue;
        const key = `${item.obligation.code}|${item.dueDate}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push(item);
        }
      }
    }

    results.sort(compareMaterializedDeadlines);
    return results;
  }

  async evaluateDeadlines(
    accountantId: number,
    deadlines: MaterializedDeadline[],
    autoNotifyUnconfirmedCompanies: boolean,
    options: { companyId?: number; status?: FiscalMatchStatus } = {},
  ): Promise<{
    totalCompanies: number;
    unconfirmedCompanies: number;
    deadlines: FiscalCalendarDeadlineItem[];
  }> {
    const allCompanies = await this.companyRepository.listByName(accountantId);
    const activeCompanies = allCompanies.filter((c) => c.inactive !== true);
    if (!activeCompanies.length) {
      return {
        totalCompanies: 0,
        unconfirmedCompanies: 0,
        deadlines: deadlines.map((d) => toDeadlineItem(d, [], 0, 0)),
      };
    }

    const activeIds = activeCompanies.map((c) => c.id);
    const profiles =
      await this.companyFiscalProfileRepository.findByCompanyIds(activeIds);
    const profileByCompany = new Map<number, CompanyFiscalProfile>(
      profiles.map((p) => [p.companyId, p]),
    );
    const unconfirmedCompanies = activeCompanies.filter(
      (c) => (profileByCompany.get(c.id)?.profileConfirmedAt ?? null) === null,
    ).length;

    const scopedCompanies = options.companyId
      ? activeCompanies.filter((c) => c.id === options.companyId)
      : activeCompanies;

    if (!scopedCompanies.length || !deadlines.length) {
      return {
        totalCompanies: activeCompanies.length,
        unconfirmedCompanies,
        deadlines: deadlines.map((d) => toDeadlineItem(d, [], 0, 0)),
      };
    }

    const scopedIds = scopedCompanies.map((c) => c.id);
    const minDue = deadlines[0].dueDate;
    const maxDue = deadlines.at(-1)?.dueDate ?? minDue;

    const [completions, intraEuCompanyIds] = await Promise.all([
      this.companyObligationCompletionRepository.findForCompaniesInRange(
        scopedIds,
        minDue,
        maxDue,
      ),
      this.invoiceRepository.companiesWithIntraEuInPeriod(
        accountantId,
        addDaysIso(minDue, -90),
        maxDue,
      ),
    ]);

    const intraEuSet = new Set<number>(intraEuCompanyIds);
    const completionByKey = new Map<string, CompanyObligationCompletion>(
      completions.map((comp) => [
        completionKey(comp.companyId, comp.obligationCode, comp.dueDate),
        comp,
      ]),
    );

    const resolvedByCompany = new Map(
      scopedCompanies.map((company) => [
        company.id,
        resolveEffectiveProfile(
          company,
          profileByCompany.get(company.id),
          intraEuSet,
        ),
      ]),
    );

    const items = deadlines.map((deadline) =>
      this.evaluateSingleDeadline(
        deadline,
        scopedCompanies,
        resolvedByCompany,
        completionByKey,
        autoNotifyUnconfirmedCompanies,
        options.status,
      ),
    );

    return {
      totalCompanies: activeCompanies.length,
      unconfirmedCompanies,
      deadlines: items,
    };
  }

  private evaluateSingleDeadline(
    deadline: MaterializedDeadline,
    scopedCompanies: Company[],
    resolvedByCompany: Map<
      number,
      ReturnType<typeof resolveEffectiveProfile>
    >,
    completionByKey: Map<string, CompanyObligationCompletion>,
    autoNotifyUnconfirmedCompanies: boolean,
    statusFilter?: FiscalMatchStatus,
  ): FiscalCalendarDeadlineItem {
    const matched: FiscalCalendarCompanyMatch[] = [];
    let pendingCount = 0;
    let completedCount = 0;

    for (const company of scopedCompanies) {
      const resolved = resolvedByCompany.get(company.id);
      if (
        !resolved ||
        !companyAppliesToObligation(
          company,
          resolved.effective,
          deadline.obligation.code,
        )
      ) {
        continue;
      }

      const comp = completionByKey.get(
        completionKey(company.id, deadline.obligation.code, deadline.dueDate),
      );
      const completed = Boolean(comp);
      if (completed) completedCount += 1;
      else pendingCount += 1;

      if (matchesStatusFilter(completed, statusFilter)) {
        matched.push({
          companyId: company.id,
          companyName: company.name,
          cui: company.cui,
          completed,
          completedAt: comp ? comp.completedAt.toISOString() : null,
          notifyClientByEmail: resolved.notifyClientByEmail,
          hasCompanyEmail: Boolean(company.email?.trim()),
          source: resolved.confirmed
            ? FiscalProfileSource.Confirmed
            : FiscalProfileSource.Estimated,
          wouldAutoNotify:
            resolved.confirmed || autoNotifyUnconfirmedCompanies,
        });
      }
    }

    return toDeadlineItem(deadline, matched, pendingCount, completedCount);
  }

  async matchDueDatePortfolio(
    accountant: Pick<Accountant, 'id' | 'email' | 'name'>,
    dueDate: string,
    leadDays: number,
    autoNotifyUnconfirmedCompanies: boolean,
    portalBaseUrl: string,
  ): Promise<AccountantPortfolioMatch | null> {
    const allCompanies = await this.companyRepository.listByName(accountant.id);
    const activeCompanies = allCompanies.filter((c) => c.inactive !== true);
    if (!activeCompanies.length) return null;

    const deadlines = await this.deadlinesInDateRange(dueDate, dueDate);
    if (!deadlines.length) return null;

    const companyIds = activeCompanies.map((c) => c.id);
    const [profiles, completions, intraEuIds] = await Promise.all([
      this.companyFiscalProfileRepository.findByCompanyIds(companyIds),
      this.companyObligationCompletionRepository.findForCompaniesInRange(
        companyIds,
        dueDate,
        dueDate,
      ),
      this.invoiceRepository.companiesWithIntraEuInPeriod(
        accountant.id,
        addDaysIso(dueDate, -90),
        dueDate,
      ),
    ]);

    const profileByCompany = new Map(profiles.map((p) => [p.companyId, p]));
    const intraEuSet = new Set(intraEuIds);
    const completedSet = new Set(
      completions.map((comp) =>
        completionKey(comp.companyId, comp.obligationCode, comp.dueDate),
      ),
    );

    const eligibleCompanies = activeCompanies.filter((company) => {
      const profile = profileByCompany.get(company.id);
      const confirmed = (profile?.profileConfirmedAt ?? null) !== null;
      return confirmed || autoNotifyUnconfirmedCompanies;
    });
    if (!eligibleCompanies.length) return null;

    const resolvedMap = new Map(
      eligibleCompanies.map((c) => [
        c.id,
        resolveEffectiveProfile(c, profileByCompany.get(c.id), intraEuSet),
      ]),
    );

    const collected = this.collectDueDateMatches(
      deadlines,
      eligibleCompanies,
      resolvedMap,
      completedSet,
      dueDate,
    );
    if (!collected.groups.length) return null;

    const clientReminders = this.buildClientReminders(
      accountant,
      eligibleCompanies,
      collected.clientObligations,
      dueDate,
      leadDays,
    );

    const base = portalBaseUrl.replace(/\/$/, '');
    return {
      dueDate,
      digest: {
        accountantId: accountant.id,
        accountantName: accountant.name?.trim() || accountant.email,
        dueDate,
        leadDays,
        portalUrl: `${base}/accountants/${accountant.id}/calendar`,
        groups: collected.groups,
        totalCompanies: collected.distinctCompanyIds.size,
        totalObligations: collected.totalObligations,
      },
      clientReminders,
    };
  }

  private collectDueDateMatches(
    deadlines: MaterializedDeadline[],
    eligibleCompanies: Company[],
    resolvedMap: Map<number, ReturnType<typeof resolveEffectiveProfile>>,
    completedSet: Set<string>,
    dueDate: string,
  ): {
    groups: MatchedObligationDigestGroup[];
    clientObligations: Map<number, ClientReminderObligation[]>;
    distinctCompanyIds: Set<number>;
    totalObligations: number;
  } {
    const groups: MatchedObligationDigestGroup[] = [];
    const distinctCompanyIds = new Set<number>();
    let totalObligations = 0;
    const clientObligations = new Map<number, ClientReminderObligation[]>();

    for (const deadline of deadlines) {
      const groupCompanies = this.collectDeadlineCompanies(
        deadline,
        eligibleCompanies,
        resolvedMap,
        completedSet,
        dueDate,
        clientObligations,
      );
      if (groupCompanies.length > 0) {
        for (const matched of groupCompanies) {
          distinctCompanyIds.add(matched.companyId);
        }
        totalObligations += groupCompanies.length;
        groups.push({
          obligationCode: deadline.obligation.code,
          formCode: deadline.obligation.formCode,
          title: deadline.obligation.title,
          companies: groupCompanies,
        });
      }
    }

    return { groups, clientObligations, distinctCompanyIds, totalObligations };
  }

  private collectDeadlineCompanies(
    deadline: MaterializedDeadline,
    eligibleCompanies: Company[],
    resolvedMap: Map<number, ReturnType<typeof resolveEffectiveProfile>>,
    completedSet: Set<string>,
    dueDate: string,
    clientObligations: Map<number, ClientReminderObligation[]>,
  ): { companyId: number; name: string; cui: string }[] {
    const code = deadline.obligation.code;
    const groupCompanies: { companyId: number; name: string; cui: string }[] =
      [];

    for (const company of eligibleCompanies) {
      if (completedSet.has(completionKey(company.id, code, dueDate))) {
        continue;
      }
      const resolved = resolvedMap.get(company.id);
      if (
        !resolved ||
        !companyAppliesToObligation(company, resolved.effective, code)
      ) {
        continue;
      }

      groupCompanies.push({
        companyId: company.id,
        name: company.name,
        cui: company.cui,
      });

      if (resolved.notifyClientByEmail && company.email?.trim()) {
        const list = clientObligations.get(company.id) ?? [];
        list.push({
          obligationCode: code,
          formCode: deadline.obligation.formCode,
          title: deadline.obligation.title,
          legalBasis: deadline.obligation.legalBasis,
        });
        clientObligations.set(company.id, list);
      }
    }

    return groupCompanies;
  }

  private buildClientReminders(
    accountant: Pick<Accountant, 'id' | 'email' | 'name'>,
    eligibleCompanies: Company[],
    clientObligations: Map<number, ClientReminderObligation[]>,
    dueDate: string,
    leadDays: number,
  ): ClientReminderPayload[] {
    const companyById = new Map(eligibleCompanies.map((c) => [c.id, c]));
    const reminders: ClientReminderPayload[] = [];
    for (const [companyId, obligations] of clientObligations) {
      const company = companyById.get(companyId);
      const companyEmail = company?.email?.trim();
      if (!company || !companyEmail) continue;
      reminders.push({
        accountantName: accountant.name?.trim() || accountant.email,
        accountantEmail: accountant.email,
        companyId: company.id,
        companyName: company.name,
        companyCui: company.cui,
        companyEmail,
        dueDate,
        leadDays,
        obligations,
      });
    }
    return reminders;
  }

  private materializeForMonth(
    year: number,
    month: number,
    overrides: FiscalCalendarOverride[],
  ): MaterializedDeadline[] {
    const overrideByCode = new Map(
      overrides.map((o) => [o.obligationCode, o]),
    );
    const items: MaterializedDeadline[] = [];

    for (const def of FISCAL_OBLIGATION_CATALOG) {
      const computed = computeDeadlineDate(year, month, def.rule);
      if (!computed) continue;
      const override = overrideByCode.get(def.code);
      items.push({
        obligation: def,
        year,
        month,
        dueDate: override ? override.dueDate : computed.dueDate,
        statutoryDate: computed.statutoryDate,
        overriddenByAnaf: Boolean(override && override.dueDate !== computed.dueDate),
        anafVerifiedAt: override ? override.anafVerifiedAt.toISOString() : null,
        sourceUrl: override ? override.sourceUrl : null,
      });
    }

    items.sort(compareMaterializedDeadlines);
    return items;
  }
}

function compareMaterializedDeadlines(
  a: MaterializedDeadline,
  b: MaterializedDeadline,
): number {
  const byDate = a.dueDate.localeCompare(b.dueDate);
  if (byDate !== 0) return byDate;
  return a.obligation.formCode.localeCompare(b.obligation.formCode);
}

function toDeadlineItem(
  deadline: MaterializedDeadline,
  companies: FiscalCalendarCompanyMatch[],
  pendingCount: number,
  completedCount: number,
): FiscalCalendarDeadlineItem {
  return {
    obligationCode: deadline.obligation.code,
    formCode: deadline.obligation.formCode,
    title: deadline.obligation.title,
    taxpayerCategory: deadline.obligation.taxpayerCategory,
    legalBasis: deadline.obligation.legalBasis,
    recurrence: deadline.obligation.recurrence,
    dueDate: deadline.dueDate,
    overriddenByAnaf: deadline.overriddenByAnaf,
    anafVerifiedAt: deadline.anafVerifiedAt,
    companies,
    pendingCount,
    completedCount,
  };
}
