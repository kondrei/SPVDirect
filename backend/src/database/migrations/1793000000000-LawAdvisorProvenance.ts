import type { MigrationInterface, QueryRunner } from 'typeorm';

export class LawAdvisorProvenance1793000000000 implements MigrationInterface {
  name = 'LawAdvisorProvenance1793000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "law_documents"
        ADD COLUMN "fetched_at" timestamptz NOT NULL DEFAULT now(),
        ADD COLUMN "law_edition" text,
        ADD COLUMN "norms_edition" text,
        ADD COLUMN "as_of_year" integer,
        ADD COLUMN "chunker_version" integer NOT NULL DEFAULT 0,
        ADD CONSTRAINT "law_documents_as_of_year_check" CHECK ("as_of_year" IS NULL OR ("as_of_year" >= 1990 AND "as_of_year" <= 2100)),
        ADD CONSTRAINT "law_documents_chunker_version_check" CHECK ("chunker_version" >= 0)
    `);

    await queryRunner.query(`
      UPDATE "law_documents" SET "fetched_at" = "ingested_at"
    `);

    await queryRunner.query(`
      ALTER TABLE "law_chunks"
        ADD COLUMN "law_code" text NOT NULL DEFAULT 'Legea nr. 227/2015',
        ADD COLUMN "title" text NOT NULL DEFAULT '',
        ADD COLUMN "chapter" text NOT NULL DEFAULT '',
        ADD COLUMN "section" text NOT NULL DEFAULT '',
        ADD COLUMN "paragraph_ref" text,
        ADD COLUMN "is_methodological_norm" boolean NOT NULL DEFAULT false,
        ADD COLUMN "is_transitional" boolean NOT NULL DEFAULT false,
        ADD COLUMN "referenced_years" integer[] NOT NULL DEFAULT '{}'::integer[],
        ADD COLUMN "effective_from" date,
        ADD COLUMN "effective_to" date
    `);

    await queryRunner.query(`
      CREATE TABLE "law_ingestion_runs" (
        "id" integer GENERATED ALWAYS AS IDENTITY NOT NULL,
        "document_key" text NOT NULL,
        "source_url" text NOT NULL,
        "source_hash" text,
        "fetched_at" timestamptz NOT NULL DEFAULT now(),
        "law_edition" text,
        "norms_edition" text,
        "as_of_year" integer,
        "chunker_version" integer NOT NULL,
        "outcome" text NOT NULL,
        "total_chunks" integer NOT NULL DEFAULT 0,
        "embedded_chunks" integer NOT NULL DEFAULT 0,
        "reused_chunks" integer NOT NULL DEFAULT 0,
        "dropped_chunks" integer NOT NULL DEFAULT 0,
        "error_message" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "law_ingestion_runs_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "law_ingestion_runs_outcome_check" CHECK ("outcome" IN ('unchanged', 'reindexed', 'dry_run', 'failed')),
        CONSTRAINT "law_ingestion_runs_chunker_version_check" CHECK ("chunker_version" >= 0),
        CONSTRAINT "law_ingestion_runs_counts_check" CHECK (
          "total_chunks" >= 0 AND
          "embedded_chunks" >= 0 AND
          "reused_chunks" >= 0 AND
          "dropped_chunks" >= 0
        ),
        CONSTRAINT "law_ingestion_runs_as_of_year_check" CHECK ("as_of_year" IS NULL OR ("as_of_year" >= 1990 AND "as_of_year" <= 2100))
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_law_ingestion_runs_document_key_created_at"
      ON "law_ingestion_runs" ("document_key", "created_at" DESC, "id" DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "idx_law_ingestion_runs_document_key_created_at"`,
    );
    await queryRunner.query(`DROP TABLE "law_ingestion_runs"`);

    await queryRunner.query(`
      ALTER TABLE "law_chunks"
        DROP COLUMN "effective_to",
        DROP COLUMN "effective_from",
        DROP COLUMN "referenced_years",
        DROP COLUMN "is_transitional",
        DROP COLUMN "is_methodological_norm",
        DROP COLUMN "paragraph_ref",
        DROP COLUMN "section",
        DROP COLUMN "chapter",
        DROP COLUMN "title",
        DROP COLUMN "law_code"
    `);

    await queryRunner.query(`
      ALTER TABLE "law_documents"
        DROP CONSTRAINT "law_documents_chunker_version_check",
        DROP CONSTRAINT "law_documents_as_of_year_check",
        DROP COLUMN "chunker_version",
        DROP COLUMN "as_of_year",
        DROP COLUMN "norms_edition",
        DROP COLUMN "law_edition",
        DROP COLUMN "fetched_at"
    `);
  }
}
