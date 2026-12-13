import type { MigrationInterface, QueryRunner } from 'typeorm';

export class LawAdvisorRag1792900000000 implements MigrationInterface {
  name = 'LawAdvisorRag1792900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "vector"`);

    await queryRunner.query(`
      CREATE TABLE "law_documents" (
        "id" integer GENERATED ALWAYS AS IDENTITY NOT NULL,
        "key" text NOT NULL,
        "title" text NOT NULL,
        "source_url" text NOT NULL,
        "source_hash" text NOT NULL,
        "embedding_provider" text NOT NULL DEFAULT 'gemini',
        "embedding_model" text NOT NULL,
        "embedding_dimensions" integer NOT NULL,
        "chunk_count" integer NOT NULL DEFAULT 0,
        "ingested_at" timestamptz NOT NULL DEFAULT now(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "law_documents_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "law_documents_key_unique" UNIQUE ("key"),
        CONSTRAINT "law_documents_embedding_provider_check" CHECK ("embedding_provider" IN ('gemini')),
        CONSTRAINT "law_documents_embedding_dimensions_check" CHECK ("embedding_dimensions" > 0),
        CONSTRAINT "law_documents_chunk_count_check" CHECK ("chunk_count" >= 0)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "law_chunks" (
        "id" integer GENERATED ALWAYS AS IDENTITY NOT NULL,
        "document_id" integer NOT NULL,
        "chunk_index" integer NOT NULL,
        "article_ref" text,
        "heading_path" text NOT NULL,
        "content" text NOT NULL,
        "content_hash" text NOT NULL,
        "embedding" vector(768) NOT NULL,
        "search_vector" tsvector GENERATED ALWAYS AS (
          to_tsvector(
            'romanian',
            coalesce("article_ref", '') || ' ' || "heading_path" || ' ' || "content"
          )
        ) STORED,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "law_chunks_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "law_chunks_document_chunk_unique" UNIQUE ("document_id", "chunk_index"),
        CONSTRAINT "law_chunks_chunk_index_check" CHECK ("chunk_index" >= 0),
        CONSTRAINT "fk_law_chunks_document" FOREIGN KEY ("document_id") REFERENCES "law_documents" ("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_law_chunks_article_ref_lower"
      ON "law_chunks" (lower("article_ref"))
      WHERE "article_ref" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_law_chunks_search_vector"
      ON "law_chunks" USING GIN ("search_vector")
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_law_chunks_embedding_hnsw"
      ON "law_chunks" USING hnsw ("embedding" vector_cosine_ops)
      WITH (m = 16, ef_construction = 64)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "law_chunks"`);
    await queryRunner.query(`DROP TABLE "law_documents"`);
  }
}
