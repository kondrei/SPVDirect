import { useState, type SubmitEvent } from 'react';
import {
  FiscalDeliveryStatus,
  SnsSubscriptionStatus,
} from '../../api/enums';
import {
  useNotificationSettings,
  useResendSnsConfirmation,
  useSendTestFiscalNotification,
  useUpdateNotificationSettings,
} from '../../api/hooks/fiscalCalendar';
import type { NotificationSettingsView } from '../../api/types';
import {
  DELIVERY_CHANNEL_LABELS,
  LEAD_DAY_OPTIONS,
} from '../../common/constants';
import { formatDate } from '../../lib/format';
import { QueryError } from '../../components/QueryError';
import { Alert, Button, Card, StatusBadge, type Status } from '../../components/ui';

function snsStatusBadgeKey(enabled: boolean, status: SnsSubscriptionStatus) {
  if (!enabled || status === SnsSubscriptionStatus.NotSubscribed) {
    return 'snsInactive';
  }
  if (status === SnsSubscriptionStatus.Confirmed) return 'snsConfirmed';
  return 'snsPending';
}

function deliveryStatusBadgeKey(
  status: FiscalDeliveryStatus,
): Extract<Status, 'deliverySending' | 'deliverySent' | 'deliveryFailed'> {
  if (status === FiscalDeliveryStatus.Sent) return 'deliverySent';
  if (status === FiscalDeliveryStatus.Failed) return 'deliveryFailed';
  return 'deliverySending';
}

