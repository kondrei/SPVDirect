import {
  ActivityAction,
  FiscalDeliveryStatus,
  FiscalNotificationChannel,
  FiscalObligationRecurrence,
  ImportStatus,
  IncomeTaxRegime,
  MfaMethod,
  PayrollPeriod,
  VatFilingPeriod,
} from '../api/enums';
import type { MfaFactor } from '../api/types';
import type { Tone } from '../components/ui';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const EXPIRING_DAYS = 30;
export const MAX_BULK_CUIS = 500;
export const MAX_CUI_FILE_BYTES = 1024 * 1024;
export const MAX_SPV_DAYS = 60;
export const ANAF_SPV_WEB_URL = 'https://webserviced.anaf.ro/SPVWS2/rest';
export const MAX_SPV_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_SPV_PDF_BYTES = 10 * 1024 * 1024;
export const SPV_PAGE_SIZE = 25;
export const MIN_PASSWORD = 10;
export const MFA_CODE_PATTERN = /^(?:\d{5}|\d{6})$/;
export const RECOVERY_CODE_DIGITS = 5;
export const MFA_FACTORS: readonly MfaFactor[] = [MfaMethod.App, MfaMethod.Email];
export const MFA_CARD_ID = 'autentificare-2fa';
export const MFA_FACTOR_LABELS: Record<MfaFactor, string> = {
  [MfaMethod.App]: 'Aplicația de autentificare',
  [MfaMethod.Email]: 'Email',
};

export const INVOICE_PAGE_SIZE = 25;

export const ARCHIVE_PAGE_SIZE = 25;
export const MAX_IMPORT_IDS = 50;
export const MAX_MESSAGE_DAYS = 60;
export const IMPORT_PROBLEM_STATUSES: ReadonlySet<ImportStatus> = new Set([
  ImportStatus.Skipped,
  ImportStatus.Failed,
]);

export const MAX_LOGO_BYTES = 512 * 1024;

export const ACTIVITY_PAGE_SIZE = 6;
export const FISCAL_CALENDAR_PAGE_SIZE = 10;
export const MAX_BULK_PROFILES = 200;

export const INCOME_TAX_REGIME_LABELS: Record<IncomeTaxRegime, string> = {
  [IncomeTaxRegime.Micro]: 'Impozit pe veniturile microîntreprinderilor',
  [IncomeTaxRegime.Profit]: 'Impozit pe profit',
  [IncomeTaxRegime.OngCult]: 'ONG / unitate de cult',
  [IncomeTaxRegime.IncomePfa]: 'PFA / II / IF (impozit pe venit)',
  [IncomeTaxRegime.None]: 'Fără impozit pe venit/profit',
};

export const VAT_FILING_PERIOD_LABELS: Record<VatFilingPeriod, string> = {
  [VatFilingPeriod.Monthly]: 'Lunar',
  [VatFilingPeriod.Quarterly]: 'Trimestrial',
  [VatFilingPeriod.Semiannual]: 'Semestrial',
  [VatFilingPeriod.Annual]: 'Anual',
  [VatFilingPeriod.None]: 'Neplătitor de TVA',
};

export const PAYROLL_PERIOD_LABELS: Record<PayrollPeriod, string> = {
  [PayrollPeriod.Monthly]: 'Lunar (D112)',
  [PayrollPeriod.Quarterly]: 'Trimestrial (D112)',
  [PayrollPeriod.None]: 'Fără salariați',
};

export const RECURRENCE_LABELS: Record<FiscalObligationRecurrence, string> = {
  [FiscalObligationRecurrence.Monthly]: 'Lunar',
  [FiscalObligationRecurrence.Quarterly]: 'Trimestrial',
  [FiscalObligationRecurrence.Semiannual]: 'Semestrial',
  [FiscalObligationRecurrence.Annual]: 'Anual',
};

export const DELIVERY_CHANNEL_LABELS: Record<FiscalNotificationChannel, string> = {
  [FiscalNotificationChannel.SnsEmail]: 'Rezumat contabil (AWS SNS)',
  [FiscalNotificationChannel.ClientEmail]: 'Email către client',
};

export const DELIVERY_STATUS_LABELS: Record<FiscalDeliveryStatus, string> = {
  [FiscalDeliveryStatus.Sending]: 'În trimitere',
  [FiscalDeliveryStatus.Sent]: 'Trimis',
  [FiscalDeliveryStatus.Failed]: 'Eșuat',
};

export const LEAD_DAY_OPTIONS: readonly { days: number; label: string }[] = [
  { days: 14, label: 'Cu 14 zile înainte' },
  { days: 7, label: 'Cu 7 zile înainte' },
  { days: 3, label: 'Cu 3 zile înainte' },
  { days: 1, label: 'Cu 1 zi înainte' },
];

