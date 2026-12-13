import {
  FiscalDeadlineRuleKind,
  FiscalObligationCode,
  FiscalObligationRecurrence,
} from './fiscal-calendar.enums.js';
import type { FiscalObligationDefinition } from './fiscal-calendar.types.js';

const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const QUARTER_ARREARS_MONTHS = [1, 4, 7, 10] as const;
const HALF_YEAR_ARREARS_MONTHS = [1, 7] as const;

export const DEFAULT_LEAD_DAYS = [7, 3, 1] as const;
export const ALLOWED_LEAD_DAYS = new Set<number>([1, 2, 3, 5, 7, 10, 14, 15, 30]);
export const MAX_BULK_PROFILES = 200;
export const DEFAULT_UPCOMING_DAYS = 7;
export const MAX_UPCOMING_DAYS = 90;
export const FISCAL_CALENDAR_DEFAULT_PAGE = 1;
export const FISCAL_CALENDAR_MAX_PAGE = 10_000;
export const FISCAL_CALENDAR_DEFAULT_LIMIT = 10;
export const FISCAL_CALENDAR_MAX_LIMIT = 50;
export const FISCAL_CALENDAR_HORIZON_MONTHS = 12;
export const FISCAL_CALENDAR_MAX_SEARCH_LENGTH = 100;
export const RECENT_DELIVERIES_LIMIT = 20;
export const DIGEST_COMPANIES_PER_GROUP = 15;
export const ACCOUNTANT_DISPATCH_PAGE_SIZE = 50;

export const ANAF_BATCH_LIMIT = 100;
export const ANAF_RATE_LIMIT_MS = 1050;
export const ANAF_HTTP_TIMEOUT_MS = 30_000;
export const ANAF_CALENDAR_MAX_BYTES = 2 * 1024 * 1024;
export const ANAF_CALENDAR_MAX_SHIFT_DAYS = 10;

export const ROMANIAN_WEEKDAY_MAP: ReadonlyMap<string, number> = new Map([
  ['duminica', 0],
  ['luni', 1],
  ['marti', 2],
  ['miercuri', 3],
  ['joi', 4],
  ['vineri', 5],
  ['sambata', 6],
]);

export const BILANT_TURNOVER_INDICATOR = 'I13';
export const BILANT_EMPLOYEES_INDICATOR = 'I20';
export const MICRO_TURNOVER_EUR_CAP_RON = 1_250_000;
export const QUARTERLY_VAT_TURNOVER_RON = 500_000;

export const ENERGY_CAEN_CODES = new Set<string>([
  '3511',
  '3512',
  '3513',
  '3514',
  '3521',
  '3522',
  '3523',
]);

export const ONG_LEGAL_KEYWORDS = [
  'ASOCIAT',
  'FUNDAT',
  'ORGANIZATI',
  'CULT',
  'SINDICAT',
  'PATRONAT',
  'PROPRIETAR',
] as const;

export const PFA_LEGAL_KEYWORDS = [
  'PERSOANA FIZICA AUTORIZATA',
  'INTREPRINDERE INDIVIDUALA',
  'INTREPRINDERE FAMILIALA',
  'P.F.A',
  'I.I.',
  'I.F.',
  'CABINET INDIVIDUAL',
] as const;

export const CLIENT_EMAIL_MISSING_ERROR =
  'Firma nu are o adresă de email configurată pentru notificările către client.';
export const PROFILE_NOT_CONFIRMED_INFO =
  'Vectorul fiscal este estimat automat din datele ANAF.';
export const SNS_SUBSCRIPTION_NOT_CONFIRMED =
  'Abonamentul AWS SNS nu a fost confirmat încă pe email. Confirmați linkul trimis de AWS SNS și reîncercați.';
export const SNS_NO_SUBSCRIPTION =
  'Activați mai întâi notificările pe email AWS SNS înainte de a retrimite confirmarea.';
export const BULK_EMPTY_COMPANIES_ERROR =
  'Selectați cel puțin o firmă din portofoliu.';
