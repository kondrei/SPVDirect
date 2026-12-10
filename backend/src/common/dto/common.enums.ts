export enum PostgresErrorCode {
  UniqueViolation = '23505',
  ForeignKeyViolation = '23503',
}

export enum MailKind {
  AdminApproval = 'admin-approval',
  ApprovalNotice = 'approval-notice',
  Invoice = 'invoice',
  EfacturaArchive = 'efactura-archive',
  MfaChanged = 'mfa-changed',
  MfaCode = 'mfa-code',
  FiscalDeadlineClientReminder = 'fiscal-deadline-client-reminder',
}

export enum SnsSubscriptionStatus {
  NotSubscribed = 'not_subscribed',
  PendingConfirmation = 'pending_confirmation',
  Confirmed = 'confirmed',
}

export enum SnsAwsError {
  NotFound = 'NotFoundException',
  InvalidParameter = 'InvalidParameterException',
}

export enum SnsOperation {
  Subscribe = 'Subscribe',
  GetSubscriptionAttributes = 'GetSubscriptionAttributes',
  SetSubscriptionAttributes = 'SetSubscriptionAttributes',
  Unsubscribe = 'Unsubscribe',
  Publish = 'Publish',
}

export enum SnsBooleanAttr {
  False = 'false',
}
