import type { SnsSubscriptionStatus } from '../../common/dto/common.enums.js';
import type {
  FiscalDeadlineRuleKind,
  FiscalDeliveryStatus,
  FiscalNotificationChannel,
  FiscalObligationCode,
  FiscalObligationRecurrence,
  FiscalProfileSource,
  IncomeTaxRegime,
  PayrollPeriod,
  VatFilingPeriod,
} from './fiscal-calendar.enums.js';

export type FiscalDeadlineRule =
  | {
      kind: FiscalDeadlineRuleKind.DayOfMonth;
      dayOfMonth: number;
      months: readonly number[];
      shiftToNextWorkingDay: boolean;
    }
  | {
      kind: FiscalDeadlineRuleKind.LastDayOfMonth;
      months: readonly number[];
      shiftToNextWorkingDay: boolean;
    };

export interface FiscalObligationDefinition {
  code: FiscalObligationCode;
  formCode: string;
  title: string;
  taxpayerCategory: string;
  legalBasis: string;
  recurrence: FiscalObligationRecurrence;
  rule: FiscalDeadlineRule;
  aliases: readonly string[];
}

export interface MaterializedDeadline {
  obligation: FiscalObligationDefinition;
  year: number;
  month: number;
  dueDate: string;
  statutoryDate: string;
  overriddenByAnaf: boolean;
  anafVerifiedAt: string | null;
  sourceUrl: string | null;
}

export interface AnafEnrichmentResult {
  agricSpecialRegime: boolean;
  cultRegime: boolean;
  bilantEmployeesHint: number | null;
  bilantTurnoverHint: number | null;
  enrichedAt: Date;
}

export interface CompanyFiscalProfileView {
  companyId: number;
  companyName: string;
  companyCui: string;
  companyEmail: string | null;
  inactive: boolean;
  vatPayer: boolean;
  vatOnCollection: boolean;
  caenCode: string | null;
  incomeTaxRegime: IncomeTaxRegime;
  vatFilingPeriod: VatFilingPeriod;
  payrollPeriod: PayrollPeriod;
  hasIntracommunityOps: boolean;
  hasOss: boolean;
  hasExcise: boolean;
  agricSpecialRegime: boolean;
  cultRegime: boolean;
  bilantEmployeesHint: number | null;
  bilantTurnoverHint: number | null;
  notifyClientByEmail: boolean;
  source: FiscalProfileSource;
  profileConfirmedAt: string | null;
  anafEnrichedAt: string | null;
  updatedAt: string | null;
}

export interface FiscalCalendarCompanyMatch {
  companyId: number;
  companyName: string;
  cui: string;
  completed: boolean;
  completedAt: string | null;
  notifyClientByEmail: boolean;
  hasCompanyEmail: boolean;
  source: FiscalProfileSource;
  wouldAutoNotify: boolean;
}

export interface FiscalCalendarDeadlineItem {
  obligationCode: FiscalObligationCode;
  formCode: string;
  title: string;
  taxpayerCategory: string;
  legalBasis: string;
  recurrence: FiscalObligationRecurrence;
  dueDate: string;
  overriddenByAnaf: boolean;
  anafVerifiedAt: string | null;
  companies: FiscalCalendarCompanyMatch[];
  pendingCount: number;
  completedCount: number;
}

export interface FiscalCalendarResponse {
  fromDate: string;
  toDate: string;
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  totalCompanies: number;
  unconfirmedCompanies: number;
  autoNotifyUnconfirmedCompanies: boolean;
  deadlines: FiscalCalendarDeadlineItem[];
}

export interface UpcomingDeadlinesResponse {
  fromDate: string;
  toDate: string;
  totalPendingObligations: number;
  unconfirmedCompanies: number;
  autoNotifyUnconfirmedCompanies: boolean;
  snsEmailEnabled: boolean;
  snsStatus: SnsSubscriptionStatus;
  deadlines: FiscalCalendarDeadlineItem[];
}

export interface BulkProfileUpdateResult {
  updated: CompanyFiscalProfileView[];
  count: number;
}

export interface RecentDeliveryView {
  id: number;
  companyId: number | null;
  companyName: string | null;
  dueDate: string;
  leadDays: number;
  channel: FiscalNotificationChannel;
  status: FiscalDeliveryStatus;
  matchedSummary: Record<string, unknown>;
  error: string | null;
  createdAt: string;
}

export interface NotificationSettingsView {
  snsEmailEnabled: boolean;
  snsConfigured: boolean;
  snsStatus: SnsSubscriptionStatus;
  accountantEmail: string;
  autoNotifyUnconfirmedCompanies: boolean;
  leadDays: number[];
  recentDeliveries: RecentDeliveryView[];
  updatedAt: string | null;
}

export interface AnafRegAgricRecord {
  cui?: number | string;
  data?: string;
  statusRegAgric?: boolean;
}

export interface AnafRegAgricResponse {
  cod?: number;
  message?: string;
  found?: AnafRegAgricRecord[];
}

export interface AnafRegCultRecord {
  cui?: number | string;
  data?: string;
  statusRegCult?: boolean;
}

export interface AnafRegCultResponse {
  cod?: number;
  message?: string;
  found?: AnafRegCultRecord[];
}

export interface AnafBilantIndicator {
  indicator?: string;
  val_indicator?: number | string;
  val_den_indicator?: string;
}

export interface AnafBilantResponse {
  an?: number;
  cui?: number;
  deni?: string;
  caen?: number;
  den_caen?: string;
  i?: AnafBilantIndicator[];
}

export interface MatchedObligationDigestGroup {
  obligationCode: FiscalObligationCode;
  formCode: string;
  title: string;
  companies: { companyId: number; name: string; cui: string }[];
}

export interface AccountantDigestPayload {
  accountantId: number;
  accountantName: string;
  dueDate: string;
  leadDays: number;
  portalUrl: string;
  groups: MatchedObligationDigestGroup[];
  totalCompanies: number;
  totalObligations: number;
}

export interface ClientReminderObligation {
  obligationCode: FiscalObligationCode;
  formCode: string;
  title: string;
  legalBasis: string;
}

export interface ClientReminderPayload {
  accountantName: string;
  accountantEmail: string;
  companyId: number;
  companyName: string;
  companyCui: string;
  companyEmail: string;
  dueDate: string;
  leadDays: number;
  obligations: ClientReminderObligation[];
}

export interface AccountantPortfolioMatch {
  dueDate: string;
  digest: AccountantDigestPayload;
  clientReminders: ClientReminderPayload[];
}

export interface InferredProfileDefaults {
  incomeTaxRegime: IncomeTaxRegime;
  vatFilingPeriod: VatFilingPeriod;
  payrollPeriod: PayrollPeriod;
  hasIntracommunityOps: boolean;
  hasOss: boolean;
  hasExcise: boolean;
  agricSpecialRegime: boolean;
  cultRegime: boolean;
  bilantEmployeesHint: number | null;
  bilantTurnoverHint: number | null;
}

export interface AnafCalendarParsedOverride {
  year: number;
  month: number;
  obligationCode: FiscalObligationCode;
  dueDate: string;
  sourceUrl: string;
}