export const BULK_COMPANY_NOT_OWNED_ERROR =
  'Una sau mai multe firme selectate nu aparțin acestui cont.';
export const BULK_CLIENT_EMAIL_MISSING_ERROR =
  'Una sau mai multe firme selectate nu au o adresă de email configurată pentru notificările către client.';
export const TEST_DIGEST_SUBJECT = 'SPVDirect: Test notificări calendar fiscal ANAF';
export const ANAF_ENRICH_UNAVAILABLE =
  'Serviciile publice ANAF pentru registrele fiscale nu au putut fi contactate.';
export const ROMANIAN_MONTH_MAP: ReadonlyMap<string, number> = new Map([
  ['ianuarie', 1],
  ['februarie', 2],
  ['martie', 3],
  ['aprilie', 4],
  ['mai', 5],
  ['iunie', 6],
  ['iulie', 7],
  ['august', 8],
  ['septembrie', 9],
  ['octombrie', 10],
  ['noiembrie', 11],
  ['decembrie', 12],
]);

export const HTML_ENTITY_MAP: ReadonlyMap<string, string> = new Map([
  ['&nbsp;', ' '],
  ['&amp;', '&'],
  ['&quot;', '"'],
  ['&#39;', "'"],
]);

export const FISCAL_OBLIGATION_CATALOG: readonly FiscalObligationDefinition[] = [
  {
    code: FiscalObligationCode.F097TvaIncasare,
    formCode: 'Formularul 097',
    title: 'Notificare privind aplicarea/încetarea sistemului TVA la încasare',
    taxpayerCategory: 'Persoane impozabile înregistrate în scopuri de TVA (an anterior)',
    legalBasis: 'Art. 324 alin. (12)-(14) Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Annual,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 20,
      months: [1],
      shiftToNextWorkingDay: true,
    },
    aliases: ['097'],
  },
  {
    code: FiscalObligationCode.F094Turnover,
    formCode: 'Formularul 094',
    title: 'Declarație privind cifra de afaceri pentru perioada fiscală la TVA',
    taxpayerCategory: 'Plătitori de TVA cu cifră de afaceri sub plafonul de 100.000 EUR',
    legalBasis: 'Art. 322 alin. (6) Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Annual,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: [1],
      shiftToNextWorkingDay: true,
    },
    aliases: ['094'],
  },
  {
    code: FiscalObligationCode.D300Semiannual,
    formCode: 'Formularul 300 (Sem.)',
    title: 'Decont de taxă pe valoarea adăugată (semestrial)',
    taxpayerCategory: 'Plătitori de TVA cu perioadă fiscală semestrială',
    legalBasis: 'Art. 322 & 323 Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Semiannual,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: HALF_YEAR_ARREARS_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['300'],
  },
  {
    code: FiscalObligationCode.D300Annual,
    formCode: 'Formularul 300 (Anual)',
    title: 'Decont de taxă pe valoarea adăugată (anual)',
    taxpayerCategory: 'Plătitori de TVA cu perioadă fiscală anuală',
    legalBasis: 'Art. 322 & 323 Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Annual,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: [1],
      shiftToNextWorkingDay: true,
    },
    aliases: ['300'],
  },
  {
    code: FiscalObligationCode.D101OngAnnual,
    formCode: 'Formularul 101 (ONG)',
    title: 'Declarație privind impozitul pe profit — ONG / unități de cult',
    taxpayerCategory: 'Organizații nonprofit și unități de cult',
    legalBasis: 'Art. 41 alin. (5) lit. a) Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Annual,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: [2],
      shiftToNextWorkingDay: true,
    },
    aliases: ['101'],
  },
  {
    code: FiscalObligationCode.D101Annual,
    formCode: 'Formularul 101',
    title: 'Declarație anuală privind impozitul pe profit',
    taxpayerCategory: 'Plătitori de impozit pe profit',
    legalBasis: 'Art. 41 & 42 Legea 227/2015, OUG 153/2020',
    recurrence: FiscalObligationRecurrence.Annual,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: [6],
      shiftToNextWorkingDay: true,
    },
    aliases: ['101'],
  },
  {
    code: FiscalObligationCode.D100Quarterly,
    formCode: 'Formularul 100',
    title: 'Declarație privind obligațiile de plată la bugetul de stat',
    taxpayerCategory: 'Microîntreprinderi și plătitori de impozit pe profit (trimestrial)',
    legalBasis: 'Art. 41, 56 & 101 Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Quarterly,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: QUARTER_ARREARS_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['100'],
  },
  {
    code: FiscalObligationCode.D112Monthly,
    formCode: 'Formularul 112',
    title: 'Declarație privind obligațiile de plată a contribuțiilor sociale și impozitului pe venit (lunar)',
    taxpayerCategory: 'Angajatori cu obligații lunare D112',
    legalBasis: 'Art. 80 & 147 Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Monthly,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: ALL_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['112'],
  },
  {
    code: FiscalObligationCode.D112Quarterly,
    formCode: 'Formularul 112 (Trim.)',
    title: 'Declarație privind contribuțiile sociale și impozitul pe venit (trimestrial)',
    taxpayerCategory: 'Angajatori micro/PFA cu perioadă trimestrială D112',
    legalBasis: 'Art. 80 & 147 Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Quarterly,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: QUARTER_ARREARS_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['112'],
  },
  {
    code: FiscalObligationCode.D300Monthly,
    formCode: 'Formularul 300',
    title: 'Decont de taxă pe valoarea adăugată (lunar)',
    taxpayerCategory: 'Plătitori de TVA cu perioadă fiscală lunară',
    legalBasis: 'Art. 322 & 323 Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Monthly,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: ALL_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['300'],
  },
  {
    code: FiscalObligationCode.D300Quarterly,
    formCode: 'Formularul 300 (Trim.)',
    title: 'Decont de taxă pe valoarea adăugată (trimestrial)',
    taxpayerCategory: 'Plătitori de TVA cu perioadă fiscală trimestrială',
    legalBasis: 'Art. 322 & 323 Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Quarterly,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: QUARTER_ARREARS_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['300'],
  },
  {
    code: FiscalObligationCode.D301Monthly,
    formCode: 'Formularul 301',
    title: 'Decont special de taxă pe valoarea adăugată',
    taxpayerCategory: 'Neplătitori de TVA cu achiziții intracomunitare de bunuri/servicii',
    legalBasis: 'Art. 324 Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Monthly,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: ALL_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['301'],
  },
  {
    code: FiscalObligationCode.D311CancelledVat,
    formCode: 'Formularul 311',
    title: 'Declarație privind TVA colectată pentru cod de TVA anulat',
    taxpayerCategory: 'Contribuabili cu codul de TVA anulat din oficiu',
    legalBasis: 'Art. 324 alin. (10) Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Monthly,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: ALL_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['311'],
  },
  {
    code: FiscalObligationCode.D390Vies,
    formCode: 'Formularul 390 VIES',
    title: 'Declarație recapitulativă privind livrările/achizițiile/prestările intracomunitare',
    taxpayerCategory: 'Firme cu operațiuni intracomunitare (UE)',
    legalBasis: 'Art. 325 Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Monthly,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 25,
      months: ALL_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['390'],
  },
  {
    code: FiscalObligationCode.D394Monthly,
    formCode: 'Formularul 394',
    title: 'Declarație informativă privind livrările/prestările și achizițiile naționale (lunar)',
    taxpayerCategory: 'Plătitori de TVA cu perioadă fiscală lunară',
    legalBasis: 'OPANAF 3769/2015',
    recurrence: FiscalObligationRecurrence.Monthly,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 30,
      months: ALL_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['394'],
  },
  {
    code: FiscalObligationCode.D394Quarterly,
    formCode: 'Formularul 394 (Trim.)',
    title: 'Declarație informativă privind livrările/prestările și achizițiile naționale (trimestrial)',
    taxpayerCategory: 'Plătitori de TVA cu perioadă fiscală trimestrială',
    legalBasis: 'OPANAF 3769/2015',
    recurrence: FiscalObligationRecurrence.Quarterly,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 30,
      months: QUARTER_ARREARS_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['394'],
  },
  {
    code: FiscalObligationCode.D398Oss,
    formCode: 'Formularul 398 (OSS)',
    title: 'Declarație specială de TVA — One Stop Shop (regim UE / non-UE / import)',
    taxpayerCategory: 'Firme înregistrate în sistemul OSS (vânzări B2C UE)',
    legalBasis: 'Art. 314-315² Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Quarterly,
    rule: {
      kind: FiscalDeadlineRuleKind.LastDayOfMonth,
      months: QUARTER_ARREARS_MONTHS,
      shiftToNextWorkingDay: false,
    },
    aliases: ['398'],
  },
  {
    code: FiscalObligationCode.D406SaftMonthly,
    formCode: 'D406 SAF-T',
    title: 'Declarație informativă D406 — Fișierul Standard de Control Fiscal (lunar)',
    taxpayerCategory: 'Contribuabili cu raportare lunară SAF-T',
    legalBasis: 'Art. 59¹ Legea 207/2015, OPANAF 1783/2021',
    recurrence: FiscalObligationRecurrence.Monthly,
    rule: {
      kind: FiscalDeadlineRuleKind.LastDayOfMonth,
      months: ALL_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['406', 'D406'],
  },
  {
    code: FiscalObligationCode.D406SaftQuarterly,
    formCode: 'D406 SAF-T (Trim.)',
    title: 'Declarație informativă D406 — Fișierul Standard de Control Fiscal (trimestrial)',
    taxpayerCategory: 'Contribuabili cu raportare trimestrială SAF-T',
    legalBasis: 'Art. 59¹ Legea 207/2015, OPANAF 1783/2021',
    recurrence: FiscalObligationRecurrence.Quarterly,
    rule: {
      kind: FiscalDeadlineRuleKind.LastDayOfMonth,
      months: QUARTER_ARREARS_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['406', 'D406'],
  },
  {
    code: FiscalObligationCode.F087Agric,
    formCode: 'Formularul 087',
    title: 'Notificare privind aplicarea/încetarea regimului special pentru agricultori',
    taxpayerCategory: 'Agricultori înscriși în Registrul special (RegAgric)',
    legalBasis: 'Art. 315¹ Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Annual,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 15,
      months: [1],
      shiftToNextWorkingDay: true,
    },
    aliases: ['087'],
  },
  {
    code: FiscalObligationCode.F089Energy,
    formCode: 'Formularul 089',
    title: 'Declarație pe propria răspundere pentru taxarea inversă în sectorul energiei electrice/gazelor',
    taxpayerCategory: 'Firme din sectorul energiei electrice / gazelor naturale',
    legalBasis: 'Art. 331 alin. (2) lit. e) & f) Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Annual,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 10,
      months: [12],
      shiftToNextWorkingDay: true,
    },
    aliases: ['089'],
  },
  {
    code: FiscalObligationCode.AccizeMonthly,
    formCode: 'Accize (Anexe/D100)',
    title: 'Declarații și situații lunare privind produsele accizabile',
    taxpayerCategory: 'Plătitori de accize (antrepozitari / destinatari înregistrați)',
    legalBasis: 'Titlul VIII Legea 227/2015',
    recurrence: FiscalObligationRecurrence.Monthly,
    rule: {
      kind: FiscalDeadlineRuleKind.DayOfMonth,
      dayOfMonth: 15,
      months: ALL_MONTHS,
      shiftToNextWorkingDay: true,
    },
    aliases: ['accize'],
  },
] as const;

export const FISCAL_OBLIGATION_BY_CODE = new Map<
  FiscalObligationCode,
  FiscalObligationDefinition
>(FISCAL_OBLIGATION_CATALOG.map((item) => [item.code, item]));
