import { SnsSubscriptionStatus } from '../api/enums';
import { useUpcomingFiscalDeadlines } from '../api/hooks/fiscalCalendar';
import { useAppPath } from '../hooks/useAppPath';
import { formatDate, pluralFirme } from '../lib/format';
import { QueryError } from './QueryError';
import { ButtonLink, Card, StatusBadge } from './ui';

function snsBadgeStatus(enabled: boolean, status: SnsSubscriptionStatus) {
  if (!enabled || status === SnsSubscriptionStatus.NotSubscribed) {
    return 'snsInactive';
  }
  return status === SnsSubscriptionStatus.Confirmed
    ? 'snsConfirmed'
    : 'snsPending';
}

export function UpcomingFiscalDeadlinesCard() {
  const appPath = useAppPath();
  const upcoming = useUpcomingFiscalDeadlines(7);

  let cardContent = (
    <div className="muted">Se verifică termenele fiscale…</div>
  );
  if (upcoming.isError) {
    cardContent = (
      <QueryError error={upcoming.error} retry={() => upcoming.refetch()} />
    );
  } else if (upcoming.data) {
    cardContent = (
      <div className="stack-sm">
        <div className="spv-row">
          <StatusBadge
            status={snsBadgeStatus(
              upcoming.data.snsEmailEnabled,
              upcoming.data.snsStatus,
            )}
          />
          {upcoming.data.unconfirmedCompanies > 0 &&
          !upcoming.data.autoNotifyUnconfirmedCompanies ? (
            <StatusBadge status="fiscalEstimated">
              {upcoming.data.unconfirmedCompanies === 1
                ? '1 firmă neconfirmată'
                : `${pluralFirme(upcoming.data.unconfirmedCompanies)} neconfirmate`}
            </StatusBadge>
          ) : null}
        </div>

        {upcoming.data.deadlines.length === 0 ? (
          <p className="muted">
            Nu există obligații fiscale scadente în următoarele 7 zile.
          </p>
        ) : (
          <ul className="fiscal-company-list">
            {upcoming.data.deadlines.slice(0, 5).map((item) => (
              <li
                key={`${item.obligationCode}-${item.dueDate}`}
                className="cert-row"
              >
                <div className="fiscal-deadline-info">
                  <span className="strong">{item.formCode}</span> ·{' '}
                  {formatDate(item.dueDate)}
                  <div className="small muted">{item.title}</div>
                </div>
                <StatusBadge status="fiscalPending">
                  {pluralFirme(item.pendingCount)}
                </StatusBadge>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <Card
      title="Termene fiscale în următoarele 7 zile"
      actions={
        <ButtonLink size="sm" variant="ghost" to={appPath('/calendar')}>
          Calendar fiscal
        </ButtonLink>
      }
    >
      {cardContent}
    </Card>
  );
}
