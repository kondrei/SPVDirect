import { describe, expect, it, vi } from 'vitest';
import type { QueryRunner } from 'typeorm';
import { FiscalCalendar1792900000000 } from './1792900000000-FiscalCalendar.js';

function run(direction: 'up' | 'down') {
  const query = vi.fn();
  return new FiscalCalendar1792900000000()
    [direction]({ query } as unknown as QueryRunner)
    .then(() =>
      query.mock.calls.map((c) => String(c[0]).replaceAll(/\s+/g, ' ').trim()),
    );
}

describe('FiscalCalendar1792900000000', () => {
  it('creates fiscal calendar and notification tables with cascade FKs and partial unique indexes', async () => {
    const queries = await run('up');
    const joined = queries.join('\n');

    expect(joined).toContain('CREATE TABLE "company_fiscal_profiles"');
    expect(joined).toContain(
      'CONSTRAINT "company_fiscal_profiles_pkey" PRIMARY KEY ("company_id")',
    );
    expect(joined).toContain(
      'FOREIGN KEY ("company_id") REFERENCES "companies" ("id") ON DELETE CASCADE',
    );
    expect(joined).toContain(
      'CHECK ("income_tax_regime" IN (\'micro\', \'profit\', \'ong_cult\', \'income_pfa\', \'none\'))',
    );
    expect(joined).toContain(
      'CHECK ("vat_filing_period" IN (\'monthly\', \'quarterly\', \'semiannual\', \'annual\', \'none\'))',
    );
    expect(joined).toContain(
      'CHECK ("payroll_period" IN (\'monthly\', \'quarterly\', \'none\'))',
    );

    expect(joined).toContain('CREATE TABLE "accountant_notification_settings"');
    expect(joined).toContain(
      'CONSTRAINT "accountant_notification_settings_pkey" PRIMARY KEY ("accountant_id")',
    );
    expect(joined).toContain(
      'FOREIGN KEY ("accountant_id") REFERENCES "accountants" ("id") ON DELETE CASCADE',
    );
    expect(joined).toContain(
      '"lead_days" smallint[] NOT NULL DEFAULT ARRAY[7,3,1]::smallint[]',
    );

    expect(joined).toContain('CREATE TABLE "company_obligation_completions"');
    expect(joined).toContain(
      'PRIMARY KEY ("company_id", "obligation_code", "due_date")',
    );
    expect(joined).toContain(
      'FOREIGN KEY ("company_id") REFERENCES "companies" ("id") ON DELETE CASCADE',
    );
    expect(joined).toContain(
      'CREATE INDEX "idx_company_obligation_completions_due_date" ON "company_obligation_completions" ("due_date")',
    );

    expect(joined).toContain('CREATE TABLE "fiscal_notification_deliveries"');
    expect(joined).toContain(
      '"id" integer GENERATED ALWAYS AS IDENTITY NOT NULL',
    );
    expect(joined).toContain(
      'FOREIGN KEY ("accountant_id") REFERENCES "accountants" ("id") ON DELETE CASCADE',
    );
    expect(joined).toContain(
      'FOREIGN KEY ("company_id") REFERENCES "companies" ("id") ON DELETE CASCADE',
    );
    expect(joined).toContain(
      'CHECK ("channel" IN (\'sns_email\', \'client_email\'))',
    );
    expect(joined).toContain(
      'CHECK ("status" IN (\'sending\', \'sent\', \'failed\'))',
    );
    expect(joined).toContain(
      'CREATE UNIQUE INDEX "uq_fiscal_deliveries_accountant" ON "fiscal_notification_deliveries" ("accountant_id", "due_date", "lead_days", "channel") WHERE "company_id" IS NULL AND "status" IN (\'sending\', \'sent\')',
    );
    expect(joined).toContain(
      'CREATE UNIQUE INDEX "uq_fiscal_deliveries_company" ON "fiscal_notification_deliveries" ("company_id", "due_date", "lead_days", "channel") WHERE "company_id" IS NOT NULL AND "status" IN (\'sending\', \'sent\')',
    );
    expect(joined).toContain(
      'CREATE INDEX "idx_fiscal_notification_deliveries_accountant_created" ON "fiscal_notification_deliveries" ("accountant_id", "created_at" DESC, "id" DESC)',
    );
    expect(joined).toContain(
      'CREATE INDEX "idx_fiscal_notification_deliveries_company" ON "fiscal_notification_deliveries" ("company_id") WHERE "company_id" IS NOT NULL',
    );

    expect(joined).toContain('CREATE TABLE "fiscal_calendar_overrides"');
    expect(joined).toContain(
      'CONSTRAINT "fiscal_calendar_overrides_pkey" PRIMARY KEY ("id")',
    );
    expect(joined).toContain(
      'CREATE UNIQUE INDEX "uq_fiscal_calendar_overrides_slot" ON "fiscal_calendar_overrides" ("year", "month", "obligation_code")',
    );
  });

  it('drops all created tables in reverse order on down', async () => {
    const queries = await run('down');
    expect(queries).toEqual([
      'DROP TABLE "fiscal_calendar_overrides"',
      'DROP TABLE "fiscal_notification_deliveries"',
      'DROP TABLE "company_obligation_completions"',
      'DROP TABLE "accountant_notification_settings"',
      'DROP TABLE "company_fiscal_profiles"',
    ]);
  });
});
