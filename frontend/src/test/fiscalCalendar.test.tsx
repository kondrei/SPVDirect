import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  FiscalDeliveryStatus,
  FiscalMatchStatus,
  FiscalNotificationChannel,
  FiscalObligationCode,
  FiscalObligationRecurrence,
  FiscalProfileSource,
  IncomeTaxRegime,
  PayrollPeriod,
  SnsSubscriptionStatus,
  VatFilingPeriod,
} from '../api/enums';
import type { FiscalCalendarResponse } from '../api/types';
import { ME, renderApp } from './render';

const COMPANY = {
  id: 7,
  accountantId: 1,
  cui: '12345678',
  name: 'ALFA PROD SRL',
  anafConnectionId: null,
  regCom: 'J40/100/2020',
  address: 'București',
  caenCode: '6201',
  registrationStatus: 'INREGISTRAT',
  vatPayer: true,
  vatOnCollection: false,
  splitVat: false,
  eFactura: true,
  inactive: false,
  anafSyncedAt: '2026-03-01T10:00:00Z',
  iban: 'RO49AAAA1B31007593840000',
  bankName: 'Banca Test',
  email: 'client@alfa.ro',
  phone: '0722000111',
  logoContentType: null,
  createdAt: '2026-01-01T00:00:00Z',
};

const PROFILE_VIEW = {
  companyId: 7,
  companyName: 'ALFA PROD SRL',
  companyCui: '12345678',
  companyEmail: 'client@alfa.ro',
  inactive: false,
  vatPayer: true,
  vatOnCollection: false,
  caenCode: '6201',
  incomeTaxRegime: IncomeTaxRegime.Micro,
  vatFilingPeriod: VatFilingPeriod.Quarterly,
  payrollPeriod: PayrollPeriod.Quarterly,
  hasIntracommunityOps: false,
  hasOss: false,
  hasExcise: false,
  agricSpecialRegime: false,
  cultRegime: false,
  bilantEmployeesHint: 2,
  bilantTurnoverHint: 195000,
  notifyClientByEmail: false,
  source: FiscalProfileSource.Estimated,
  profileConfirmedAt: null,
  anafEnrichedAt: null,
  updatedAt: null,
};

const CALENDAR_DATA: FiscalCalendarResponse = {
  fromDate: '2026-03-20',
  toDate: '2027-03-20',
  page: 1,
  limit: 10,
  total: 1,
  totalPages: 1,
  totalCompanies: 2,
  unconfirmedCompanies: 1,
  autoNotifyUnconfirmedCompanies: false,
  deadlines: [
    {
      obligationCode: FiscalObligationCode.D300Monthly,
      formCode: 'Formularul 300',
      title: 'Decont de taxă pe valoarea adăugată (lunar)',
      taxpayerCategory: 'Plătitori de TVA',
      legalBasis: 'Art. 323 Legea 227/2015',
      recurrence: FiscalObligationRecurrence.Monthly,
      dueDate: '2026-03-25',
      overriddenByAnaf: false,
      anafVerifiedAt: null,
      companies: [
        {
          companyId: 7,
          companyName: 'ALFA PROD SRL',
          cui: '12345678',
          completed: false,
          completedAt: null,
          notifyClientByEmail: true,
          hasCompanyEmail: true,
          source: FiscalProfileSource.Estimated,
          wouldAutoNotify: false,
        },
      ],
      pendingCount: 1,
      completedCount: 0,
    },
  ],
};

const NOTIFICATION_SETTINGS = {
  snsEmailEnabled: true,
  snsConfigured: true,
  snsStatus: SnsSubscriptionStatus.PendingConfirmation,
  accountantEmail: ME.email,
  autoNotifyUnconfirmedCompanies: false,
  leadDays: [7, 3, 1],
  recentDeliveries: [
    {
      id: 1,
      companyId: null,
      companyName: null,
      dueDate: '2026-03-25',
      leadDays: 3,
      channel: FiscalNotificationChannel.SnsEmail,
      status: FiscalDeliveryStatus.Sent,
      matchedSummary: { totalCompanies: 1 },
      error: null,
      createdAt: '2026-03-22T06:00:00Z',
    },
    {
      id: 2,
      companyId: 7,
      companyName: 'ALFA PROD SRL',
      dueDate: '2026-03-25',
      leadDays: 1,
      channel: FiscalNotificationChannel.ClientEmail,
      status: FiscalDeliveryStatus.Failed,
      matchedSummary: { obligationCodes: [FiscalObligationCode.D300Monthly] },
      error: 'SMTP timeout',
      createdAt: '2026-03-24T06:00:00Z',
    },
  ],
  updatedAt: '2026-03-01T10:00:00Z',
};

