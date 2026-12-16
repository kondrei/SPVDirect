export enum AccountStatus {
  Pending = 'pending',
  Active = 'active',
  Deleted = 'deleted',
}

export enum ProfessionalTitle {
  ExpertContabil = 'expert_contabil',
  ContabilAutorizat = 'contabil_autorizat',
}

export enum AnafEnvironment {
  Test = 'test',
  Prod = 'prod',
}

export enum AnafConnectionStatus {
  Active = 'active',
  Expired = 'expired',
  Revoked = 'revoked',
}

export enum AnafConnectionSource {
  Self = 'self',
  Link = 'link',
}

export enum ConnectCallbackStatus {
  Ok = 'ok',
  Error = 'error',
}

export enum BulkCreateStatus {
  Created = 'created',
  Exists = 'exists',
  NotFound = 'not_found',
}

export enum VatCategory {
  Standard = 'S',
  ZeroRated = 'Z',
  Exempt = 'E',
  ReverseCharge = 'AE',
  NotSubject = 'O',
}

export enum Currency {
  RON = 'RON',
  EUR = 'EUR',
  USD = 'USD',
  GBP = 'GBP',
  CHF = 'CHF',
}

export enum PaymentMethod {
  Transfer = 'transfer',
  Numerar = 'numerar',
  Card = 'card',
}

export enum BuyerSource {
  Invoice = 'invoice',
  Company = 'company',
  Anaf = 'anaf',
}

export enum UploadStatus {
  Sending = 'sending',
  Processing = 'processing',
  Ok = 'ok',
  Nok = 'nok',
  Rejected = 'rejected',
}

export enum EfacturaStandard {
  UBL = 'UBL',
  CN = 'CN',
  CII = 'CII',
  RASP = 'RASP',
}

export enum EfacturaDirection {
  Received = 'received',
  Sent = 'sent',
}

export enum ImportStatus {
  Imported = 'imported',
  Already = 'already',
  Skipped = 'skipped',
  Failed = 'failed',
}

export enum MessageFilter {
  Errors = 'E',
  Received = 'P',
  Sent = 'T',
  BuyerMessage = 'R',
}

export enum MfaMethod {
  App = 'app',
  Email = 'email',
  Recovery = 'recovery',
}

export enum ActivityAction {
  LoggedIn = 'account.logged_in',
  ProfileUpdated = 'account.profile_updated',
  PasswordChanged = 'account.password_changed',
  MfaEnabled = 'account.mfa_enabled',
  MfaDisabled = 'account.mfa_disabled',
  MfaRecoveryUsed = 'account.mfa_recovery_used',
  MfaRecoveryRegenerated = 'account.mfa_recovery_regenerated',
  AccountExported = 'account.exported',
  CompanyCreated = 'company.created',
  CompanyUpdated = 'company.updated',
  CompanyAnafRefreshed = 'company.anaf_refreshed',
  CompanyLogoChanged = 'company.logo_changed',
  CompanyExported = 'company.exported',
  CompanyDeleted = 'company.deleted',
  CompaniesPurged = 'company.purged',
  InvoiceIssued = 'invoice.issued',
  InvoiceStorno = 'invoice.storno',
  InvoiceSent = 'invoice.sent',
  InvoiceStored = 'invoice.stored',
  EfacturaUploaded = 'efactura.uploaded',
  EfacturaStatusChecked = 'efactura.status_checked',
  EfacturaDownloaded = 'efactura.downloaded',
  EfacturaMessagesLoaded = 'efactura.messages_loaded',
  EfacturaValidated = 'efactura.validated',
  EfacturaTransformed = 'efactura.transformed',
  EfacturaArchiveImported = 'efactura.archive_imported',
  EfacturaArchiveEmailed = 'efactura.archive_emailed',
  EfacturaArchiveSyncFailed = 'efactura.archive_sync_failed',
  SpvImported = 'spv.imported',
  SpvDocumentSaved = 'spv.document_saved',
  CertificateConnected = 'certificate.connected',
  CertificateRenamed = 'certificate.renamed',
  CertificateRemoved = 'certificate.removed',
  CertificateTested = 'certificate.tested',
  AuthorizationLinkCreated = 'authorization_link.created',
  NotificationSettingsUpdated = 'account.notification_settings_updated',
  CompanyFiscalProfileUpdated = 'company.fiscal_profile_updated',
  FiscalObligationCompleted = 'fiscal_calendar.obligation_completed',
  FiscalObligationReopened = 'fiscal_calendar.obligation_reopened',
  FiscalNotificationSent = 'fiscal_calendar.notification_sent',
  FiscalNotificationFailed = 'fiscal_calendar.notification_failed',
}

export enum IncomeTaxRegime {
  Micro = 'micro',
  Profit = 'profit',
  OngCult = 'ong_cult',
  IncomePfa = 'income_pfa',
  None = 'none',
}

export enum VatFilingPeriod {
  Monthly = 'monthly',
  Quarterly = 'quarterly',
  Semiannual = 'semiannual',
  Annual = 'annual',
  None = 'none',
}

export enum PayrollPeriod {
  Monthly = 'monthly',
  Quarterly = 'quarterly',
  None = 'none',
}

export enum FiscalObligationRecurrence {
  Monthly = 'monthly',
  Quarterly = 'quarterly',
  Semiannual = 'semiannual',
  Annual = 'annual',
}

export enum FiscalMatchStatus {
  Pending = 'pending',
  Completed = 'completed',
}

export enum FiscalProfileSource {
  Confirmed = 'confirmed',
  Estimated = 'estimated',
}

export enum SnsSubscriptionStatus {
  NotSubscribed = 'not_subscribed',
  PendingConfirmation = 'pending_confirmation',
  Confirmed = 'confirmed',
}

export enum FiscalNotificationChannel {
  SnsEmail = 'sns_email',
  ClientEmail = 'client_email',
}

export enum FiscalDeliveryStatus {
  Sending = 'sending',
  Sent = 'sent',
  Failed = 'failed',
}

export enum FiscalObligationCode {
  D100Quarterly = 'D100_QUARTERLY',
  D101Annual = 'D101_ANNUAL',
  D101OngAnnual = 'D101_ONG_ANNUAL',
  D112Monthly = 'D112_MONTHLY',
  D112Quarterly = 'D112_QUARTERLY',
  D300Monthly = 'D300_MONTHLY',
  D300Quarterly = 'D300_QUARTERLY',
  D300Semiannual = 'D300_SEMIANNUAL',
  D300Annual = 'D300_ANNUAL',
  D301Monthly = 'D301_MONTHLY',
  D311CancelledVat = 'D311_CANCELLED_VAT',
  D390Vies = 'D390_VIES',
  D394Monthly = 'D394_MONTHLY',
  D394Quarterly = 'D394_QUARTERLY',
  D398Oss = 'D398_OSS',
  D406SaftMonthly = 'D406_SAFT_MONTHLY',
  D406SaftQuarterly = 'D406_SAFT_QUARTERLY',
  F094Turnover = 'F094_TURNOVER',
  F097TvaIncasare = 'F097_TVA_INCASARE',
  F087Agric = 'F087_AGRIC',
  F089Energy = 'F089_ENERGY',
  AccizeMonthly = 'ACCIZE_MONTHLY',
}

export enum LlmProvider {
  Gemini = 'gemini',
}

export enum LawAdvisorStreamEvent {
  Chunk = 'chunk',
  Done = 'done',
  Error = 'error',
}

export enum LawAdvisorMessageRole {
  User = 'user',
  Advisor = 'advisor',
}
