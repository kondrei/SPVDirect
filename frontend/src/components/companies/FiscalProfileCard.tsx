import { useState, type SubmitEvent } from 'react';
import {
  IncomeTaxRegime,
  PayrollPeriod,
  VatFilingPeriod,
} from '../../api/enums';
import {
  useCompanyFiscalProfile,
  useRefreshCompanyFiscalProfile,
  useUpdateCompanyFiscalProfile,
} from '../../api/hooks/fiscalCalendar';
import type { Company, CompanyFiscalProfile } from '../../api/types';
import {
  INCOME_TAX_REGIME_LABELS,
  PAYROLL_PERIOD_LABELS,
  VAT_FILING_PERIOD_LABELS,
} from '../../common/constants';
import { plural } from '../../lib/format';
import { QueryError } from '../QueryError';
import { SelectField } from '../SelectField';
import { Alert, Badge, Button, Card, StatusBadge } from '../ui';

function FiscalProfileForm({
  company,
  profile,
  onSavedNotice,
}: Readonly<{
  company: Company;
  profile: CompanyFiscalProfile;
  onSavedNotice: (message: string | null) => void;
}>) {
  const [incomeTaxRegime, setIncomeTaxRegime] = useState(
    profile.incomeTaxRegime,
  );
  const [vatFilingPeriod, setVatFilingPeriod] = useState(
    profile.vatFilingPeriod,
  );
  const [payrollPeriod, setPayrollPeriod] = useState(profile.payrollPeriod);
  const [hasIntracommunityOps, setHasIntracommunityOps] = useState(
    profile.hasIntracommunityOps,
  );
  const [hasOss, setHasOss] = useState(profile.hasOss);
  const [hasExcise, setHasExcise] = useState(profile.hasExcise);
  const [agricSpecialRegime, setAgricSpecialRegime] = useState(
    profile.agricSpecialRegime,
  );
  const [cultRegime, setCultRegime] = useState(profile.cultRegime);
  const [notifyClientByEmail, setNotifyClientByEmail] = useState(
    profile.notifyClientByEmail,
  );

  const update = useUpdateCompanyFiscalProfile(company.id);
  const refreshAnaf = useRefreshCompanyFiscalProfile(company.id);
  const missingCompanyEmail = !company.email?.trim();

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    onSavedNotice(null);
    update.mutate(
      {
        incomeTaxRegime,
        vatFilingPeriod,
        payrollPeriod,
        hasIntracommunityOps,
        hasOss,
        hasExcise,
        agricSpecialRegime,
        cultRegime,
        notifyClientByEmail: missingCompanyEmail ? false : notifyClientByEmail,
        confirm: true,
      },
      {
        onSuccess: () => {
          onSavedNotice('Vectorul fiscal a fost confirmat și salvat.');
        },
      },
    );
  };

  return (
    <form className="stack" onSubmit={submit}>
      <div className="spv-row">
        <StatusBadge
          status={
            profile.profileConfirmedAt ? 'fiscalConfirmed' : 'fiscalEstimated'
          }
        />
        {profile.vatOnCollection ? (
          <Badge tone="brand">TVA la încasare</Badge>
        ) : null}
        {profile.agricSpecialRegime ? (
          <Badge tone="neutral">RegAgric ANAF</Badge>
        ) : null}
        {profile.cultRegime ? (
          <Badge tone="neutral">RegCult ANAF</Badge>
        ) : null}
        {profile.bilantEmployeesHint === null ? null : (
          <Badge tone="neutral">
            Bilanț ANAF:{' '}
            {plural(profile.bilantEmployeesHint, 'salariat', 'salariați')}
          </Badge>
        )}
      </div>

      {update.isError ? (
        <Alert tone="danger" title="Salvarea vectorului fiscal a eșuat.">
          {update.error.message}
        </Alert>
      ) : null}
      {refreshAnaf.isError ? (
        <Alert tone="danger" title="Actualizarea din ANAF a eșuat.">
          {refreshAnaf.error.message}
        </Alert>
      ) : null}

      <div className="form-row">
        <SelectField
          label="Regim impozit"
          value={incomeTaxRegime}
          onChange={(e) => setIncomeTaxRegime(e.target.value as IncomeTaxRegime)}
        >
          {Object.values(IncomeTaxRegime).map((value) => (
            <option key={value} value={value}>
              {INCOME_TAX_REGIME_LABELS[value]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Perioadă TVA (D300 / D394)"
          value={vatFilingPeriod}
          onChange={(e) => setVatFilingPeriod(e.target.value as VatFilingPeriod)}
        >
          {Object.values(VatFilingPeriod).map((value) => (
            <option key={value} value={value}>
              {VAT_FILING_PERIOD_LABELS[value]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Salarizare (D112)"
          value={payrollPeriod}
          onChange={(e) => setPayrollPeriod(e.target.value as PayrollPeriod)}
        >
          {Object.values(PayrollPeriod).map((value) => (
            <option key={value} value={value}>
              {PAYROLL_PERIOD_LABELS[value]}
            </option>
          ))}
        </SelectField>
      </div>

      <div className="stack-sm">
        <label className="check fiscal-check-option">
          <input
            type="checkbox"
            checked={hasIntracommunityOps}
            onChange={(e) => setHasIntracommunityOps(e.target.checked)}
          />
          <span>Operațiuni intracomunitare (D390 VIES / D301)</span>
        </label>
        <label className="check fiscal-check-option">
          <input
            type="checkbox"
            checked={hasOss}
            onChange={(e) => setHasOss(e.target.checked)}
          />
          <span>Regim One Stop Shop (Formularul 398)</span>
        </label>
        <label className="check fiscal-check-option">
          <input
            type="checkbox"
            checked={hasExcise}
            onChange={(e) => setHasExcise(e.target.checked)}
          />
          <span>Plătitor de accize (declarații lunare)</span>
        </label>
        <label className="check fiscal-check-option">
          <input
            type="checkbox"
            checked={agricSpecialRegime}
            onChange={(e) => setAgricSpecialRegime(e.target.checked)}
          />
          <span>Regim special agricultori (Formularul 087)</span>
        </label>
        <label className="check fiscal-check-option">
          <input
            type="checkbox"
            checked={cultRegime}
            onChange={(e) => setCultRegime(e.target.checked)}
          />
          <span>Unitate de cult / organizație nonprofit (D101 ONG)</span>
        </label>
      </div>

      <hr className="separator" />

      <div className="stack-sm">
        <label className="check fiscal-check-option">
          <input
            type="checkbox"
            checked={notifyClientByEmail}
            disabled={missingCompanyEmail && !notifyClientByEmail}
            onChange={(e) => setNotifyClientByEmail(e.target.checked)}
          />
          <span>Trimite memento pe email și clientului</span>
        </label>
        {missingCompanyEmail ? (
          <p className="small muted">
            Adăugați adresa de email a firmei în „Date pentru facturi” pentru a
            putea trimite alerte clientului.
          </p>
        ) : (
          <p className="small muted">
            Clientul va primi un email separat la {company.email} doar cu
            obligațiile acestei firme.
          </p>
        )}
      </div>

      <div className="spv-row">
        <Button
          type="submit"
          variant="primary"
          loading={update.isPending}
          icon="check"
        >
          Confirmă vectorul fiscal
        </Button>
        <Button
          type="button"
          variant="secondary"
          icon="refresh"
          loading={refreshAnaf.isPending}
          onClick={() => {
            onSavedNotice(null);
            refreshAnaf.mutate(undefined, {
              onSuccess: () => {
                onSavedNotice(
                  'Datele publice ANAF (RegAgric, RegCult, bilanț) au fost actualizate.',
                );
              },
            });
          }}
        >
          Actualizează din ANAF
        </Button>
      </div>
    </form>
  );
}

export function FiscalProfileCard({ company }: Readonly<{ company: Company }>) {
  const profile = useCompanyFiscalProfile(company.id);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  let cardBody = (
    <div className="muted">Se încarcă vectorul fiscal…</div>
  );
  if (profile.isError) {
    cardBody = (
      <QueryError error={profile.error} retry={() => profile.refetch()} />
    );
  } else if (profile.data) {
    cardBody = (
      <div className="stack">
        {savedNotice ? <Alert tone="success" title={savedNotice} /> : null}
        <FiscalProfileForm
          key={`${profile.data.updatedAt ?? 'init'}-${profile.data.anafEnrichedAt ?? 'raw'}`}
          company={company}
          profile={profile.data}
          onSavedNotice={setSavedNotice}
        />
      </div>
    );
  }

  return <Card title="Vector fiscal și notificări client">{cardBody}</Card>;
}
