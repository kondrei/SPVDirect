import { describe, expect, it, vi } from 'vitest';
import type { QueryRunner } from 'typeorm';
import { LawAdvisorProvenance1793000000000 } from './1793000000000-LawAdvisorProvenance.js';

function run(direction: 'up' | 'down') {
  const query = vi.fn();
  return new LawAdvisorProvenance1793000000000()
    [direction]({ query } as unknown as QueryRunner)
    .then(() =>
      query.mock.calls.map((c) => String(c[0]).replaceAll(/\s+/g, ' ').trim()),
    );
}

describe('LawAdvisorProvenance1793000000000', () => {
  it('adds provenance and temporal metadata columns and creates law_ingestion_runs', async () => {
    const queries = await run('up');

    expect(queries).toHaveLength(5);
    expect(queries[0]).toContain('ALTER TABLE "law_documents"');
    expect(queries[0]).toContain(
      'ADD COLUMN "fetched_at" timestamptz NOT NULL DEFAULT now()',
    );
    expect(queries[0]).toContain('ADD COLUMN "law_edition" text');
    expect(queries[0]).toContain('ADD COLUMN "norms_edition" text');
    expect(queries[0]).toContain('ADD COLUMN "as_of_year" integer');
    expect(queries[0]).toContain(
      'ADD COLUMN "chunker_version" integer NOT NULL DEFAULT 0',
    );
    expect(queries[0]).toContain(
      'CONSTRAINT "law_documents_as_of_year_check"',
    );
    expect(queries[0]).toContain(
      'CONSTRAINT "law_documents_chunker_version_check"',
    );

    expect(queries[1]).toBe(
      'UPDATE "law_documents" SET "fetched_at" = "ingested_at"',
    );

    expect(queries[2]).toContain('ALTER TABLE "law_chunks"');
    expect(queries[2]).toContain(
      `ADD COLUMN "law_code" text NOT NULL DEFAULT 'Legea nr. 227/2015'`,
    );
    expect(queries[2]).toContain(`ADD COLUMN "title" text NOT NULL DEFAULT ''`);
    expect(queries[2]).toContain(
      `ADD COLUMN "chapter" text NOT NULL DEFAULT ''`,
    );
    expect(queries[2]).toContain(
      `ADD COLUMN "section" text NOT NULL DEFAULT ''`,
    );
    expect(queries[2]).toContain('ADD COLUMN "paragraph_ref" text');
    expect(queries[2]).toContain(
      'ADD COLUMN "is_methodological_norm" boolean NOT NULL DEFAULT false',
    );
    expect(queries[2]).toContain(
      'ADD COLUMN "is_transitional" boolean NOT NULL DEFAULT false',
    );
    expect(queries[2]).toContain(
      `ADD COLUMN "referenced_years" integer[] NOT NULL DEFAULT '{}'::integer[]`,
    );
    expect(queries[2]).toContain('ADD COLUMN "effective_from" date');
    expect(queries[2]).toContain('ADD COLUMN "effective_to" date');

    expect(queries[3]).toContain('CREATE TABLE "law_ingestion_runs"');
    expect(queries[3]).toContain(
      '"id" integer GENERATED ALWAYS AS IDENTITY NOT NULL',
    );
    for (const col of [
      '"document_key" text NOT NULL',
      '"source_url" text NOT NULL',
      '"source_hash" text',
      '"fetched_at" timestamptz NOT NULL DEFAULT now()',
      '"law_edition" text',
      '"norms_edition" text',
      '"as_of_year" integer',
      '"chunker_version" integer NOT NULL',
      '"outcome" text NOT NULL',
      '"total_chunks" integer NOT NULL DEFAULT 0',
      '"embedded_chunks" integer NOT NULL DEFAULT 0',
      '"reused_chunks" integer NOT NULL DEFAULT 0',
      '"dropped_chunks" integer NOT NULL DEFAULT 0',
      '"error_message" text',
      '"created_at" timestamptz NOT NULL DEFAULT now()',
    ]) {
      expect(queries[3]).toContain(col);
    }
    expect(queries[3]).toContain(
      'CONSTRAINT "law_ingestion_runs_pkey" PRIMARY KEY ("id")',
    );
    expect(queries[3]).toContain(
      `CONSTRAINT "law_ingestion_runs_outcome_check" CHECK ("outcome" IN ('unchanged', 'reindexed', 'dry_run', 'failed'))`,
    );
    expect(queries[3]).toContain(
      'CONSTRAINT "law_ingestion_runs_chunker_version_check" CHECK ("chunker_version" >= 0)',
    );
    expect(queries[3]).toContain(
      'CONSTRAINT "law_ingestion_runs_counts_check"',
    );
    expect(queries[3]).toContain(
      'CONSTRAINT "law_ingestion_runs_as_of_year_check"',
    );

    expect(queries[4]).toBe(
      'CREATE INDEX "idx_law_ingestion_runs_document_key_created_at" ON "law_ingestion_runs" ("document_key", "created_at" DESC, "id" DESC)',
    );
  });

  it('reverts law_ingestion_runs and drops added columns and constraints in reverse order', async () => {
    const queries = await run('down');

    expect(queries).toHaveLength(4);
    expect(queries[0]).toBe(
      'DROP INDEX "idx_law_ingestion_runs_document_key_created_at"',
    );
    expect(queries[1]).toBe('DROP TABLE "law_ingestion_runs"');
    expect(queries[2]).toContain('ALTER TABLE "law_chunks"');
    for (const col of [
      'effective_to',
      'effective_from',
      'referenced_years',
      'is_transitional',
      'is_methodological_norm',
      'paragraph_ref',
      'section',
      'chapter',
      'title',
      'law_code',
    ]) {
      expect(queries[2]).toContain(`DROP COLUMN "${col}"`);
    }
    expect(queries[3]).toContain('ALTER TABLE "law_documents"');
    expect(queries[3]).toContain(
      'DROP CONSTRAINT "law_documents_chunker_version_check"',
    );
    expect(queries[3]).toContain(
      'DROP CONSTRAINT "law_documents_as_of_year_check"',
    );
    for (const col of [
      'chunker_version',
      'as_of_year',
      'norms_edition',
      'law_edition',
      'fetched_at',
    ]) {
      expect(queries[3]).toContain(`DROP COLUMN "${col}"`);
    }
  });
});
