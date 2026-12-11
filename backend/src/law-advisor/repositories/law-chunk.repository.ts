import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager } from 'typeorm';
import {
  ARTICLE_EXACT_BOOST,
  CHUNK_INSERT_BATCH_SIZE,
  HYBRID_CANDIDATE_LIMIT,
  RRF_K,
} from '../dto/law-advisor.constants.js';
import type {
  ExistingChunkEmbeddingRow,
  HybridSearchHit,
  HybridSearchRawRow,
  InsertLawChunkInput,
} from '../dto/law-advisor.types.js';
import { LawChunk } from '../law-chunk.entity.js';

export function formatVectorLiteral(values: number[]): string {
  if (values.length === 0) {
    throw new Error('Embedding vector cannot be empty');
  }
  const formatted = values.map((value) => {
    if (!Number.isFinite(value)) {
      throw new Error('Embedding vector contains a non-finite number');
    }
    return String(value);
  });
  return `[${formatted.join(',')}]`;
}

export function parseVectorLiteral(literal: string): number[] {
  const trimmed = literal.trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!trimmed) return [];
  return trimmed.split(',').map((part) => Number(part));
}

@Injectable()
export class LawChunkRepository {
  constructor(
    @InjectRepository(LawChunk)
    private readonly lawChunkRepository: Repository<LawChunk>,
  ) {}

  async findEmbeddingsByHash(
    documentId: number,
  ): Promise<Map<string, number[]>> {
    const rows = (await this.lawChunkRepository.query(
      `SELECT "content_hash" AS "contentHash", "embedding"::text AS "embeddingText"
       FROM "law_chunks"
       WHERE "document_id" = $1`,
      [documentId],
    )) as ExistingChunkEmbeddingRow[];

    const result = new Map<string, number[]>();
    for (const row of rows) {
      if (!result.has(row.contentHash)) {
        result.set(row.contentHash, parseVectorLiteral(row.embeddingText));
      }
    }
    return result;
  }

  async replaceForDocument(
    manager: EntityManager,
    documentId: number,
    chunks: InsertLawChunkInput[],
  ): Promise<void> {
    await manager.query(`DELETE FROM "law_chunks" WHERE "document_id" = $1`, [
      documentId,
    ]);

    for (let start = 0; start < chunks.length; start += CHUNK_INSERT_BATCH_SIZE) {
      const batch = chunks.slice(start, start + CHUNK_INSERT_BATCH_SIZE);
      const placeholders: string[] = [];
      const params: unknown[] = [];

      for (const chunk of batch) {
        const offset = params.length;
        placeholders.push(
          `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}::vector)`,
        );
        params.push(
          chunk.documentId,
          chunk.chunkIndex,
          chunk.articleRef,
          chunk.headingPath,
          chunk.content,
          chunk.contentHash,
          formatVectorLiteral(chunk.embedding),
        );
      }

      await manager.query(
        `INSERT INTO "law_chunks"
          ("document_id", "chunk_index", "article_ref", "heading_path", "content", "content_hash", "embedding")
         VALUES ${placeholders.join(', ')}`,
        params,
      );
    }
  }

  async hybridSearch(
    queryEmbedding: number[],
    queryText: string,
    articleRefs: string[],
    limit: number,
  ): Promise<HybridSearchHit[]> {
    const vectorLiteral = formatVectorLiteral(queryEmbedding);
    const normalizedRefs = articleRefs.map((ref) => ref.toLowerCase());

    const rows = (await this.lawChunkRepository.query(
      `WITH vec_ranks AS (
         SELECT c."id",
                ROW_NUMBER() OVER (ORDER BY c."embedding" <=> $1::vector ASC) AS r
         FROM "law_chunks" c
         ORDER BY c."embedding" <=> $1::vector ASC
         LIMIT $4
       ),
       fts_ranks AS (
         SELECT c."id",
                ROW_NUMBER() OVER (
                  ORDER BY ts_rank_cd(c."search_vector", websearch_to_tsquery('romanian', $2)) DESC
                ) AS r
         FROM "law_chunks" c
         WHERE c."search_vector" @@ websearch_to_tsquery('romanian', $2)
         ORDER BY ts_rank_cd(c."search_vector", websearch_to_tsquery('romanian', $2)) DESC
         LIMIT $4
       ),
       article_hits AS (
         SELECT c."id"
         FROM "law_chunks" c
         WHERE cardinality($3::text[]) > 0
           AND c."article_ref" IS NOT NULL
           AND lower(c."article_ref") = ANY($3::text[])
         ORDER BY c."document_id" ASC, c."chunk_index" ASC
         LIMIT $4
       ),
       candidate_ids AS (
         SELECT "id" FROM vec_ranks
         UNION
         SELECT "id" FROM fts_ranks
         UNION
         SELECT "id" FROM article_hits
       )
       SELECT c."id" AS "chunkId",
              c."document_id" AS "documentId",
              d."key" AS "documentKey",
              d."title" AS "documentTitle",
              d."source_url" AS "sourceUrl",
              c."article_ref" AS "articleRef",
              c."heading_path" AS "headingPath",
              c."content" AS "content",
              (
                COALESCE(1.0 / ($5::int + v.r), 0.0) +
                COALESCE(1.0 / ($5::int + f.r), 0.0) +
                CASE WHEN a."id" IS NOT NULL THEN $6::numeric ELSE 0.0 END
              ) AS "score"
       FROM candidate_ids ids
       JOIN "law_chunks" c ON c."id" = ids."id"
       JOIN "law_documents" d ON d."id" = c."document_id"
       LEFT JOIN vec_ranks v ON v."id" = ids."id"
       LEFT JOIN fts_ranks f ON f."id" = ids."id"
       LEFT JOIN article_hits a ON a."id" = ids."id"
       ORDER BY "score" DESC, c."document_id" ASC, c."chunk_index" ASC
       LIMIT $7`,
      [
        vectorLiteral,
        queryText,
        normalizedRefs,
        HYBRID_CANDIDATE_LIMIT,
        RRF_K,
        ARTICLE_EXACT_BOOST,
        limit,
      ],
    )) as HybridSearchRawRow[];

    return rows.map((row) => ({
      chunkId: Number(row.chunkId),
      documentId: Number(row.documentId),
      documentKey: row.documentKey,
      documentTitle: row.documentTitle,
      sourceUrl: row.sourceUrl,
      articleRef: row.articleRef,
      headingPath: row.headingPath,
      content: row.content,
      score: Number(row.score),
    }));
  }
}
