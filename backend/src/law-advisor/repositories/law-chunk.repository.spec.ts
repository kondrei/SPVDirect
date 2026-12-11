import type { EntityManager, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { CHUNK_INSERT_BATCH_SIZE } from '../dto/law-advisor.constants.js';
import type { LawChunk } from '../law-chunk.entity.js';
import {
  formatVectorLiteral,
  LawChunkRepository,
  parseVectorLiteral,
} from './law-chunk.repository.js';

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

    expect(query).toHaveBeenCalledWith(expect.stringContaining('FROM "law_chunks"'), [
      3,
    ]);
    expect(map.get('h1')).toEqual([0.1, 0.2]);
  });

  it('replaces chunks inside a transaction with sequential multi-row placeholders and batches', async () => {
    const managerQuery = vi.fn().mockResolvedValue(undefined);
    const repo = new LawChunkRepository({} as Repository<LawChunk>);

    await repo.replaceForDocument({ query: managerQuery } as unknown as EntityManager, 5, [
      {
        documentId: 5,
        chunkIndex: 0,
        articleRef: 'Art. 319',
        headingPath: 'TITLUL VII',
        content: 'Text 1',
        contentHash: 'abc',
        embedding: [0.1, 0.2],
      },
      {
        documentId: 5,
        chunkIndex: 1,
        articleRef: 'Art. 320',
        headingPath: 'TITLUL VII',
        content: 'Text 2',
        contentHash: 'def',
        embedding: [0.3, 0.4],
      },
    ]);

    expect(managerQuery).toHaveBeenNthCalledWith(
      1,
      'DELETE FROM "law_chunks" WHERE "document_id" = $1',
      [5],
    );
    expect(managerQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining(
        '($1, $2, $3, $4, $5, $6, $7::vector), ($8, $9, $10, $11, $12, $13, $14::vector)',
      ),
      [
        5,
        0,
        'Art. 319',
        'TITLUL VII',
        'Text 1',
        'abc',
        '[0.1,0.2]',
        5,
        1,
        'Art. 320',
        'TITLUL VII',
        'Text 2',
        'def',
        '[0.3,0.4]',
      ],
    );

    managerQuery.mockClear();
    const manyChunks = Array.from({ length: CHUNK_INSERT_BATCH_SIZE + 1 }, (_, i) => ({
      documentId: 5,
      chunkIndex: i,
      articleRef: `Art. ${i + 1}`,
      headingPath: 'TITLUL I',
      content: `Text ${i}`,
      contentHash: `hash-${i}`,
      embedding: [0.1, 0.2],
    }));

    await repo.replaceForDocument(
      { query: managerQuery } as unknown as EntityManager,
      5,
      manyChunks,
    );

    expect(managerQuery).toHaveBeenCalledTimes(3);
    expect(managerQuery.mock.calls[1][1]).toHaveLength(
      CHUNK_INSERT_BATCH_SIZE * 7,
    );
    expect(managerQuery.mock.calls[2][1]).toHaveLength(7);
  });

  it('runs parameterized RRF hybrid search and maps raw rows to numbers', async () => {
    const query = vi.fn().mockResolvedValue([
      {
        chunkId: '11',
        documentId: '2',
        documentKey: 'cod_fiscal',
        documentTitle: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
        articleRef: 'Art. 319',
        headingPath: 'TITLUL VII',
        content: 'Factura se emite',
        score: '0.075',
      },
    ]);
    const repo = new LawChunkRepository({
      query,
    } as unknown as Repository<LawChunk>);

    const hits = await repo.hybridSearch([0.1, 0.2], 'termen factură', ['Art. 319'], 6);

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("websearch_to_tsquery('romanian', $2)"),
      ['[0.1,0.2]', 'termen factură', ['art. 319'], 20, 60, 0.05, 6],
    );
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toContain('$5::int');
    expect(sql).toContain('$6::numeric');
    expect(sql).toContain('ORDER BY c."document_id" ASC, c."chunk_index" ASC');
    expect(hits).toEqual([
      {
        chunkId: 11,
        documentId: 2,
        documentKey: 'cod_fiscal',
        documentTitle: 'Codul Fiscal',
        sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme.htm',
        articleRef: 'Art. 319',
        headingPath: 'TITLUL VII',
        content: 'Factura se emite',
        score: 0.075,
      },
    ]);
  });
});
