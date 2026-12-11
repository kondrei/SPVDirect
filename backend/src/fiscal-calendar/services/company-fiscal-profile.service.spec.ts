import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import { ActivityAction } from '../../api-logs/dto/api-log.enums.js';
import type { Company } from '../../companies/company.entity.js';
import type { CompanyRepository } from '../../companies/repositories/company.repository.js';
import type { CompaniesService } from '../../companies/services/companies.service.js';
import type { InvoiceRepository } from '../../invoices/repositories/invoice.repository.js';
import { fakeActivityLogs } from '../../testing/activity-logs.js';
import { anafTvaRecord } from '../../testing/anaf-tva-record.js';
import {
  BULK_CLIENT_EMAIL_MISSING_ERROR,
  BULK_COMPANY_NOT_OWNED_ERROR,
  CLIENT_EMAIL_MISSING_ERROR,
} from '../dto/fiscal-calendar.constants.js';
import {
  FiscalProfileSource,
  IncomeTaxRegime,
  PayrollPeriod,
  VatFilingPeriod,
} from '../dto/fiscal-calendar.enums.js';
import type { CompanyFiscalProfileRepository } from '../repositories/company-fiscal-profile.repository.js';
import type { AnafFiscalEnrichmentService } from './anaf-fiscal-enrichment.service.js';
import { CompanyFiscalProfileService } from './company-fiscal-profile.service.js';

function makeCompany(id: number, email: string | null = 'c@test.ro'): Company {
  return {
    id,
    accountantId: 1,
    cui: String(100000 + id),
    name: `Firma ${id} SRL`,
    email,
    vatPayer: true,
    vatOnCollection: false,
    inactive: false,
    caenCode: '6201',
    anafData: anafTvaRecord(),
    deletedAt: null,
  } as Company;
}

function makeService() {
  const companiesList = [makeCompany(7, 'office@firma7.ro'), makeCompany(8, null)];
  const companiesService = {
    get: vi.fn((_aid: number, id: number) => {
      const found = companiesList.find((c) => c.id === id);
      if (!found) throw new NotFoundException();
      return Promise.resolve(found);
    }),
  } as unknown as CompaniesService;
  const lockLive = vi.fn((_m: unknown, _aid: number, cid?: number) =>
    Promise.resolve(cid ? [cid] : [7, 8]),
  );
  const companyRepo = {
    listByName: vi.fn().mockResolvedValue(companiesList),
    lockLive,
  } as unknown as CompanyRepository;
  const profileRepo = {
    findByCompanyId: vi.fn().mockResolvedValue(null),
    findByCompanyIds: vi.fn().mockResolvedValue([]),
    upsert: vi.fn((data: Record<string, unknown>) =>
      Promise.resolve({
        ...data,
        updatedAt: new Date('2026-03-01T10:00:00Z'),
      }),
    ),
  };
  const invoiceRepo = {
    companiesWithIntraEuInPeriod: vi.fn().mockResolvedValue([]),
  } as unknown as InvoiceRepository;
  const enrich = {
    enrichCompany: vi.fn().mockResolvedValue({
      agricSpecialRegime: false,
      cultRegime: true,
      bilantEmployeesHint: 5,
      bilantTurnoverHint: 800_000,
      enrichedAt: new Date('2026-03-01T09:00:00Z'),
    }),
  } as unknown as AnafFiscalEnrichmentService;
  const dataSource = {
    transaction: vi.fn((work: (m: unknown) => Promise<unknown>) => work({})),
  } as unknown as DataSource;
  const activity = fakeActivityLogs();

  return {
    service: new CompanyFiscalProfileService(
      dataSource,
      companiesService,
      companyRepo,
      profileRepo as unknown as CompanyFiscalProfileRepository,
      invoiceRepo,
      enrich,
      activity as unknown as ActivityLogsService,
    ),
    lockLive,
    profileRepo,
    activity,
  };
}

