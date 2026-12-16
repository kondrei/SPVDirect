import {
  ActivityAction,
  AnafConnectionSource,
  AnafConnectionStatus,
  AnafEnvironment,
  BulkCreateStatus,
  BuyerSource,
  Currency,
  EfacturaDirection,
  EfacturaStandard,
  FiscalDeliveryStatus,
  FiscalMatchStatus,
  FiscalNotificationChannel,
  FiscalObligationCode,
  FiscalObligationRecurrence,
  FiscalProfileSource,
  ImportStatus,
  IncomeTaxRegime,
  LawAdvisorMessageRole,
  LlmProvider,
  MessageFilter,
  MfaMethod,
  PaymentMethod,
  PayrollPeriod,
  ProfessionalTitle,
  SnsSubscriptionStatus,
  UploadStatus,
  VatCategory,
  VatFilingPeriod,
} from './enums';
export interface Accountant {
  id: number;
  email: string;
  name: string | null;
  createdAt: string;
}

export interface Company {
  id: number;
  accountantId: number;
  cui: string;
  name: string;
  anafConnectionId: number | null;
  regCom: string | null;
  address: string | null;
  caenCode: string | null;
  registrationStatus: string | null;
  vatPayer: boolean | null;
  vatOnCollection: boolean | null;
  splitVat: boolean | null;
  eFactura: boolean | null;
  inactive: boolean | null;
  iban: string | null;
  bankName: string | null;
  email: string | null;
  phone: string | null;
  hasLogo: boolean;
  anafData: AnafTvaRecord | null;
  anafSyncedAt: string | null;
  caen: CaenInfo | null;
  createdAt: string;
  updatedAt: string;
}

export type BulkCompanyResult =
  | { cui: string; status: BulkCreateStatus.Created; company: Company }
  | {
      cui: string;
      status: BulkCreateStatus.Exists | BulkCreateStatus.NotFound;
    };

export interface AnafTvaRecord {
  date_generale: {
    cui: number;
    data: string;
    denumire: string;
    adresa: string;
    nrRegCom: string;
    telefon: string;
    fax: string;
    codPostal: string;
    act: string;
    stare_inregistrare: string;
    data_inregistrare: string;
    cod_CAEN: string;
    iban: string;
    statusRO_e_Factura: boolean;
    data_inreg_Reg_RO_e_Factura?: string;
    organFiscalCompetent: string;
    forma_de_proprietate: string;
    forma_organizare: string;
    forma_juridica: string;
  };
  inregistrare_scop_Tva: {
    scpTVA: boolean;
    perioade_TVA?: {
      data_inceput_ScpTVA: string;
      data_sfarsit_ScpTVA: string;
      data_anul_imp_ScpTVA: string;
      mesaj_ScpTVA: string;
    }[];
  };
  inregistrare_RTVAI: {
    dataInceputTvaInc: string;
    dataSfarsitTvaInc: string;
    dataActualizareTvaInc: string;
    dataPublicareTvaInc: string;
    tipActTvaInc: string;
    statusTvaIncasare: boolean;
  };
  stare_inactiv: {
    dataInactivare: string;
    dataReactivare: string;
    dataPublicare: string;
    dataRadiere: string;
    statusInactivi: boolean;
  };
  inregistrare_SplitTVA: {
    dataInceputSplitTVA: string;
    dataAnulareSplitTVA: string;
    statusSplitTVA: boolean;
  };
  adresa_sediu_social: Record<string, string>;
  adresa_domiciliu_fiscal: Record<string, string>;
}

