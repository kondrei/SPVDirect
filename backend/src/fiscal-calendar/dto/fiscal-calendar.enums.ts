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

export enum FiscalObligationRecurrence {
  Monthly = 'monthly',
  Quarterly = 'quarterly',
  Semiannual = 'semiannual',
  Annual = 'annual',
}

export enum FiscalDeadlineRuleKind {
  DayOfMonth = 'day_of_month',
  LastDayOfMonth = 'last_day_of_month',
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

export enum FiscalMatchStatus {
  Pending = 'pending',
  Completed = 'completed',
}

export enum FiscalProfileSource {
  Confirmed = 'confirmed',
  Estimated = 'estimated',
}