export const ACTIVITY_LABELS: Record<ActivityAction, { label: string; tone: Tone }> = {
  [ActivityAction.LoggedIn]: { label: 'Autentificare', tone: 'neutral' },
  [ActivityAction.ProfileUpdated]: { label: 'Profil modificat', tone: 'neutral' },
  [ActivityAction.PasswordChanged]: { label: 'Parolă schimbată', tone: 'warning' },
  [ActivityAction.MfaEnabled]: { label: '2FA activată', tone: 'success' },
  [ActivityAction.MfaDisabled]: { label: '2FA dezactivată', tone: 'warning' },
  [ActivityAction.MfaRecoveryUsed]: { label: 'Cod de recuperare folosit', tone: 'warning' },
  [ActivityAction.MfaRecoveryRegenerated]: { label: 'Cod de recuperare nou', tone: 'neutral' },
  [ActivityAction.AccountExported]: { label: 'Export cont', tone: 'neutral' },
  [ActivityAction.NotificationSettingsUpdated]: {
    label: 'Setări notificări actualizate',
    tone: 'neutral',
  },
  [ActivityAction.CompanyCreated]: { label: 'Firmă adăugată', tone: 'success' },
  [ActivityAction.CompanyUpdated]: { label: 'Firmă modificată', tone: 'neutral' },
  [ActivityAction.CompanyAnafRefreshed]: { label: 'Date ANAF reîncărcate', tone: 'neutral' },
  [ActivityAction.CompanyLogoChanged]: { label: 'Logo firmă', tone: 'neutral' },
  [ActivityAction.CompanyExported]: { label: 'Export firmă', tone: 'neutral' },
  [ActivityAction.CompanyDeleted]: { label: 'Firmă ștearsă', tone: 'danger' },
  [ActivityAction.CompaniesPurged]: { label: 'Date eliminate definitiv', tone: 'danger' },
  [ActivityAction.CompanyFiscalProfileUpdated]: {
    label: 'Vector fiscal actualizat',
    tone: 'neutral',
  },
  [ActivityAction.InvoiceIssued]: { label: 'Factură emisă', tone: 'brand' },
  [ActivityAction.InvoiceStorno]: { label: 'Factură stornată', tone: 'warning' },
  [ActivityAction.InvoiceSent]: { label: 'Factură trimisă pe email', tone: 'brand' },
  [ActivityAction.InvoiceStored]: { label: 'Factură salvată în cloud', tone: 'neutral' },
  [ActivityAction.EfacturaUploaded]: { label: 'Trimisă la e-Factura', tone: 'brand' },
  [ActivityAction.EfacturaStatusChecked]: { label: 'Stare e-Factura verificată', tone: 'neutral' },
  [ActivityAction.EfacturaDownloaded]: { label: 'Descărcare e-Factura', tone: 'neutral' },
  [ActivityAction.EfacturaMessagesLoaded]: { label: 'Mesaje e-Factura încărcate', tone: 'neutral' },
  [ActivityAction.EfacturaValidated]: { label: 'Validare ANAF', tone: 'neutral' },
  [ActivityAction.EfacturaTransformed]: { label: 'XML transformat în PDF', tone: 'neutral' },
  [ActivityAction.EfacturaArchiveImported]: { label: 'Import în arhiva e-Factura', tone: 'brand' },
  [ActivityAction.EfacturaArchiveEmailed]: { label: 'Factură din arhivă trimisă pe email', tone: 'brand' },
  [ActivityAction.EfacturaArchiveSyncFailed]: { label: 'Import automat eșuat', tone: 'danger' },
  [ActivityAction.SpvImported]: { label: 'Import mesaje SPV', tone: 'neutral' },
  [ActivityAction.SpvDocumentSaved]: { label: 'PDF SPV încărcat', tone: 'neutral' },
  [ActivityAction.CertificateConnected]: { label: 'Certificat conectat', tone: 'success' },
  [ActivityAction.CertificateRenamed]: { label: 'Certificat redenumit', tone: 'neutral' },
  [ActivityAction.CertificateRemoved]: { label: 'Certificat deconectat', tone: 'danger' },
  [ActivityAction.CertificateTested]: { label: 'Certificat testat', tone: 'neutral' },
  [ActivityAction.AuthorizationLinkCreated]: { label: 'Link de autorizare creat', tone: 'neutral' },
  [ActivityAction.FiscalObligationCompleted]: {
    label: 'Obligație fiscală depusă',
    tone: 'success',
  },
  [ActivityAction.FiscalObligationReopened]: {
    label: 'Obligație fiscală redeschisă',
    tone: 'warning',
  },
  [ActivityAction.FiscalNotificationSent]: {
    label: 'Notificare fiscală trimisă',
    tone: 'brand',
  },
  [ActivityAction.FiscalNotificationFailed]: {
    label: 'Notificare fiscală eșuată',
    tone: 'danger',
  },
};

export const LAW_ADVISOR_QUESTION_MIN_LENGTH = 5;
export const LAW_ADVISOR_QUESTION_MAX_LENGTH = 200;
export const LAW_ADVISOR_SESSION_TITLE_MAX_LENGTH = 100;
export const LAW_ADVISOR_AUTO_TITLE_MAX_LENGTH = 72;
export const LAW_ADVISOR_STREAM_TIMEOUT_MS = 60_000;
export const LAW_ADVISOR_DISCLAIMER_TEXT =
  'Răspunsurile au caracter informativ și nu înlocuiesc consultanța juridică sau fiscală oficială.';
export const LAW_ADVISOR_TOPIC_TIP_TEXT =
  'Sfat: Deschide o conversație nouă de fiecare dată când schimbi subiectul. Astfel, vei obține răspunsuri mai precise (fără să amestece subiectele). De asemenea, nu introduce date confidentiale în această conversație, deoarece acestea nu sunt stocate în mod securizat.';
export const LAW_ADVISOR_RATE_LIMIT_MESSAGE =
  'Ați trimis prea multe întrebări într-un timp scurt. Așteptați un minut și reîncercați.';
export const LAW_ADVISOR_TIMEOUT_MESSAGE =
  'Timpul de așteptare pentru răspuns a expirat. Încercați din nou.';
export const LAW_ADVISOR_NETWORK_MESSAGE =
  'Conexiunea cu serverul SPVDirect a fost întreruptă. Verificați rețeaua și reîncercați.';
