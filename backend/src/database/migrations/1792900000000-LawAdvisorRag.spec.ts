import { describe, expect, it, vi } from 'vitest';
import type { QueryRunner } from 'typeorm';
import { LawAdvisorRag1792900000000 } from './1792900000000-LawAdvisorRag.js';

function run(direction: 'up' | 'down') {
  const query = vi.fn();
  return new LawAdvisorRag1792900000000()
    [direction]({ query } as unknown as QueryRunner)
    .then(() =>
      query.mock.calls.map((c) => String(c[0]).replaceAll(/\s+/g, ' ').trim()),
    );
}

describe('LawAdvisorRag1792900000000', () => {
  it('enables pgvector and creates law_documents, law_chunks and indexes', async () => {
    const queries = await run('up');

    expect(queries).toHaveLength(6);
    expect(queries[0]).toBe('CREATE EXTENSION IF NOT EXISTS "vector"');
    expect(queries[1]).toContain('CREATE TABLE "law_documents"');
    expect(queries[1]).toContain(
      '"id" integer GENERATED ALWAYS AS IDENTITY NOT NULL',
    );
    expect(queries[1]).toContain(
      `"embedding_provider" text NOT NULL DEFAULT 'gemini'`,
    );
    expect(queries[1]).toContain(
      'CONSTRAINT "law_documents_key_unique" UNIQUE ("key")',
    );
    expect(queries[1]).toContain(
      `CONSTRAINT "law_documents_embedding_provider_check" CHECK ("embedding_provider" IN ('gemini'))`,
    );
    expect(queries[1]).toContain(
      'CONSTRAINT "law_documents_embedding_dimensions_check" CHECK ("embedding_dimensions" > 0)',
    );
    expect(queries[1]).toContain(
      'CONSTRAINT "law_documents_chunk_count_check" CHECK ("chunk_count" >= 0)',
    );
    expect(queries[2]).toContain('CREATE TABLE "law_chunks"');
    expect(queries[2]).toContain('"embedding" vector(768) NOT NULL');
    expect(queries[2]).toContain(
      '"search_vector" tsvector GENERATED ALWAYS AS ( to_tsvector( \'romanian\'',
    );
    expect(queries[2]).toContain(') STORED');
    expect(queries[2]).toContain(
      'CONSTRAINT "law_chunks_document_chunk_unique" UNIQUE ("document_id", "chunk_index")',
    );
    expect(queries[2]).toContain(
      'CONSTRAINT "law_chunks_chunk_index_check" CHECK ("chunk_index" >= 0)',
    );
    expect(queries[2]).toContain(
      'CONSTRAINT "fk_law_chunks_document" FOREIGN KEY ("document_id") REFERENCES "law_documents" ("id") ON DELETE CASCADE',
    );
    expect(queries[3]).toBe(
      'CREATE INDEX "idx_law_chunks_article_ref_lower" ON "law_chunks" (lower("article_ref")) WHERE "article_ref" IS NOT NULL',
    );
    expect(queries[4]).toContain(
      'CREATE INDEX "idx_law_chunks_search_vector" ON "law_chunks" USING GIN ("search_vector")',
    );
    expect(queries[5]).toContain(
      'CREATE INDEX "idx_law_chunks_embedding_hnsw" ON "law_chunks" USING hnsw ("embedding" vector_cosine_ops)',
    );
  });

  it('drops law_chunks before law_documents on revert', async () => {
    expect(await run('down')).toEqual([
      'DROP TABLE "law_chunks"',
      'DROP TABLE "law_documents"',
    ]);
  });
});
