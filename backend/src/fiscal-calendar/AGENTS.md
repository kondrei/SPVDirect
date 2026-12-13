# fiscal-calendar: Calendarul obligațiilor fiscale ANAF & Notificări (AWS SNS + Email client)

## Scope & Data Model
- **Rule catalog + overrides:** Statutory ANAF calendar rules live in `dto/fiscal-calendar.constants.ts` (`FISCAL_OBLIGATION_CATALOG`) and compute deadlines in `Europe/Bucharest` adjusted for Romanian public holidays and weekends (`helpers/romanian-holidays.ts`; `D398_OSS` keeps `shiftToNextWorkingDay: false`).
- **ANAF HTML verification (`AnafCalendarSyncService`):** Monthly job (`FISCAL_CALENDAR_SYNC_ENABLED`) checks `static.anaf.ro/.../Calendar/Calendar_obligatii_fiscale_<year>.htm` (with `2026 -> 2025` fallback for ANAF's 2026 file path) and stores verified date overrides in `fiscal_calendar_overrides`.
- **ANAF public CUI enrichment (`AnafFiscalEnrichmentService`):** Queries `RegAgric`, `RegCult` (`statusRegAgric`/`statusRegCult === true` only — ANAF includes non-members in `found[]` with `false`) and `bilant` (`I20` employees, `I13` turnover, fallback `year - 1 -> year - 2`) with 1 req/s rate spacing and `trackApiCall()`.
- **Hybrid confirmation gate:** `company_fiscal_profiles` stores ANAF-inferred defaults and accountant-confirmed fields (`profileConfirmedAt`). Scheduled notifications include companies with `profileConfirmedAt !== null`, or all live non-inactive companies when `accountant_notification_settings.auto_notify_unconfirmed_companies === true`.

## Notifications & Privacy
- **Tier 1 (Accountant Digest via AWS SNS):** One shared SNS Standard Topic (`@aws-sdk/client-sns` via `SnsNotificationService`). Each accountant subscribes with `Protocol: 'email'` and `FilterPolicy: { accountantId: [String(id)] }`. Each reminder window sends **1 grouped message** per accountant (`company_id IS NULL` idempotency row).
- **Tier 2 (Selected Client Emails via `MailService`):** Opt-in per company (`notify_client_by_email`, requires `Company.email`). Sends strictly that company's upcoming deadlines with `replyTo: accountant.email`.
- `snsSubscriptionArn` stays excluded from HTTP responses and account ZIP exports and is redacted in logs (`REDACTED_LOG_KEYS`). Deletion clears & best-effort unsubscribes SNS subscriptions; company purge deletes profiles, completions, and delivery rows.