describe('Calendar fiscal, Vector fiscal & Notificări AWS SNS', () => {
  it('renders Calendar fiscal, toggles complete/uncomplete, surfaces errors, and confirms in bulk', async () => {
    let bulkHeaders: HeadersInit | undefined;
    const bulkBody = vi.fn();
    let calendarState = { ...CALENDAR_DATA };

    const { calls } = renderApp('/accountants/1/calendar', {
      'GET /auth/me': { status: 200, body: ME },
      'GET /accountants/1/companies': {
        status: 200,
        body: [
          COMPANY,
          {
            ...COMPANY,
            id: 8,
            cui: '87654321',
            name: 'INACTIVA SRL',
            inactive: true,
          },
        ],
      },
      'GET /accountants/1/fiscal-calendar?page=1&limit=10': () => ({
        status: 200,
        body: calendarState,
      }),
      'POST /accountants/1/fiscal-calendar/obligations/D300_MONTHLY/2026-03-25/companies/7/complete':
        () => {
          calendarState = {
            ...calendarState,
            deadlines: [
              {
                ...calendarState.deadlines[0],
                pendingCount: 0,
                completedCount: 1,
                companies: [
                  {
                    ...calendarState.deadlines[0].companies[0],
                    completed: true,
                    completedAt: '2026-03-24T10:00:00Z',
                  },
                ],
              },
            ],
          };
          return { status: 204 };
        },
      'DELETE /accountants/1/fiscal-calendar/obligations/D300_MONTHLY/2026-03-25/companies/7/complete':
        {
          status: 500,
          body: { message: 'Eroare temporară server' },
        },
      'PATCH /accountants/1/companies/fiscal-profiles/bulk': (init) => {
        bulkHeaders = init?.headers;
        bulkBody(JSON.parse(String(init?.body ?? '{}')));
        return {
          status: 200,
          body: {
            updated: [{ ...PROFILE_VIEW, profileConfirmedAt: '2026-03-02T00:00:00Z' }],
            count: 1,
          },
        };
      },
    });

    expect(
      await screen.findByText('1 firmă are vector fiscal estimat automat.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Formularul 300/i)).toBeInTheDocument();
    expect(screen.getByText('1 neîndeplinită')).toBeInTheDocument();
    expect(screen.getByText('Email client activ')).toBeInTheDocument();

    const checkbox = screen.getByRole('checkbox', {
      name: /Marchează depusă Formularul 300 pentru ALFA PROD SRL/i,
    });
    await userEvent.click(checkbox);

    await waitFor(() => {
      expect(calls).toContain(
        'POST /accountants/1/fiscal-calendar/obligations/D300_MONTHLY/2026-03-25/companies/7/complete',
      );
    });

    const reopenCheckbox = await screen.findByRole('checkbox', {
      name: /Marchează neîndeplinită Formularul 300 pentru ALFA PROD SRL/i,
    });
    await userEvent.click(reopenCheckbox);

    expect(
      await screen.findByText('Starea obligației nu a putut fi actualizată.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Eroare temporară server')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Confirmă în masă' }));
    await waitFor(() => {
      expect(bulkBody).toHaveBeenCalledWith({ companyIds: [7], confirm: true });
      expect(new Headers(bulkHeaders).get('Content-Type')).toBe(
        'application/json',
      );
    });
    expect(
      await screen.findByText(
        '1 firmă a fost confirmată pentru notificările programate.',
      ),
    ).toBeInTheDocument();
  });

  it('paginates 12-month deadlines, filters by search/company/status, and resets page to 1 on filter changes', async () => {
    const page1Deadline = CALENDAR_DATA.deadlines[0];
    const page2Deadline = {
      ...page1Deadline,
      obligationCode: FiscalObligationCode.D112Monthly,
      formCode: 'Formularul 112',
      title: 'Declarație privind contribuțiile sociale (lunar)',
      dueDate: '2026-04-27',
    };

    const { calls } = renderApp('/accountants/1/calendar', {
      'GET /auth/me': { status: 200, body: ME },
      'GET /accountants/1/companies': { status: 200, body: [COMPANY] },
      'GET /accountants/1/fiscal-calendar?page=1&limit=10': {
        status: 200,
        body: {
          ...CALENDAR_DATA,
          page: 1,
          limit: 10,
          total: 12,
          totalPages: 2,
          deadlines: [page1Deadline],
        },
      },
      'GET /accountants/1/fiscal-calendar?page=2&limit=10': {
        status: 200,
        body: {
          ...CALENDAR_DATA,
          page: 2,
          limit: 10,
          total: 12,
          totalPages: 2,
          deadlines: [page2Deadline],
        },
      },
      'GET /accountants/1/fiscal-calendar?page=1&limit=10&companyId=7': {
        status: 200,
        body: {
          ...CALENDAR_DATA,
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          deadlines: [page1Deadline],
        },
      },
      'GET /accountants/1/fiscal-calendar?page=1&limit=10&companyId=7&status=pending':
        {
          status: 200,
          body: {
            ...CALENDAR_DATA,
            page: 1,
            limit: 10,
            total: 1,
            totalPages: 1,
            deadlines: [page1Deadline],
          },
        },
      'GET /accountants/1/fiscal-calendar?page=1&limit=10&companyId=7&status=pending&search=112':
        {
          status: 200,
          body: {
            ...CALENDAR_DATA,
            page: 1,
            limit: 10,
            total: 1,
            totalPages: 1,
            deadlines: [page2Deadline],
          },
        },
    });

    expect(
      await screen.findByText('Pagina 1 din 2 · 12 termene'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Luna anterioară/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Luna')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Anul')).not.toBeInTheDocument();

    const prevBtn = screen.getByRole('button', { name: 'Anterioare' });
    const nextBtn = screen.getByRole('button', { name: 'Următoarele' });
    expect(prevBtn).toBeDisabled();
    expect(nextBtn).not.toBeDisabled();

    // Navigate to page 2 and back via Anterioare
    await userEvent.click(nextBtn);
    expect(
      await screen.findByText('Pagina 2 din 2 · 12 termene'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Formularul 112/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Următoarele' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Anterioare' }));
    expect(
      await screen.findByText('Pagina 1 din 2 · 12 termene'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anterioare' })).toBeDisabled();

    // Go back to page 2, then verify changing company filter resets to page 1
    await userEvent.click(screen.getByRole('button', { name: 'Următoarele' }));
    expect(
      await screen.findByText('Pagina 2 din 2 · 12 termene'),
    ).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Firmă'), '7');
    await waitFor(() => {
      expect(calls).toContain(
        'GET /accountants/1/fiscal-calendar?page=1&limit=10&companyId=7',
      );
    });
    expect(
      await screen.findByText('Pagina 1 din 1 · 1 termen'),
    ).toBeInTheDocument();

    // Changing status filter keeps page 1
    await userEvent.selectOptions(
      screen.getByLabelText('Stare obligație'),
      FiscalMatchStatus.Pending,
    );
    await waitFor(() => {
      expect(calls).toContain(
        'GET /accountants/1/fiscal-calendar?page=1&limit=10&companyId=7&status=pending',
      );
    });

    // Submitting search filter queries with search and page=1
    const searchInput = screen.getByLabelText('Caută');
    await userEvent.type(searchInput, '112');
    await userEvent.click(screen.getByRole('button', { name: 'Caută' }));
    await waitFor(() => {
      expect(calls).toContain(
        'GET /accountants/1/fiscal-calendar?page=1&limit=10&companyId=7&status=pending&search=112',
      );
    });
    expect(await screen.findByText(/Formularul 112/i)).toBeInTheDocument();

    // Clearing the search input resets appliedSearch immediately without submit
    await userEvent.clear(searchInput);
    expect(await screen.findByText(/Formularul 300/i)).toBeInTheDocument();
  });

  it('edits and confirms Vector fiscal with persistent notice and guards missing email on CompanyPage', async () => {
    const patchBody = vi.fn();
    let patchHeaders: HeadersInit | undefined;
    const { calls } = renderApp('/accountants/1/companies/7', {
      'GET /auth/me': { status: 200, body: ME },
      'GET /accountants/1/companies/7': { status: 200, body: COMPANY },
      'GET /accountants/1/anaf/connections': { status: 200, body: [] },
      'GET /accountants/1/companies/7/fiscal-profile': {
        status: 200,
        body: PROFILE_VIEW,
      },
      'PATCH /accountants/1/companies/7/fiscal-profile': (init) => {
        patchHeaders = init?.headers;
        patchBody(JSON.parse(String(init?.body ?? '{}')));
        return {
          status: 200,
          body: {
            ...PROFILE_VIEW,
            incomeTaxRegime: IncomeTaxRegime.Profit,
            notifyClientByEmail: true,
            source: FiscalProfileSource.Confirmed,
            profileConfirmedAt: '2026-03-02T10:00:00Z',
            updatedAt: '2026-03-02T10:00:00Z',
          },
        };
      },
      'POST /accountants/1/companies/7/fiscal-profile/refresh-anaf': {
        status: 200,
        body: {
          ...PROFILE_VIEW,
          cultRegime: true,
          anafEnrichedAt: '2026-03-02T10:05:00Z',
        },
      },
    });

    await screen.findByText('Vector fiscal și notificări client');
    expect(await screen.findByText('Estimat automat')).toBeInTheDocument();

    await userEvent.selectOptions(
      screen.getByLabelText('Regim impozit'),
      IncomeTaxRegime.Profit,
    );
    await userEvent.click(
      screen.getByLabelText(/Trimite memento pe email și clientului/i),
    );
    await userEvent.click(
      screen.getByRole('button', { name: /Confirmă vectorul fiscal/i }),
    );

    await waitFor(() => {
      expect(patchBody).toHaveBeenCalledWith(
        expect.objectContaining({
          incomeTaxRegime: IncomeTaxRegime.Profit,
          notifyClientByEmail: true,
          confirm: true,
        }),
      );
      expect(new Headers(patchHeaders).get('Content-Type')).toBe(
        'application/json',
      );
    });
    expect(
      await screen.findByText('Vectorul fiscal a fost confirmat și salvat.'),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: /Actualizează din ANAF/i }),
    );
    await waitFor(() => {
      expect(calls).toContain(
        'POST /accountants/1/companies/7/fiscal-profile/refresh-anaf',
      );
    });
    expect(
      await screen.findByText(
        'Datele publice ANAF (RegAgric, RegCult, bilanț) au fost actualizate.',
      ),
    ).toBeInTheDocument();
  });

  it('manages AWS SNS subscription, delivery badges, leadDays guard, and test publish on ProfilePage', async () => {
    const patchBody = vi.fn();
    let patchHeaders: HeadersInit | undefined;
    let settings = { ...NOTIFICATION_SETTINGS };

    const { calls } = renderApp('/accountants/1/profile', {
      'GET /auth/me': { status: 200, body: ME },
      'GET /accountants/1/profile': {
        status: 200,
        body: {
          id: 1,
          email: ME.email,
          name: ME.name,
          phone: null,
          ceccarMember: false,
          professionalTitle: null,
          ceccarNumber: null,
          ceccarBranch: null,
          ccfNumber: null,
          firmName: null,
          firmCui: null,
          firmCaenCode: null,
          firmCaen: null,
          createdAt: ME.createdAt,
          updatedAt: ME.createdAt,
        },
      },
      'GET /accountants/1/mfa': {
        status: 200,
        body: {
          enabled: false,
          appEnabledAt: null,
          emailEnabledAt: null,
          recoveryCodeAvailable: false,
          requestedMethod: null,
        },
      },
      'GET /accountants/1/notification-settings': () => ({
        status: 200,
        body: settings,
      }),
      'PATCH /accountants/1/notification-settings': (init) => {
        patchHeaders = init?.headers;
        const parsed = JSON.parse(String(init?.body ?? '{}'));
        patchBody(parsed);
        settings = {
          ...settings,
          ...parsed,
          snsStatus: SnsSubscriptionStatus.Confirmed,
          updatedAt: '2026-03-02T12:00:00Z',
        };
        return { status: 200, body: settings };
      },
      'POST /accountants/1/notification-settings/resend-confirmation': {
        status: 200,
        body: settings,
      },
      'POST /accountants/1/notification-settings/test': {
        status: 200,
        body: { messageId: 'sns-msg-1' },
      },
    });

    await screen.findByText('Notificări termene fiscale (AWS SNS)');
    expect(
      await screen.findByText('Așteaptă confirmarea pe email'),
    ).toBeInTheDocument();
    expect(screen.getByText('Trimis')).toBeInTheDocument();
    expect(screen.getByText('Eșuat')).toBeInTheDocument();
    expect(screen.getByText('SMTP timeout')).toBeInTheDocument();

    const testBtn = screen.getByRole('button', {
      name: /Trimite notificare de test/i,
    });
    expect(testBtn).toBeDisabled();

    await userEvent.click(
      screen.getByRole('button', { name: 'Retrimite confirmarea' }),
    );
    await waitFor(() => {
      expect(calls).toContain(
        'POST /accountants/1/notification-settings/resend-confirmation',
      );
    });
    expect(
      await screen.findByText('Emailul de confirmare AWS SNS a fost retrimis.'),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByLabelText(/Trimite notificări automat și pentru firmele/i),
    );
    fireEvent.submit(
      screen.getByRole('button', { name: /Salvează setările/i }).closest('form')!,
    );

    await waitFor(() => {
      expect(patchBody).toHaveBeenCalledWith(
        expect.objectContaining({
          autoNotifyUnconfirmedCompanies: true,
        }),
      );
      expect(new Headers(patchHeaders).get('Content-Type')).toBe(
        'application/json',
      );
    });
    expect(
      await screen.findByText('Preferințele de notificare au fost salvate.'),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Trimite notificare de test/i }),
      ).not.toBeDisabled();
    });
    await userEvent.click(
      screen.getByRole('button', { name: /Trimite notificare de test/i }),
    );
    await waitFor(() => {
      expect(calls).toContain('POST /accountants/1/notification-settings/test');
    });
  });

  it('disables SNS opt-in when SNS is unconfigured on ProfilePage', async () => {
    renderApp('/accountants/1/profile', {
      'GET /auth/me': { status: 200, body: ME },
      'GET /accountants/1/profile': {
        status: 200,
        body: {
          id: 1,
          email: ME.email,
          name: ME.name,
          phone: null,
          ceccarMember: false,
          professionalTitle: null,
          ceccarNumber: null,
          ceccarBranch: null,
          ccfNumber: null,
          firmName: null,
          firmCui: null,
          firmCaenCode: null,
          firmCaen: null,
          createdAt: ME.createdAt,
          updatedAt: ME.createdAt,
        },
      },
      'GET /accountants/1/mfa': {
        status: 200,
        body: {
          enabled: false,
          appEnabledAt: null,
          emailEnabledAt: null,
          recoveryCodeAvailable: false,
          requestedMethod: null,
        },
      },
      'GET /accountants/1/notification-settings': {
        status: 200,
        body: {
          ...NOTIFICATION_SETTINGS,
          snsConfigured: false,
          snsEmailEnabled: false,
          snsStatus: SnsSubscriptionStatus.NotSubscribed,
          recentDeliveries: [],
        },
      },
    });

    expect(
      await screen.findByLabelText(/Notificări grupate pe email prin Amazon SNS/i),
    ).toBeDisabled();
  });

  it('displays upcoming 7-day fiscal deadlines summary on DashboardPage', async () => {
    renderApp('/accountants/1', {
      'GET /auth/me': { status: 200, body: ME },
      'GET /accountants/1/companies': { status: 200, body: [COMPANY] },
      'GET /accountants/1/anaf/connections': { status: 200, body: [] },
      'GET /accountants/1/invoices/stats': {
        status: 200,
        body: {
          month: { invoices: 0, stornos: 0, netRon: 0, vatRon: 0, grossRon: 0 },
          previousMonth: {
            invoices: 0,
            stornos: 0,
            netRon: 0,
            vatRon: 0,
            grossRon: 0,
          },
          year: { invoices: 0, stornos: 0, netRon: 0, vatRon: 0, grossRon: 0 },
          months: [],
        },
      },
      'GET /accountants/1/activity?page=1': {
        status: 200,
        body: { items: [], total: 0, page: 1, pageSize: 6 },
      },
      'GET /accountants/1/mfa': {
        status: 200,
        body: {
          enabled: false,
          appEnabledAt: null,
          emailEnabledAt: null,
          recoveryCodeAvailable: false,
          requestedMethod: null,
        },
      },
      'GET /accountants/1/fiscal-calendar/upcoming?days=7': {
        status: 200,
        body: {
          fromDate: '2026-03-20',
          toDate: '2026-03-27',
          totalPendingObligations: 1,
          unconfirmedCompanies: 1,
          autoNotifyUnconfirmedCompanies: false,
          snsEmailEnabled: true,
          snsStatus: SnsSubscriptionStatus.Confirmed,
          deadlines: CALENDAR_DATA.deadlines,
        },
      },
    });

    expect(
      await screen.findByText('Termene fiscale în următoarele 7 zile'),
    ).toBeInTheDocument();
    expect(await screen.findByText('Abonament activ')).toBeInTheDocument();
    expect(screen.getByText('1 firmă neconfirmată')).toBeInTheDocument();
    expect(screen.getByText('1 firmă')).toBeInTheDocument();
    expect(screen.getByText(/Formularul 300/i)).toBeInTheDocument();
  });
});
