import type { EntityManager, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import {
  CHUNK_INSERT_BATCH_SIZE,
  TRANSITIONAL_SCORE_PENALTY,
} from '../dto/law-advisor.constants.js';
import { LawCode } from '../dto/law-advisor.enums.js';
import type { InsertLawChunkInput } from '../dto/law-advisor.types.js';
import type { LawChunk } from '../law-chunk.entity.js';
import {
  formatVectorLiteral,
  LawChunkRepository,
  parseVectorLiteral,
} from './law-chunk.repository.js';

function makeInsertChunk(
  overrides: Partial<InsertLawChunkInput> = {},
): InsertLawChunkInput {
  return {
    documentId: 5,
    chunkIndex: 0,
    lawCode: LawCode.CodFiscal,
    title: 'TITLUL VII',
    chapter: 'CAPITOLUL XII',
    section: '',
    articleRef: 'Art. 319',
    paragraphRef: 'alin. (16)',
    headingPath: 'TITLUL VII · CAPITOLUL XII',
    isMethodologicalNorm: false,
    isTransitional: false,
    referencedYears: [],
    effectiveFrom: null,
    effectiveTo: null,
    content: 'Text 1',
    contentHash: 'abc',
    embedding: [0.1, 0.2],
    ...overrides,
  };
}

describe('vector literal helpers', () => {
  it('formats and parses pgvector literals', () => {
    expect(formatVectorLiteral([0.1, -0.5, 1])).toBe('[0.1,-0.5,1]');
    expect(parseVectorLiteral('[0.1,-0.5,1]')).toEqual([0.1, -0.5, 1]);
  });

  it('rejects empty or non-finite vectors', () => {
    expect(() => formatVectorLiteral([])).toThrow(/empty/i);
    expect(() => formatVectorLiteral([0.1, Number.NaN])).toThrow(/non-finite/i);
  });
});

describe('LawChunkRepository', () => {
  it('loads existing chunk embeddings keyed by contentHash', async () => {
    const query = vi
      .fn()
      .mockResolvedValue([{ contentHash: 'h1', embeddingText: '[0.1,0.2]' }]);
    const repo = new LawChunkRepository({
      query,
    } as unknown as Repository<LawChunk>);

    const map = await repo.findEmbeddingsByHash(3);

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('FROM "law_chunks"'),
      [3],
    );
    expect(map.get('h1')).toEqual([0.1, 0.2]);
  });

  it('replaces chunks inside a transaction with structured/temporal metadata columns and batches', async () => {
    const managerQuery = vi.fn().mockResolvedValue(undefined);
    const repo = new LawChunkRepository({} as Repository<LawChunk>);

    await repo.replaceForDocument(
      { query: managerQuery } as unknown as EntityManager,
      5,
      [
        makeInsertChunk(),
        makeInsertChunk({
          chunkIndex: 1,
          lawCode: LawCode.NormeMetodologice,
          articleRef: 'Art. 320',
          paragraphRef: 'pct. 5 alin. (1)',
          isMethodologicalNorm: true,
          isTransitional: true,
          referencedYears: [2016],
          content: 'Text 2',
          contentHash: 'def',
          embedding: [0.3, 0.4],
        }),
      ],
    );

    expect(managerQuery).toHaveBeenNthCalledWith(
      1,
      'DELETE FROM "law_chunks" WHERE "document_id" = $1',
      [5],
    );
    expect(managerQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining(
        '($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::int[], $13::date, $14::date, $15, $16, $17::vector)',
      ),
      expect.arrayContaining([
        5,
        0,
        LawCode.CodFiscal,
        'Art. 319',
        'alin. (16)',
        '[0.1,0.2]',
        LawCode.NormeMetodologice,
        true,
        [2016],
        '[0.3,0.4]',
      ]),
    );

    managerQuery.mockClear();
    const manyChunks = Array.from(
      { length: CHUNK_INSERT_BATCH_SIZE + 1 },
      (_, i) =>
        makeInsertChunk({
          chunkIndex: i,
          articleRef: `Art. ${i + 1}`,
          content: `Text ${i}`,
          contentHash: `hash-${i}`,
        }),
    );

    await repo.replaceForDocument(
      { query: managerQuery } as unknown as EntityManager,
      5,
      manyChunks,
    );

    expect(managerQuery).toHaveBeenCalledTimes(3);
    expect(managerQuery.mock.calls[1][1]).toHaveLength(
      CHUNK_INSERT_BATCH_SIZE * 17,
    );
    expect(managerQuery.mock.calls[2][1]).toHaveLength(17);
  });

  it('runs parameterized RRF hybrid search with transitional penalty and maps provenance fields', async () => {
    const query = vi.fn().mockResolvedValue([
      {
        chunkId: '11',
        documentId: '2',
        documentKey: 'cod_fiscal',
        documentTitle: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
        sourceHash: 'sha-doc',
        documentFetchedAt: '2026-12-13T08:00:00.000Z',
        lawEdition: 'LEGEA nr. 204/2026',
        normsEdition: 'Hotărârea Guvernului nr. 602/2025',
        asOfYear: '2026',
        lawCode: LawCode.CodFiscal,
        title: 'TITLUL VII',
        chapter: 'CAPITOLUL XII',
        section: '',
        articleRef: 'Art. 319',
        paragraphRef: 'alin. (16)',
        headingPath: 'TITLUL VII · CAPITOLUL XII',
        isMethodologicalNorm: false,
        isTransitional: false,
        referencedYears: ['2026'],
        effectiveFrom: null,
        effectiveTo: null,
        content: 'Factura se emite',
        contentHash: 'chunk-sha',
        score: '0.075',
      },
    ]);
    const repo = new LawChunkRepository({
      query,
    } as unknown as Repository<LawChunk>);

    const hits = await repo.hybridSearch(
      [0.1, 0.2],
      'termen factură 2026',
      ['Art. 319'],
      8,
      [2026],
    );

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("websearch_to_tsquery('romanian', $2)"),
      [
        '[0.1,0.2]',
        'termen factură 2026',
        ['art. 319'],
        20,
        60,
        0.05,
        8,
        [2026],
        TRANSITIONAL_SCORE_PENALTY,
      ],
    );
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toContain('c."is_transitional"');
    expect(sql).toContain('$8::int[]');
    expect(sql).toContain('$9::numeric');
    expect(hits).toEqual([
      {
        chunkId: 11,
        documentId: 2,
        documentKey: 'cod_fiscal',
        documentTitle: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm#A319',
        sourceHash: 'sha-doc',
        documentFetchedAt: new Date('2026-12-13T08:00:00.000Z'),
        lawEdition: 'LEGEA nr. 204/2026',
        normsEdition: 'Hotărârea Guvernului nr. 602/2025',
        asOfYear: 2026,
        lawCode: LawCode.CodFiscal,
        title: 'TITLUL VII',
        chapter: 'CAPITOLUL XII',
        section: '',
        articleRef: 'Art. 319',
        paragraphRef: 'alin. (16)',
        headingPath: 'TITLUL VII · CAPITOLUL XII',
        isMethodologicalNorm: false,
        isTransitional: false,
        referencedYears: [2026],
        effectiveFrom: null,
        effectiveTo: null,
        content: 'Factura se emite',
        contentHash: 'chunk-sha',
        score: 0.075,
      },
    ]);
  });
});
