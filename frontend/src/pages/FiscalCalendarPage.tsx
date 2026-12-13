import { useState, type SubmitEvent } from 'react';
import { Link } from 'react-router';
import {
  FiscalMatchStatus,
  FiscalProfileSource,
} from '../api/enums';
import { useCompanies } from '../api/hooks/companies';
import {
  useBulkUpdateFiscalProfiles,
  useCompleteFiscalObligation,
  useFiscalCalendar,
  useUncompleteFiscalObligation,
} from '../api/hooks/fiscalCalendar';
import {
  FISCAL_CALENDAR_PAGE_SIZE,
  MAX_BULK_PROFILES,
  RECURRENCE_LABELS,
} from '../common/constants';
import { EmptyState } from '../components/EmptyState';
import { PageHead } from '../components/PageHead';
import { QueryError } from '../components/QueryError';
import { SelectField } from '../components/SelectField';
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  StatusBadge,
  TextField,
} from '../components/ui';
import { useAppPath } from '../hooks/useAppPath';
import { formatCui, formatDate, plural, pluralFirme } from '../lib/format';

export function FiscalCalendarPage() {
  const appPath = useAppPath();
  const [page, setPage] = useState(1);
  const [companyIdFilter, setCompanyIdFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<FiscalMatchStatus | ''>('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [bulkSuccess, setBulkSuccess] = useState<number | null>(null);

  const selectedCompanyId = companyIdFilter
    ? Number(companyIdFilter)
    : undefined;
  const selectedStatus = statusFilter || undefined;

  const companies = useCompanies();
  const calendar = useFiscalCalendar({
    page,
    limit: FISCAL_CALENDAR_PAGE_SIZE,
    companyId: selectedCompanyId,
    status: selectedStatus,
    search: appliedSearch || undefined,
  });
  const complete = useCompleteFiscalObligation();
  const uncomplete = useUncompleteFiscalObligation();
  const bulkConfirm = useBulkUpdateFiscalProfiles();

  const companyList = companies.data ?? [];
  const activeIds = companyList
    .filter((c) => c.inactive !== true)
    .map((c) => c.id);

  const submitSearch = (e: SubmitEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
    setPage(1);
  };

  const handleBulkConfirm = async () => {
    if (!activeIds.length) return;
    setBulkSuccess(null);
    let totalConfirmed = 0;
    for (let i = 0; i < activeIds.length; i += MAX_BULK_PROFILES) {
      const batch = activeIds.slice(i, i + MAX_BULK_PROFILES);
      const res = await bulkConfirm.mutateAsync({
        companyIds: batch,
        confirm: true,
      });
      totalConfirmed += res.count;
    }
    setBulkSuccess(totalConfirmed);
  };

  const toggleError = complete.error ?? uncomplete.error;
  const total = calendar.data?.total ?? 0;
  const lastPage = Math.max(1, calendar.data?.totalPages ?? 1);
  const currentPage = calendar.data?.page ?? page;

  return (
    <>
      <PageHead
        title="Calendar fiscal ANAF"
        context="Termenele fiscale pentru următoarele 12 luni, calculate pe baza vectorului fiscal al firmelor și verificate cu calendarul ANAF."
        actions={
          <ButtonLink to={appPath('/profile')} variant="secondary" icon="bell">
            Setări notificări AWS SNS
          </ButtonLink>
        }
      />

      <Card title="Filtrare portofoliu">
        <div className="fiscal-filters">
          <form className="form-row" onSubmit={submitSearch}>
            <SelectField
              label="Firmă"
              value={companyIdFilter}
              onChange={(e) => {
                setCompanyIdFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Toate firmele din portofoliu</option>
              {companyList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({formatCui(c.cui)})
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Stare obligație"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as FiscalMatchStatus | '');
                setPage(1);
              }}
            >
              <option value="">Toate</option>
              <option value={FiscalMatchStatus.Pending}>Neîndeplinite</option>
              <option value={FiscalMatchStatus.Completed}>Depuse</option>
            </SelectField>
            <TextField
              label="Caută"
              type="search"
              placeholder="Formular, denumire, firmă sau CUI"
              value={searchInput}
              onChange={(e) => {
                const next = e.target.value;
                setSearchInput(next);
                if (!next.trim() && appliedSearch) {
                  setAppliedSearch('');
                  setPage(1);
                }
              }}
            />
            <Button type="submit" icon="search">
              Caută
            </Button>
          </form>
          {companies.isError ? (
            <QueryError
              error={companies.error}
              retry={() => companies.refetch()}
            />
          ) : null}
        </div>
      </Card>

      {bulkSuccess === null ? null : (
        <Alert tone="success" title="Vectorul fiscal a fost confirmat.">
          {bulkSuccess === 1
            ? '1 firmă a fost confirmată pentru notificările programate.'
            : `${pluralFirme(bulkSuccess)} au fost confirmate pentru notificările programate.`}
        </Alert>
      )}

      {bulkConfirm.isError ? (
        <Alert tone="danger" title="Confirmarea în masă a eșuat.">
          {bulkConfirm.error.message}
        </Alert>
      ) : null}

      {toggleError ? (
        <Alert
          tone="danger"
          title="Starea obligației nu a putut fi actualizată."
        >
          {toggleError.message}
        </Alert>
      ) : null}

      {calendar.isPending ? (
        <div className="loading">Se încarcă termenele fiscale…</div>
      ) : null}
      {calendar.isError ? (
        <QueryError
          error={calendar.error}
          retry={() => calendar.refetch()}
        />
      ) : null}
      {!calendar.isPending && !calendar.isError && calendar.data && (
        <>
          {calendar.data.unconfirmedCompanies > 0 &&
          !calendar.data.autoNotifyUnconfirmedCompanies ? (
            <Alert
              tone="warning"
              title={
                calendar.data.unconfirmedCompanies === 1
                  ? '1 firmă are vector fiscal estimat automat.'
                  : `${pluralFirme(calendar.data.unconfirmedCompanies)} au vector fiscal estimat automat.`
              }
              action={
                <div className="spv-row">
                  <Button
                    size="sm"
                    variant="primary"
                    loading={bulkConfirm.isPending}
                    disabled={companies.isPending || activeIds.length === 0}
                    onClick={() => {
                      void handleBulkConfirm();
                    }}
                  >
                    Confirmă în masă
                  </Button>
                  <ButtonLink
                    size="sm"
                    variant="secondary"
                    to={appPath('/profile')}
                  >
                    Notifică automat fără confirmare
                  </ButtonLink>
                </div>
              }
            >
              Firmele neconfirmate sunt afișate în calendar, dar nu intră în
              alertele automate până la confirmare sau activarea modului automat
              din Profil.
            </Alert>
          ) : null}

          {calendar.data.deadlines.length === 0 ? (
            <Card>
              <EmptyState
                icon="calendar"
                title="Nicio obligație fiscală pentru filtrele selectate."
              >
                Încercați alt termen de căutare sau schimbați filtrele de firmă
                și stare.
              </EmptyState>
            </Card>
          ) : (
            <div className="stack">
              {calendar.data.deadlines.map((deadline) => (
                <Card
                  key={`${deadline.obligationCode}-${deadline.dueDate}`}
                  title={`${formatDate(deadline.dueDate)} — ${deadline.formCode}`}
                  actions={
                    <>
                      <Badge tone="neutral">
                        {RECURRENCE_LABELS[deadline.recurrence]}
                      </Badge>
                      {deadline.pendingCount > 0 ? (
                        <StatusBadge status="fiscalPending">
                          {plural(
                            deadline.pendingCount,
                            'neîndeplinită',
                            'neîndeplinite',
                          )}
                        </StatusBadge>
                      ) : (
                        <StatusBadge status="fiscalCompleted">
                          Toate depuse
                        </StatusBadge>
                      )}
                    </>
                  }
                >
                  <div className="stack">
                    <div>
                      <p className="strong">{deadline.title}</p>
                      <p className="small muted">
                        {deadline.taxpayerCategory} · {deadline.legalBasis}
                        {deadline.overriddenByAnaf
                          ? ' · Termen preluat din calendarul oficial ANAF'
                          : ''}
                      </p>
                    </div>

                    {deadline.companies.length === 0 ? (
                      <p className="small muted">
                        Nicio firmă din portofoliu nu are această obligație în
                        intervalul selectat.
                      </p>
                    ) : (
                      <ul className="fiscal-company-list">
                        {deadline.companies.map((match) => {
                          const busy =
                            complete.isPending || uncomplete.isPending;
                          const label = match.completed
                            ? `Marchează neîndeplinită ${deadline.formCode} pentru ${match.companyName}`
                            : `Marchează depusă ${deadline.formCode} pentru ${match.companyName}`;
                          return (
                            <li
                              key={match.companyId}
                              className="fiscal-company-row"
                            >
                              <div className="fiscal-company-main">
                                <label className="check fiscal-check-target">
                                  <input
                                    type="checkbox"
                                    checked={match.completed}
                                    disabled={busy}
                                    aria-label={label}
                                    onChange={() => {
                                      complete.reset();
                                      uncomplete.reset();
                                      const payload = {
                                        obligationCode: deadline.obligationCode,
                                        dueDate: deadline.dueDate,
                                        companyId: match.companyId,
                                      };
                                      if (match.completed) {
                                        uncomplete.mutate(payload);
                                      } else {
                                        complete.mutate(payload);
                                      }
                                    }}
                                  />
                                </label>
                                <Link
                                  className="row-link"
                                  to={appPath(`/companies/${match.companyId}`)}
                                >
                                  {match.companyName}
                                </Link>
                                <span className="mono small muted">
                                  {formatCui(match.cui)}
                                </span>
                              </div>
                              <div className="spv-row">
                                <StatusBadge
                                  status={
                                    match.source ===
                                    FiscalProfileSource.Confirmed
                                      ? 'fiscalConfirmed'
                                      : 'fiscalEstimated'
                                  }
                                />
                                {match.notifyClientByEmail ? (
                                  <StatusBadge status="clientEmailActive" />
                                ) : null}
                                <StatusBadge
                                  status={
                                    match.completed
                                      ? 'fiscalCompleted'
                                      : 'fiscalPending'
                                  }
                                />
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}

          {total > 0 ? (
            <div className="spv-row">
              <Button
                size="sm"
                disabled={currentPage <= 1}
                onClick={() => setPage(Math.max(1, currentPage - 1))}
              >
                Anterioare
              </Button>
              <span className="muted">
                Pagina {currentPage} din {lastPage} ·{' '}
                {plural(total, 'termen', 'termene')}
              </span>
              <Button
                size="sm"
                disabled={currentPage >= lastPage}
                onClick={() => setPage(currentPage + 1)}
              >
                Următoarele
              </Button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
