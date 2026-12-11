import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  BulkUpdateFiscalProfilesDto,
  FiscalCalendarQueryDto,
  UpdateCompanyFiscalProfileDto,
  UpdateNotificationSettingsDto,
} from './fiscal-calendar.dto.js';
import {
  FiscalMatchStatus,
  IncomeTaxRegime,
  PayrollPeriod,
  VatFilingPeriod,
} from './fiscal-calendar.enums.js';

describe('FiscalCalendar DTO validation', () => {
  it('validates and coerces FiscalCalendarQueryDto numeric and search params', async () => {
    const dto = plainToInstance(FiscalCalendarQueryDto, {
      page: '2',
      limit: '10',
      companyId: '7',
      status: FiscalMatchStatus.Pending,
      search: 'Formularul 300',
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.page).toBe(2);
    expect(dto.limit).toBe(10);
    expect(dto.companyId).toBe(7);
    expect(dto.search).toBe('Formularul 300');
  });

  it('rejects out-of-range page/limit, overly long search, and unknown status', async () => {
    const dto = plainToInstance(FiscalCalendarQueryDto, {
      page: '0',
      limit: '51',
      status: 'bogus',
      search: 'x'.repeat(101),
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(4);
  });

  it('validates UpdateCompanyFiscalProfileDto enums and rejects invalid ones', async () => {
    const ok = plainToInstance(UpdateCompanyFiscalProfileDto, {
      incomeTaxRegime: IncomeTaxRegime.Micro,
      vatFilingPeriod: VatFilingPeriod.Quarterly,
      payrollPeriod: PayrollPeriod.Quarterly,
      notifyClientByEmail: true,
    });
    expect(await validate(ok)).toHaveLength(0);

    const bad = plainToInstance(UpdateCompanyFiscalProfileDto, {
      incomeTaxRegime: 'invalid_regime',
    });
    expect((await validate(bad)).length).toBeGreaterThan(0);
  });

  it('validates BulkUpdateFiscalProfilesDto requires non-empty companyIds', async () => {
    const empty = plainToInstance(BulkUpdateFiscalProfilesDto, {
      companyIds: [],
    });
    expect((await validate(empty)).length).toBeGreaterThan(0);

    const ok = plainToInstance(BulkUpdateFiscalProfilesDto, {
      companyIds: [1, 2],
      confirm: true,
    });
    expect(await validate(ok)).toHaveLength(0);
  });

  it('validates UpdateNotificationSettingsDto allowed leadDays values', async () => {
    const ok = plainToInstance(UpdateNotificationSettingsDto, {
      snsEmailEnabled: true,
      autoNotifyUnconfirmedCompanies: false,
      leadDays: [7, 3, 1],
    });
    expect(await validate(ok)).toHaveLength(0);

    const bad = plainToInstance(UpdateNotificationSettingsDto, {
      leadDays: [99],
    });
    expect((await validate(bad)).length).toBeGreaterThan(0);

    const emptyLead = plainToInstance(UpdateNotificationSettingsDto, {
      leadDays: [],
    });
    expect((await validate(emptyLead)).length).toBeGreaterThan(0);

    const hugeCompany = plainToInstance(FiscalCalendarQueryDto, {
      companyId: '2147483648',
    });
    expect((await validate(hugeCompany)).length).toBeGreaterThan(0);
  });
});
