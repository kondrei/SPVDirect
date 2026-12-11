import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../client';
import { FISCAL_CALENDAR_PAGE_SIZE } from '../../common/constants';
import type { FiscalObligationCode } from '../enums';
import type {
  BulkProfileUpdateInput,
  BulkProfileUpdateResult,
  CompanyFiscalProfile,
  FiscalCalendarQuery,
  FiscalCalendarResponse,
  NotificationSettingsView,
  UpdateCompanyFiscalProfileInput,
  UpdateNotificationSettingsInput,
  UpcomingDeadlinesResponse,
} from '../types';
import { requirePath, useAccountantApiPath } from './accountantPath';
import { keys } from './queryKeys';

export function useFiscalCalendar(query: FiscalCalendarQuery) {
  const qs = new URLSearchParams({
    page: String(query.page),
    limit: String(query.limit ?? FISCAL_CALENDAR_PAGE_SIZE),
  });
  if (query.companyId) qs.set('companyId', String(query.companyId));
  if (query.status) qs.set('status', query.status);
  if (query.search) qs.set('search', query.search);

  const path = useAccountantApiPath(`/fiscal-calendar?${qs.toString()}`);
  return useQuery({
    queryKey: [
      ...keys.fiscalCalendar,
      query.page,
      query.limit ?? FISCAL_CALENDAR_PAGE_SIZE,
      query.companyId ?? 'all',
      query.status ?? 'all',
      query.search ?? '',
    ],
    queryFn: () => api<FiscalCalendarResponse>(requirePath(path)),
    enabled: Boolean(path),
  });
}

export function useUpcomingFiscalDeadlines(days = 7) {
  const path = useAccountantApiPath(`/fiscal-calendar/upcoming?days=${days}`);
  return useQuery({
    queryKey: [...keys.fiscalCalendarUpcoming, days],
    queryFn: () => api<UpcomingDeadlinesResponse>(requirePath(path)),
    enabled: Boolean(path),
  });
}

export function useCompleteFiscalObligation() {
  const qc = useQueryClient();
  const basePath = useAccountantApiPath('/fiscal-calendar');
  return useMutation({
    mutationFn: ({
      obligationCode,
      dueDate,
      companyId,
    }: {
      obligationCode: FiscalObligationCode;
      dueDate: string;
      companyId: number;
    }) =>
      api<void>(
        `${requirePath(basePath)}/obligations/${encodeURIComponent(obligationCode)}/${encodeURIComponent(dueDate)}/companies/${companyId}/complete`,
        { method: 'POST' },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendar });
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendarUpcoming });
      void qc.invalidateQueries({ queryKey: keys.activity });
    },
  });
}

export function useUncompleteFiscalObligation() {
  const qc = useQueryClient();
  const basePath = useAccountantApiPath('/fiscal-calendar');
  return useMutation({
    mutationFn: ({
      obligationCode,
      dueDate,
      companyId,
    }: {
      obligationCode: FiscalObligationCode;
      dueDate: string;
      companyId: number;
    }) =>
      api<void>(
        `${requirePath(basePath)}/obligations/${encodeURIComponent(obligationCode)}/${encodeURIComponent(dueDate)}/companies/${companyId}/complete`,
        { method: 'DELETE' },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendar });
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendarUpcoming });
      void qc.invalidateQueries({ queryKey: keys.activity });
    },
  });
}

export function useCompanyFiscalProfile(companyId: number) {
  const path = useAccountantApiPath(`/companies/${companyId}/fiscal-profile`);
  return useQuery({
    queryKey: keys.companyFiscalProfile(companyId),
    queryFn: () => api<CompanyFiscalProfile>(requirePath(path)),
    enabled: Boolean(path) && companyId > 0,
  });
}

export function useUpdateCompanyFiscalProfile(companyId: number) {
  const qc = useQueryClient();
  const path = useAccountantApiPath(`/companies/${companyId}/fiscal-profile`);
  return useMutation({
    mutationFn: (input: UpdateCompanyFiscalProfileInput) =>
      api<CompanyFiscalProfile>(requirePath(path), {
        method: 'PATCH',
        json: input,
      }),
    onSuccess: (updated) => {
      qc.setQueryData(keys.companyFiscalProfile(companyId), updated);
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendar });
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendarUpcoming });
      void qc.invalidateQueries({ queryKey: keys.activity });
    },
  });
}

export function useRefreshCompanyFiscalProfile(companyId: number) {
  const qc = useQueryClient();
  const path = useAccountantApiPath(
    `/companies/${companyId}/fiscal-profile/refresh-anaf`,
  );
  return useMutation({
    mutationFn: () =>
      api<CompanyFiscalProfile>(requirePath(path), { method: 'POST' }),
    onSuccess: (updated) => {
      qc.setQueryData(keys.companyFiscalProfile(companyId), updated);
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendar });
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendarUpcoming });
      void qc.invalidateQueries({ queryKey: keys.activity });
    },
  });
}

export function useBulkUpdateFiscalProfiles() {
  const qc = useQueryClient();
  const path = useAccountantApiPath('/companies/fiscal-profiles/bulk');
  return useMutation({
    mutationFn: (input: BulkProfileUpdateInput) =>
      api<BulkProfileUpdateResult>(requirePath(path), {
        method: 'PATCH',
        json: input,
      }),
    onSuccess: (result) => {
      for (const item of result.updated) {
        qc.setQueryData(keys.companyFiscalProfile(item.companyId), item);
      }
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendar });
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendarUpcoming });
      void qc.invalidateQueries({ queryKey: keys.activity });
    },
  });
}

export function useNotificationSettings() {
  const path = useAccountantApiPath('/notification-settings');
  return useQuery({
    queryKey: keys.notificationSettings,
    queryFn: () => api<NotificationSettingsView>(requirePath(path)),
    enabled: Boolean(path),
  });
}

export function useUpdateNotificationSettings() {
  const qc = useQueryClient();
  const path = useAccountantApiPath('/notification-settings');
  return useMutation({
    mutationFn: (input: UpdateNotificationSettingsInput) =>
      api<NotificationSettingsView>(requirePath(path), {
        method: 'PATCH',
        json: input,
      }),
    onSuccess: (updated) => {
      qc.setQueryData(keys.notificationSettings, updated);
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendar });
      void qc.invalidateQueries({ queryKey: keys.fiscalCalendarUpcoming });
      void qc.invalidateQueries({ queryKey: keys.activity });
    },
  });
}

export function useResendSnsConfirmation() {
  const qc = useQueryClient();
  const path = useAccountantApiPath('/notification-settings/resend-confirmation');
  return useMutation({
    mutationFn: () =>
      api<NotificationSettingsView>(requirePath(path), { method: 'POST' }),
    onSuccess: (updated) => {
      qc.setQueryData(keys.notificationSettings, updated);
    },
  });
}

export function useSendTestFiscalNotification() {
  const qc = useQueryClient();
  const path = useAccountantApiPath('/notification-settings/test');
  return useMutation({
    mutationFn: () =>
      api<{ messageId: string }>(requirePath(path), { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.notificationSettings });
      void qc.invalidateQueries({ queryKey: keys.activity });
    },
  });
}