describe('CompanyFiscalProfileService', () => {
  it('refuses enabling notifyClientByEmail when company has no email', async () => {
    const { service, profileRepo } = makeService();
    await expect(
      service.update(1, 8, { notifyClientByEmail: true }),
    ).rejects.toThrow(new BadRequestException(CLIENT_EMAIL_MISSING_ERROR));
    expect(profileRepo.upsert).not.toHaveBeenCalled();
  });

  it('confirms profile on update with live lock and records activity log', async () => {
    const { service, profileRepo, lockLive, activity } = makeService();
    const view = await service.update(1, 7, {
      incomeTaxRegime: IncomeTaxRegime.Profit,
      vatFilingPeriod: VatFilingPeriod.Monthly,
      payrollPeriod: PayrollPeriod.Monthly,
      notifyClientByEmail: true,
    });

    expect(view.source).toBe(FiscalProfileSource.Confirmed);
    expect(view.profileConfirmedAt).not.toBeNull();
    expect(view.notifyClientByEmail).toBe(true);
    expect(lockLive).toHaveBeenCalledWith(expect.anything(), 1, 7);
    expect(profileRepo.upsert).toHaveBeenCalledOnce();
    expect(activity.record).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        action: ActivityAction.CompanyFiscalProfileUpdated,
        companyId: 7,
      }),
    );
  });

  it('rejects bulk update when any company is unowned or misses email before querying profiles', async () => {
    const { service, profileRepo, lockLive, activity } = makeService();

    await expect(
      service.bulkUpdate(1, { companyIds: [7, 999], confirm: true }),
    ).rejects.toThrow(new NotFoundException(BULK_COMPANY_NOT_OWNED_ERROR));
    expect(profileRepo.findByCompanyIds).not.toHaveBeenCalled();
    expect(profileRepo.upsert).not.toHaveBeenCalled();

    await expect(
      service.bulkUpdate(1, {
        companyIds: [7, 8],
        notifyClientByEmail: true,
      }),
    ).rejects.toThrow(new BadRequestException(BULK_CLIENT_EMAIL_MISSING_ERROR));
    expect(profileRepo.upsert).not.toHaveBeenCalled();

    lockLive.mockResolvedValueOnce([7]);
    await expect(
      service.bulkUpdate(1, { companyIds: [7, 8], confirm: true }),
    ).rejects.toThrow(new NotFoundException(BULK_COMPANY_NOT_OWNED_ERROR));
    expect(profileRepo.upsert).not.toHaveBeenCalled();

    const res = await service.bulkUpdate(1, { companyIds: [7, 8], confirm: true });
    expect(res.count).toBe(2);
    expect(activity.recordMany).toHaveBeenCalledOnce();
  });

  it('bulkUpdate sets profileConfirmedAt on confirm and clears it to null when confirm is false', async () => {
    const { service, profileRepo } = makeService();
    const confirmed = await service.bulkUpdate(1, {
      companyIds: [7, 8],
      confirm: true,
    });

    expect(
      confirmed.updated.every(
        (u) =>
          u.source === FiscalProfileSource.Confirmed &&
          u.profileConfirmedAt !== null,
      ),
    ).toBe(true);
    expect(
      (profileRepo.upsert.mock.calls[0]?.[0] as Record<string, unknown>)
        ?.profileConfirmedAt,
    ).toBeInstanceOf(Date);

    profileRepo.upsert.mockClear();
    profileRepo.findByCompanyIds.mockResolvedValueOnce([
      {
        companyId: 7,
        incomeTaxRegime: IncomeTaxRegime.Micro,
        vatFilingPeriod: VatFilingPeriod.Monthly,
        payrollPeriod: PayrollPeriod.None,
        hasIntracommunityOps: false,
        hasOss: false,
        hasExcise: false,
        agricSpecialRegime: false,
        cultRegime: false,
        notifyClientByEmail: false,
        profileConfirmedAt: new Date('2026-02-01T00:00:00Z'),
      },
    ]);

    const cleared = await service.bulkUpdate(1, {
      companyIds: [7],
      confirm: false,
    });
    expect(cleared.updated[0].source).toBe(FiscalProfileSource.Estimated);
    expect(cleared.updated[0].profileConfirmedAt).toBeNull();
    expect(
      (profileRepo.upsert.mock.calls[0]?.[0] as Record<string, unknown>)
        ?.profileConfirmedAt,
    ).toBeNull();
  });

  it('preserves confirmed manual choices during ANAF refresh while updating ANAF hints', async () => {
    const { service, profileRepo } = makeService();
    profileRepo.findByCompanyId.mockResolvedValueOnce({
      companyId: 7,
      incomeTaxRegime: IncomeTaxRegime.Micro,
      vatFilingPeriod: VatFilingPeriod.Quarterly,
      payrollPeriod: PayrollPeriod.None,
      hasIntracommunityOps: false,
      hasOss: true,
      hasExcise: false,
      agricSpecialRegime: false,
      cultRegime: false,
      notifyClientByEmail: true,
      profileConfirmedAt: new Date('2026-01-01T00:00:00Z'),
    });

    const refreshed = await service.refreshFromAnaf(1, 7);
    expect(refreshed.incomeTaxRegime).toBe(IncomeTaxRegime.Micro);
    expect(refreshed.cultRegime).toBe(true);
    expect(refreshed.bilantEmployeesHint).toBe(5);
    expect(refreshed.hasOss).toBe(true);
  });
});