function NotificationSettingsForm({
  settings,
  onFeedback,
}: Readonly<{
  settings: NotificationSettingsView;
  onFeedback: (message: string | null) => void;
}>) {
  const [snsEmailEnabled, setSnsEmailEnabled] = useState(
    settings.snsEmailEnabled,
  );
  const [autoNotifyUnconfirmed, setAutoNotifyUnconfirmed] = useState(
    settings.autoNotifyUnconfirmedCompanies,
  );
  const [leadDays, setLeadDays] = useState<number[]>(settings.leadDays);
  const [leadError, setLeadError] = useState<string | null>(null);

  const update = useUpdateNotificationSettings();
  const resend = useResendSnsConfirmation();
  const sendTest = useSendTestFiscalNotification();

  const toggleLeadDay = (days: number) => {
    setLeadError(null);
    setLeadDays((prev) =>
      prev.includes(days)
        ? prev.filter((d) => d !== days)
        : [...prev, days].sort((a, b) => b - a),
    );
  };

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    onFeedback(null);
    if (leadDays.length === 0) {
      setLeadError('Selectați cel puțin o zi de avertizare.');
      return;
    }
    setLeadError(null);
    update.mutate(
      {
        snsEmailEnabled: settings.snsConfigured ? snsEmailEnabled : undefined,
        autoNotifyUnconfirmedCompanies: autoNotifyUnconfirmed,
        leadDays,
      },
      {
        onSuccess: (updated) => {
          onFeedback(
            updated.snsStatus === SnsSubscriptionStatus.PendingConfirmation
              ? 'Setările au fost salvate. Verificați emailul pentru linkul de confirmare AWS SNS.'
              : 'Preferințele de notificare au fost salvate.',
          );
        },
      },
    );
  };

  return (
    <div className="stack">
      {settings.snsConfigured ? null : (
        <Alert
          tone="info"
          title="Serviciul AWS SNS este dezactivat în configurația serverului."
        >
          Puteți salva preferințele și modul automat, iar abonarea pe email va
          fi disponibilă după configurarea serviciului AWS SNS pe server.
        </Alert>
      )}

      <div className="spv-row">
        <span className="small muted">
          Stare abonament SNS ({settings.accountantEmail}):
        </span>
        <StatusBadge
          status={snsStatusBadgeKey(settings.snsEmailEnabled, settings.snsStatus)}
        />
        {settings.snsStatus === SnsSubscriptionStatus.PendingConfirmation ? (
          <Button
            size="sm"
            variant="secondary"
            loading={resend.isPending}
            onClick={() => {
              onFeedback(null);
              resend.mutate(undefined, {
                onSuccess: () =>
                  onFeedback('Emailul de confirmare AWS SNS a fost retrimis.'),
              });
            }}
          >
            Retrimite confirmarea
          </Button>
        ) : null}
      </div>

      {update.isError ? (
        <Alert tone="danger" title="Actualizarea setărilor a eșuat.">
          {update.error.message}
        </Alert>
      ) : null}
      {resend.isError ? (
        <Alert tone="danger" title="Retrimiterea confirmării a eșuat.">
          {resend.error.message}
        </Alert>
      ) : null}
      {sendTest.isError ? (
        <Alert tone="danger" title="Trimiterea notificării de test a eșuat.">
          {sendTest.error.message}
        </Alert>
      ) : null}

      <form className="stack" onSubmit={submit}>
        <label className="check fiscal-check-option">
          <input
            type="checkbox"
            checked={snsEmailEnabled}
            disabled={!settings.snsConfigured}
            onChange={(e) => setSnsEmailEnabled(e.target.checked)}
          />
          <span>
            Notificări grupate pe email prin Amazon SNS (1 rezumat zilnic pentru
            tot portofoliul)
          </span>
        </label>

        <label className="check fiscal-check-option">
          <input
            type="checkbox"
            checked={autoNotifyUnconfirmed}
            onChange={(e) => setAutoNotifyUnconfirmed(e.target.checked)}
          />
          <span>
            Trimite notificări automat și pentru firmele cu vector fiscal
            estimat din datele ANAF (fără confirmare manuală)
          </span>
        </label>

        <fieldset className="mfa-methods">
          <legend className="small strong">
            Zile de avertizare înainte de termen:
          </legend>
          {LEAD_DAY_OPTIONS.map((option) => (
            <label key={option.days} className="check fiscal-check-option">
              <input
                type="checkbox"
                checked={leadDays.includes(option.days)}
                onChange={() => toggleLeadDay(option.days)}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </fieldset>

        {leadError ? (
          <Alert tone="danger" title="Validare zile de avertizare">
            {leadError}
          </Alert>
        ) : null}

        <div className="spv-row">
          <Button type="submit" variant="primary" loading={update.isPending}>
            Salvează setările
          </Button>
          <Button
            type="button"
            variant="secondary"
            icon="bell"
            loading={sendTest.isPending}
            disabled={
              !settings.snsConfigured ||
              settings.snsStatus !== SnsSubscriptionStatus.Confirmed
            }
            onClick={() => {
              onFeedback(null);
              sendTest.mutate(undefined, {
                onSuccess: () =>
                  onFeedback(
                    'Notificarea de test a fost publicată în topicul AWS SNS.',
                  ),
              });
            }}
          >
            Trimite notificare de test
          </Button>
        </div>
      </form>

      {settings.recentDeliveries.length > 0 ? (
        <div className="stack-sm">
          <hr className="separator" />
          <p className="small strong">Notificări recente trimise</p>
          <ul className="fiscal-company-list small">
            {settings.recentDeliveries.slice(0, 5).map((d) => (
              <li key={d.id} className="fiscal-company-row">
                <div className="fiscal-deadline-info">
                  <span>
                    {formatDate(d.dueDate)} ·{' '}
                    {DELIVERY_CHANNEL_LABELS[d.channel]}
                    {d.companyName ? ` (${d.companyName})` : ''}
                  </span>
                  {d.status === FiscalDeliveryStatus.Failed && d.error ? (
                    <div className="small muted">{d.error}</div>
                  ) : null}
                </div>
                <StatusBadge status={deliveryStatusBadgeKey(d.status)} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function NotificationSettingsCard() {
  const settings = useNotificationSettings();
  const [feedback, setFeedback] = useState<string | null>(null);

  let cardBody = (
    <div className="muted">Se încarcă setările de notificare…</div>
  );
  if (settings.isError) {
    cardBody = (
      <QueryError error={settings.error} retry={() => settings.refetch()} />
    );
  } else if (settings.data) {
    cardBody = (
      <div className="stack">
        {feedback ? <Alert tone="success" title={feedback} /> : null}
        <NotificationSettingsForm
          key={`${settings.data.updatedAt ?? 'init'}-${settings.data.snsStatus}`}
          settings={settings.data}
          onFeedback={setFeedback}
        />
      </div>
    );
  }

  return (
    <Card title="Notificări termene fiscale (AWS SNS)">{cardBody}</Card>
  );
}
