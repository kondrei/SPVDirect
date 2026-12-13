# Fiscal Calendar & Portfolio Notifications over AWS SNS Standard Topic (Email) + Client Email Reminders

Romanian accountants file monthly, quarterly, semiannual, and annual tax declarations (`D100`, `D101`, `D112`, `D300`, `D301`, `D311`, `D390 VIES`, `D394`, `D398 OSS`, `D406 SAF-T`, `087`, `089`, `094`, `097`, excise declarations) across portfolios of dozens or hundreds of client companies. Missing a filing deadline triggers ANAF penalties and interest.

## Decision

1. **Deterministic statutory rule catalog + monthly ANAF HTML verifier (not an ANAF Calendar API).**
   ANAF publishes *Calendarul obligațiilor fiscale* only as static HTML pages (and monthly PDFs) under `static.anaf.ro/.../Calendar/Calendar_obligatii_fiscale_<year>.htm`, with no REST, SOAP, JSON, or XML API across `api.anaf.ro`, `webservicesp.anaf.ro`, `mfinante.gov.ro`, or `data.gov.ro`. SPVDirect maintains the recurring statutory rules and Romanian non-working day shifts (including Orthodox Easter calculation and keeping Formularul `398` OSS fixed on the last calendar day of the month) in `FISCAL_OBLIGATION_CATALOG`, while `AnafCalendarSyncService` (`FISCAL_CALENDAR_SYNC_ENABLED`) verifies explicit published ANAF dates monthly (supporting ANAF's `2026 -> 2025` filename quirk) and persists government extensions in `fiscal_calendar_overrides`.

2. **Hybrid 2-layer company Vector Fiscal with confirmation gate.**
   Public ANAF services (`PlatitorTvaRest/v9/tva`, `RegAgric/v2`, `RegCult/v2`, and `bilant`) plus `invoices` intra-EU VAT detection supply strong inferred defaults (including employees `I20`, turnover `I13`, cancelled VAT detection, energy CAEN, and special regimes), because `SPVWS2` `VECTOR FISCAL` rejects ANAF OAuth tokens ([ADR 0001](file:///home/antigravity/kondrei/SPVDirect/docs/adr/0001-no-spv-inbox-over-oauth.md)) and public ANAF APIs do not publish VAT/payroll filing cadence directly.
   - Confirmed profiles (`profile_confirmed_at IS NOT NULL`) always enter scheduled notifications.
   - Accountants who prefer zero per-company setup can enable `auto_notify_unconfirmed_companies = true` in `Profil` so scheduled jobs include unconfirmed companies using ANAF-inferred defaults.

3. **One shared AWS SNS Standard Topic over Email with per-accountant `FilterPolicy`, plus opt-in client SMTP emails.**
   - **Accountant digest (Tier 1):** All matched obligations across an accountant's portfolio for a reminder window (`lead_days`, e.g. 7, 3, 1 days before due date) are consolidated into **1 grouped plain-text digest** published via `@aws-sdk/client-sns` to a single shared Standard SNS Topic (`AWS_SNS_TOPIC_ARN`) with `MessageAttributes.accountantId`. Each opted-in accountant holds one `Protocol: 'email'` subscription carrying `FilterPolicy: { accountantId: [String(id)] }`.
   - **Client company reminders (Tier 2):** Opt-in per company (`notify_client_by_email`, requiring `Company.email`) via `MailService` (`MailKind.FiscalDeadlineClientReminder`, `replyTo: accountant.email`), delivering strictly that single client company's matched obligations.
   - Partial unique indexes on `fiscal_notification_deliveries` (`WHERE status IN ('sending', 'sent')`) enforce idempotency across retries and instances while allowing retries after failures.

## Considered Options

- **Web scraping static ANAF HTML as the sole runtime source:** rejected. ANAF prose varies year to year, does not tag legal regimes cleanly, and filenames change unpredictably (e.g., serving 2026 rows inside `_2025.htm`). Deterministic rules + verified overrides are predictable and testable.
- **One AWS SNS Topic per accountant:** rejected. Creating and cleaning up hundreds of AWS SNS Topics complicates IAM permissions and limits; per-subscription `FilterPolicy` on one shared Topic delivers full tenant isolation on a hobby/Free-Tier budget.
- **AWS SNS SMS or WhatsApp Business API (`@aws-sdk/client-socialmessaging` / Meta WABA):** rejected. Paid SMS per message exceeds hobby budget limits, and WhatsApp Business API requires a dedicated business phone number and Meta WABA onboarding overhead.
- **Individual per-company notifications to accountants:** rejected. A portfolio of 50 companies would flood the accountant's inbox with 50+ separate alerts per reminder day.

## Consequences

- Running `FiscalCalendarNotifyJob` requires only one pre-provisioned SNS Standard Topic (`AWS_SNS_TOPIC_ARN`), AWS credentials or an IAM instance role in production (`sns:Publish`, `sns:Subscribe`, `sns:GetSubscriptionAttributes`, `sns:SetSubscriptionAttributes`, `sns:Unsubscribe`), and `FISCAL_NOTIFICATIONS_ENABLED=true`.
- `sns_subscription_arn` is never returned to the frontend or exported in `setari-notificari.json`, is redacted in logs (`REDACTED_LOG_KEYS`), and is cleared and unsubscribed best-effort on account soft-delete and purge.
