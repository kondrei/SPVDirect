import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FiscalCalendar1792900000000 implements MigrationInterface {
  name = 'FiscalCalendar1792900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "company_fiscal_profiles" (
        "company_id" integer NOT NULL,
        "income_tax_regime" text NOT NULL DEFAULT 'none',
        "vat_filing_period" text NOT NULL DEFAULT 'none',
        "payroll_period" text NOT NULL DEFAULT 'none',
        "has_intracommunity_ops" boolean NOT NULL DEFAULT false,
        "has_oss" boolean NOT NULL DEFAULT false,
        "has_excise" boolean NOT NULL DEFAULT false,
        "agric_special_regime" boolean NOT NULL DEFAULT false,
        "cult_regime" boolean NOT NULL DEFAULT false,
        "bilant_employees_hint" integer,
        "bilant_turnover_hint" numeric(16, 2),
        "notify_client_by_email" boolean NOT NULL DEFAULT false,
        "profile_confirmed_at" timestamptz,
        "anaf_enriched_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "company_fiscal_profiles_pkey" PRIMARY KEY ("company_id"),
        CONSTRAINT "fk_company_fiscal_profiles_company" FOREIGN KEY ("company_id") REFERENCES "companies" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_company_fiscal_profiles_income_tax_regime" CHECK ("income_tax_regime" IN ('micro', 'profit', 'ong_cult', 'income_pfa', 'none')),
        CONSTRAINT "chk_company_fiscal_profiles_vat_filing_period" CHECK ("vat_filing_period" IN ('monthly', 'quarterly', 'semiannual', 'annual', 'none')),
        CONSTRAINT "chk_company_fiscal_profiles_payroll_period" CHECK ("payroll_period" IN ('monthly', 'quarterly', 'none'))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "accountant_notification_settings" (
        "accountant_id" integer NOT NULL,
        "sns_email_enabled" boolean NOT NULL DEFAULT false,
        "sns_subscription_arn" text,
        "auto_notify_unconfirmed_companies" boolean NOT NULL DEFAULT false,
        "lead_days" smallint[] NOT NULL DEFAULT ARRAY[7,3,1]::smallint[],
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "accountant_notification_settings_pkey" PRIMARY KEY ("accountant_id"),
        CONSTRAINT "fk_accountant_notification_settings_accountant" FOREIGN KEY ("accountant_id") REFERENCES "accountants" ("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "company_obligation_completions" (
        "company_id" integer NOT NULL,
        "obligation_code" varchar(40) NOT NULL,
        "due_date" date NOT NULL,
        "completed_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "company_obligation_completions_pkey" PRIMARY KEY ("company_id", "obligation_code", "due_date"),
        CONSTRAINT "fk_company_obligation_completions_company" FOREIGN KEY ("company_id") REFERENCES "companies" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_company_obligation_completions_due_date" ON "company_obligation_completions" ("due_date")
    `);

    await queryRunner.query(`
      CREATE TABLE "fiscal_notification_deliveries" (
        "id" integer GENERATED ALWAYS AS IDENTITY NOT NULL,
        "accountant_id" integer NOT NULL,
        "company_id" integer,
        "due_date" date NOT NULL,
        "lead_days" smallint NOT NULL,
        "channel" text NOT NULL,
        "status" text NOT NULL DEFAULT 'sending',
        "provider_message_id" text,
        "matched_summary" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "error" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fiscal_notification_deliveries_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "fk_fiscal_notification_deliveries_accountant" FOREIGN KEY ("accountant_id") REFERENCES "accountants" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_fiscal_notification_deliveries_company" FOREIGN KEY ("company_id") REFERENCES "companies" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_fiscal_notification_deliveries_channel" CHECK ("channel" IN ('sns_email', 'client_email')),
        CONSTRAINT "chk_fiscal_notification_deliveries_status" CHECK ("status" IN ('sending', 'sent', 'failed'))
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_fiscal_deliveries_accountant"
      ON "fiscal_notification_deliveries" ("accountant_id", "due_date", "lead_days", "channel")
      WHERE "company_id" IS NULL AND "status" IN ('sending', 'sent')
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_fiscal_deliveries_company"
      ON "fiscal_notification_deliveries" ("company_id", "due_date", "lead_days", "channel")
      WHERE "company_id" IS NOT NULL AND "status" IN ('sending', 'sent')
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_fiscal_notification_deliveries_accountant_created"
      ON "fiscal_notification_deliveries" ("accountant_id", "created_at" DESC, "id" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_fiscal_notification_deliveries_company"
      ON "fiscal_notification_deliveries" ("company_id")
      WHERE "company_id" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE TABLE "fiscal_calendar_overrides" (
        "id" integer GENERATED ALWAYS AS IDENTITY NOT NULL,
        "year" smallint NOT NULL,
        "month" smallint NOT NULL,
        "obligation_code" varchar(40) NOT NULL,
        "due_date" date NOT NULL,
        "source_url" text NOT NULL,
        "anaf_verified_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fiscal_calendar_overrides_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_fiscal_calendar_overrides_slot"
      ON "fiscal_calendar_overrides" ("year", "month", "obligation_code")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "fiscal_calendar_overrides"`);
    await queryRunner.query(`DROP TABLE "fiscal_notification_deliveries"`);
    await queryRunner.query(`DROP TABLE "company_obligation_completions"`);
    await queryRunner.query(`DROP TABLE "accountant_notification_settings"`);
    await queryRunner.query(`DROP TABLE "company_fiscal_profiles"`);
  }
}