export interface AnafConnection {
  id: number;
  accountantId: number;
  label: string;
  certSerial: string;
  roles: string[];
  source: AnafConnectionSource;
  accessExpiresAt: string;
  refreshExpiresAt: string;
  lastRefreshedAt: string | null;
  status: AnafConnectionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AuthorizationLink {
  id: number;
  url: string;
  expiresAt: string;
}

export interface ConnectionTestResult {
  status: number;
  body: string;
}

export interface AccountantProfile {
  id: number;
  email: string;
  name: string | null;
  phone: string | null;
  ceccarMember: boolean;
  professionalTitle: ProfessionalTitle | null;
  ceccarNumber: string | null;
  ceccarBranch: string | null;
  ccfNumber: string | null;
  firmName: string | null;
  firmCui: string | null;
  firmCaenCode: string | null;
  firmCaen: CaenInfo | null;
  createdAt: string;
  updatedAt: string;
}

export type MfaFactor = MfaMethod.App | MfaMethod.Email;

export interface MfaRequired {
  mfaRequired: true;
  methods: MfaFactor[];
}

export interface LoginSuccess extends Accountant {
  mfaSetup: MfaFactor | null;
}

export type LoginResult = LoginSuccess | MfaRequired;

export interface MfaStatus {
  enabled: boolean;
  appEnabledAt: string | null;
  emailEnabledAt: string | null;
  recoveryCodeAvailable: boolean;
  requestedMethod: MfaFactor | null;
}

export interface MfaEnabled {
  recoveryCode: string | null;
}

export interface MfaEmailCodeSent {
  sentTo: string;
}

export interface MfaSetup {
  secret: string;
  otpauthUri: string;
}

export interface MfaRecoveryCode {
  recoveryCode: string;
}

export type ProfileUpdate = Partial<
  Omit<
    AccountantProfile,
    'id' | 'email' | 'firmCaen' | 'createdAt' | 'updatedAt'
  >
>;

export interface CaenInfo {
  code: string;
  name: string;
  revision: 2 | 3;
  rev2Name: string | null;
}

export interface FirmLookup {
  firmCui: string;
  firmName: string;
  firmCaenCode: string | null;
  firmCaen: CaenInfo | null;
}

export interface ArchivedSpvMessage {
  id: number;
  anafMessageId: string;
  cif: string | null;
  type: string | null;
  details: string | null;
  requestId: string | null;
  createdAt: string | null;
  createdAtRaw: string | null;
  companyId: number | null;
  stored: boolean;
  sizeBytes: number | null;
  downloadedAt: string | null;
}

export interface SpvArchivePage {
  items: ArchivedSpvMessage[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SpvImportSummary {
  fetched: number;
  added: number;
  title: string | null;
  certSerial: string | null;
  notice: string | null;
  rights: number;
  unknownCuis: string[];
}

export interface SpvSyncSummary {
  fetched: number;
  added: number;
  downloaded: number;
  failed: number;
  pending: number;
}

export interface SpvRequestInput {
  tip: string;
  cui: string;
  an?: number;
  luna?: number;
  motiv?: string;
  numarInregistrare?: string;
  cuiPunctDeLucru?: string;
}

export interface SpvRequestResult {
  requestId: string;
  parameters: string | null;
  certSerial: string | null;
  cnp: string | null;
  title: string | null;
}

export type InvoiceUnit =
  | 'buc'
  | 'ore'
  | 'zile'
  | 'luni'
  | 'kg'
  | 'm'
  | 'mp'
  | 'l'
  | 'set'
  | 'serviciu';

export interface InvoiceParty {
  name: string;
  cui: string | null;
  regCom: string | null;
  address: string;
  street: string | null;
  city: string | null;
  county: string | null;
  postalCode: string | null;
  iban: string | null;
  bank: string | null;
  email: string | null;
  phone: string | null;
  vatPayer: boolean;
}

export interface LineSuggestion {
  description: string;
  quantity: number;
  unit: InvoiceUnit;
  unitPrice: number;
  vatRate: number;
  vatCategory: VatCategory;
  currency: Currency;
  issueDate: string;
}

export interface BuyerLookup extends InvoiceParty {
  inactive: boolean | null;
  eFactura: boolean | null;
}

export interface FoundBuyer extends BuyerLookup {
  anafChecked: boolean;
  source: BuyerSource;
}

export interface InvoiceLine {
  description: string;
  quantity: number;
  unit: InvoiceUnit;
  unitPrice: number;
  vatRate: number;
  vatCategory: VatCategory;
  vatExemptionReason: string | null;
  stornoOfLine?: number;
  netAmount: number;
}

export interface InvoiceSummary {
  id: number;
  companyId: number;
  series: string;
  number: number;
  issueDate: string;
  dueDate: string | null;
  sellerName: string;
  buyerName: string;
  buyerCui: string | null;
  currency: string;
  totalGross: number;
  stored: boolean;
  stornoOfInvoiceId: number | null;
  stornoOfSeries: string | null;
  stornoOfNumber: number | null;
  stornoed: boolean;
  emailedTo: string | null;
  emailedAt: string | null;
}

export interface InvoicePage {
  items: InvoiceSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Invoice
  extends Omit<
    InvoiceSummary,
    'stored' | 'sellerName' | 'buyerName' | 'buyerCui' | 'stornoed'
  > {
  remainingQuantities?: number[] | null;
  accountantId: number;
  deliveryDate: string;
  exchangeRate: number | null;
  paymentMethod: PaymentMethod;
  vatOnCollection: boolean;
  seller: InvoiceParty;
  buyer: InvoiceParty;
  lines: InvoiceLine[];
  totalNet: number;
  totalVat: number;
  totalVatRon: number;
  notes: string | null;
  storagePath: string | null;
  createdAt: string;
}

export interface CreatedInvoice {
  invoice: Invoice;
  storageError: string | null;
  emailError: string | null;
}

export interface InvoiceLineInput {
  description: string;
  quantity: number;
  unit: InvoiceUnit;
  unitPrice: number;
  vatRate: number;
  vatCategory?: Exclude<VatCategory, VatCategory.NotSubject>;
}

export interface CreateInvoiceInput {
  companyId: number;
  series: string;
  number?: number;
  issueDate: string;
  deliveryDate: string;
  dueDate?: string | null;
  currency: Currency;
  exchangeRate?: number | null;
  paymentMethod: PaymentMethod;
  notes?: string | null;
  buyer: Partial<InvoiceParty> & { name: string; address: string };
  lines: InvoiceLineInput[];
  saveToStorage?: boolean;
  sendToEmail?: string | null;
}

export interface InvoiceStatsTotals {
  invoices: number;
  stornos: number;
  netRon: number;
  vatRon: number;
  grossRon: number;
}

export interface InvoiceStats {
  month: InvoiceStatsTotals;
  previousMonth: InvoiceStatsTotals;
  year: InvoiceStatsTotals;
  months: { month: string; invoices: number; grossRon: number }[];
}

export interface CreateStornoInput {
  issueDate?: string | null;
  series?: string;
  notes?: string | null;
  lines?: { lineIndex: number; quantity: number }[];
  saveToStorage?: boolean;
  sendToEmail?: string | null;
}


export interface EfacturaUpload {
  id: number;
  accountantId: number;
  companyId: number;
  invoiceId: number | null;
  anafConnectionId: number | null;
  environment: AnafEnvironment;
  standard: EfacturaStandard;
  uploadIndex: string | null;
  status: UploadStatus;
  downloadId: string | null;
  errorMessage: string | null;
  checkedAt: string | null;
  createdAt: string;
}

export interface EfacturaUploadPage {
  items: EfacturaUpload[];
  total: number;
  page: number;
  pageSize: number;
}

export interface EfacturaMessage {
  id: string;
  requestId: string | null;
  type: string | null;
  details: string | null;
  cif: string | null;
  createdAt: string | null;
  createdAtRaw: string | null;
  archivedId: number | null;
}

export interface MessagesQuery {
  companyId: number | undefined;
  filtru?: MessageFilter;
  zile: number;
}

export interface EfacturaMessageList {
  title: string | null;
  messages: EfacturaMessage[];
  total: number | null;
  page: number | null;
  pages: number | null;
}

export interface ImportResult {
  messageId: string;
  status: ImportStatus;
  id?: number;
  reason?: string;
}

export interface ImportPeriodResult {
  found: number;
  remaining: number;
  results: ImportResult[];
}

export type ImportCounts = Record<ImportStatus, number>;

export interface ImportPeriodState {
  running: boolean;
  counts: ImportCounts;
  found: number | null;
  remaining: number | null;
  problems: ImportResult[];
  error: string | null;
}

export interface ArchivedInvoice {
  id: number;
  companyId: number;
  anafMessageId: string;
  uploadIndex: string | null;
  environment: AnafEnvironment;
  direction: EfacturaDirection;
  standard: EfacturaStandard;
  typeCode: string | null;
  creditNote: boolean;
  number: string | null;
  issueDate: string | null;
  dueDate: string | null;
  currency: string | null;
  supplierCui: string | null;
  supplierName: string | null;
  customerCui: string | null;
  customerName: string | null;
  totalNet: number | null;
  totalVat: number | null;
  totalGross: number | null;
  invoiceId: number | null;
  parseError: string | null;
  messageCreatedAt: string | null;
  createdAt: string;
}

export interface ArchivedInvoiceLine {
  name: string | null;
  quantity: number | null;
  unitCode: string | null;
  unitPrice: number | null;
  vatCategory: string | null;
  vatPercent: number | null;
  net: number | null;
}

export interface ArchivedInvoiceDetail extends ArchivedInvoice {
  lines: ArchivedInvoiceLine[];
}

export interface ArchiveTotal {
  currency: string;
  count: number;
  total: number;
}

export interface ArchivePage {
  items: ArchivedInvoice[];
  total: number;
  page: number;
  pageSize: number;
  totals: ArchiveTotal[];
}

export interface ArchiveQuery {
  direction: EfacturaDirection;
  companyId?: number;
  from?: string;
  to?: string;
  q?: string;
  page: number;
}

export interface ArchiveEmailInput {
  id: number;
  to: string;
  message?: string;
}

export type ArchiveFileKind = 'pdf' | 'xml' | 'zip';

export interface XmlValidation {
  valid: boolean;
  messages: string[];
  traceId: string | null;
}

export interface UploadXmlInput {
  companyId: number;
  standard: EfacturaStandard;
  file: File;
  extern?: boolean;
  autofactura?: boolean;
  executare?: boolean;
  b2c?: boolean;
}

export interface PublicStats {
  accountants: number;
  companies: number;
  invoices: number;
  efacturaUploads: number;
  spvMessages: number;
  anafConnections: number;
  updatedAt: string;
}

export interface ActivityItem {
  id: number;
  action: ActivityAction;
  companyId: number | null;
  description: string;
  details: Record<string, unknown>;
  accountantName: string;
  createdAt: string;
}

export interface ActivityQuery {
  companyId?: number;
  page: number;
}

export interface ActivityPage {
  items: ActivityItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CompanyFiscalProfile {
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

export interface UpdateCompanyFiscalProfileInput {
  incomeTaxRegime?: IncomeTaxRegime;
  vatFilingPeriod?: VatFilingPeriod;
  payrollPeriod?: PayrollPeriod;
  hasIntracommunityOps?: boolean;
  hasOss?: boolean;
  hasExcise?: boolean;
  agricSpecialRegime?: boolean;
  cultRegime?: boolean;
  notifyClientByEmail?: boolean;
  confirm?: boolean;
}

export interface BulkProfileUpdateInput {
  companyIds: number[];
  incomeTaxRegime?: IncomeTaxRegime;
  vatFilingPeriod?: VatFilingPeriod;
  payrollPeriod?: PayrollPeriod;
  hasIntracommunityOps?: boolean;
  hasOss?: boolean;
  hasExcise?: boolean;
  notifyClientByEmail?: boolean;
  confirm?: boolean;
}

export interface BulkProfileUpdateResult {
  updated: CompanyFiscalProfile[];
  count: number;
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

export interface FiscalCalendarQuery {
  page: number;
  limit?: number;
  companyId?: number;
  status?: FiscalMatchStatus;
  search?: string;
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

export interface UpdateNotificationSettingsInput {
  snsEmailEnabled?: boolean;
  autoNotifyUnconfirmedCompanies?: boolean;
  leadDays?: number[];
}

export type FiscalCalendarStatusFilter = FiscalMatchStatus | '';

export interface LawWebSource {
  title: string;
  url: string;
}

export interface LlmTokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface LawCitation {
  article: string | null;
  paragraph: string | null;
  heading: string;
  isMethodologicalNorm: boolean;
  isTransitional: boolean;
  excerpt: string;
  sourceUrl: string;
  documentTitle: string;
}

export interface LawCorpusMetadata {
  lawEdition: string | null;
  normsEdition: string | null;
  asOfYear: number | null;
  fetchedAt: string | null;
}

export interface LawAdvisorAnswer {
  answer: string;
  citations: LawCitation[];
  webSources: LawWebSource[];
  warnings: string[];
  corpus: LawCorpusMetadata;
  disclaimer: string;
  provider: LlmProvider;
  model: string;
  usage: LlmTokenUsage;
  sessionId?: number;
}

export interface AskLawAdvisorInput {
  question: string;
  maxSources?: number;
  useWebSearch?: boolean;
  sessionId?: number;
}

export interface LawAdvisorSessionSummary {
  id: number;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface LawAdvisorMessageView {
  id: number;
  sessionId: number;
  role: LawAdvisorMessageRole;
  content: string;
  citations: LawCitation[];
  webSources: LawWebSource[];
  warnings: string[];
  usage: LlmTokenUsage | null;
  createdAt: string;
}

export interface CreateLawAdvisorSessionInput {
  title?: string;
}

export interface RenameLawAdvisorSessionInput {
  sessionId: number;
  title: string;
}

export interface StreamLawAdvisorOptions {
  accountantId: number;
  input: AskLawAdvisorInput;
  signal?: AbortSignal;
  onChunk: (textDelta: string) => void;
  onDone: (answer: LawAdvisorAnswer) => void;
}

export interface ParsedSseEvent {
  event: string;
  data: string;
}

export type AnuskaChatRole = LawAdvisorMessageRole;

export interface AnuskaChatMessage {
  id: string;
  role: AnuskaChatRole;
  content: string;
  createdAt: string;
  streaming?: boolean;
  stopped?: boolean;
  citations?: LawCitation[];
  webSources?: LawWebSource[];
  warnings?: string[];
  usage?: LlmTokenUsage;
}
