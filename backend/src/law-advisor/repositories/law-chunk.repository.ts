import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager } from 'typeorm';
import {
  ARTICLE_EXACT_BOOST,
  CHUNK_INSERT_BATCH_SIZE,
  HYBRID_CANDIDATE_LIMIT,
  RRF_K,
  TRANSITIONAL_SCORE_PENALTY,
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
          `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8}, $${offset + 9}, $${offset + 10}, $${offset + 11}, $${offset + 12}::int[], $${offset + 13}::date, $${offset + 14}::date, $${offset + 15}, $${offset + 16}, $${offset + 17}::vector)`,
        );
        params.push(
          chunk.documentId,
          chunk.chunkIndex,
          chunk.lawCode,
          chunk.title,
          chunk.chapter,
          chunk.section,
          chunk.articleRef,
          chunk.paragraphRef,
          chunk.headingPath,
          chunk.isMethodologicalNorm,
          chunk.isTransitional,
          chunk.referencedYears,
          chunk.effectiveFrom,
          chunk.effectiveTo,
          chunk.content,
          chunk.contentHash,
          formatVectorLiteral(chunk.embedding),
        );
      }

      await manager.query(
        `INSERT INTO "law_chunks"
          ("document_id", "chunk_index", "law_code", "title", "chapter", "section", "article_ref", "paragraph_ref", "heading_path", "is_methodological_norm", "is_transitional", "referenced_years", "effective_from", "effective_to", "content", "content_hash", "embedding")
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
    questionYears: readonly number[] = [],
  ): Promise<HybridSearchHit[]> {
    const vectorLiteral = formatVectorLiteral(queryEmbedding);
    const normalizedRefs = articleRefs.map((ref) => ref.toLowerCase());
    const candidateLimit = Math.max(HYBRID_CANDIDATE_LIMIT, limit * 2);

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
              d."source_hash" AS "sourceHash",
              d."fetched_at" AS "documentFetchedAt",
              d."law_edition" AS "lawEdition",
              d."norms_edition" AS "normsEdition",
              d."as_of_year" AS "asOfYear",
              c."law_code" AS "lawCode",
              c."title" AS "title",
              c."chapter" AS "chapter",
              c."section" AS "section",
              c."article_ref" AS "articleRef",
              c."paragraph_ref" AS "paragraphRef",
              c."heading_path" AS "headingPath",
              c."is_methodological_norm" AS "isMethodologicalNorm",
              c."is_transitional" AS "isTransitional",
              c."referenced_years" AS "referencedYears",
              c."effective_from"::text AS "effectiveFrom",
              c."effective_to"::text AS "effectiveTo",
              c."content" AS "content",
              c."content_hash" AS "contentHash",
              (
                COALESCE(1.0 / ($5::int + v.r), 0.0) +
                COALESCE(1.0 / ($5::int + f.r), 0.0) +
                CASE WHEN a."id" IS NOT NULL THEN $6::numeric ELSE 0.0 END -
                CASE
                  WHEN c."is_transitional" AND NOT (c."referenced_years" && $8::int[])
                  THEN $9::numeric
                  ELSE 0.0
                END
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
        candidateLimit,
        RRF_K,
        ARTICLE_EXACT_BOOST,
        limit,
        questionYears,
        TRANSITIONAL_SCORE_PENALTY,
      ],
    )) as HybridSearchRawRow[];

    return rows.map((row) => ({
      chunkId: Number(row.chunkId),
      documentId: Number(row.documentId),
      documentKey: row.documentKey,
      documentTitle: row.documentTitle,
      sourceUrl: `${row.sourceUrl}#A${row.articleRef?.split(' ').pop() ?? ''}`,
      sourceHash: row.sourceHash,
      documentFetchedAt:
        row.documentFetchedAt instanceof Date
          ? row.documentFetchedAt
          : new Date(row.documentFetchedAt),
      lawEdition: row.lawEdition,
      normsEdition: row.normsEdition,
      asOfYear: row.asOfYear === null ? null : Number(row.asOfYear),
      lawCode: row.lawCode,
      title: row.title,
      chapter: row.chapter,
      section: row.section,
      articleRef: row.articleRef,
      paragraphRef: row.paragraphRef,
      headingPath: row.headingPath,
      isMethodologicalNorm: Boolean(row.isMethodologicalNorm),
      isTransitional: Boolean(row.isTransitional),
      referencedYears: (row.referencedYears ?? []).map((year) => Number(year)),
      effectiveFrom: row.effectiveFrom,
      effectiveTo: row.effectiveTo,
      content: row.content,
      contentHash: row.contentHash,
      score: Number(row.score),
    }));
  }
}
