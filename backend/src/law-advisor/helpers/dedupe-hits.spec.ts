import { describe, expect, it } from 'vitest';
import { LawCode, LawDocumentKey } from '../dto/law-advisor.enums.js';
import type { HybridSearchHit } from '../dto/law-advisor.types.js';
import { dedupeHits } from './dedupe-hits.js';

function makeHit(overrides: Partial<HybridSearchHit>): HybridSearchHit {
  return {
    chunkId: 1,
    documentId: 1,
    documentKey: LawDocumentKey.CodFiscal,
    documentTitle: 'Codul Fiscal',
    sourceUrl: 'https://static.anaf.ro/Cod_fiscal_norme_2023.htm',
    sourceHash: 'doc-hash',
    documentFetchedAt: new Date('2026-12-12T10:00:00.000Z'),
    lawEdition: 'LEGEA nr. 204/2026',
    normsEdition: 'HG nr. 602/2025',
    asOfYear: 2026,
    lawCode: LawCode.CodFiscal,
    title: 'TITLUL III',
    chapter: '',
    section: '',
    articleRef: 'Art. 52',
    paragraphRef: 'alin. (1)',
    headingPath: 'TITLUL III',
    isMethodologicalNorm: false,
    isTransitional: false,
    referencedYears: [],
    effectiveFrom: null,
    effectiveTo: null,
    content:
      '[Legea nr. 227/2015 · TITLUL III · Art. 52 · alin. (1)]\n(1) Plafonul este 100.000 euro.',
    contentHash: 'h-default',
    score: 0.08,
    ...overrides,
  };
}

describe('dedupeHits', () => {
  it('drops duplicate contentHash hits and overlapping substring slices of the same article', () => {
    const primary = makeHit({
      chunkId: 1,
      contentHash: 'h1',
      content:
        '[Legea nr. 227/2015 · Art. 52]\n(1) Dacă o microîntreprindere realizează venituri mai mari de 100.000 euro, datorează impozit pe profit.\n(2) Termenul se verifică trimestrial.',
    });
    const exactDup = makeHit({
      chunkId: 2,
      contentHash: 'h1',
      content: primary.content,
    });
    const substringDup = makeHit({
      chunkId: 3,
      contentHash: 'h3',
      content:
        '[Legea nr. 227/2015 · Art. 52 · alin. (1)]\n(1) Dacă o microîntreprindere realizează venituri mai mari de 100.000 euro, datorează impozit pe profit.',
    });

    const result = dedupeHits([primary, exactDup, substringDup], 4);
    expect(result.map((hit) => hit.chunkId)).toEqual([1]);
  });

  it('caps Code chunks per article while still allowing paired Norme metodologice chunks for the same article', () => {
    const law1 = makeHit({
      chunkId: 1,
      contentHash: 'h1',
      content: '[P]\n(1) Prima regulă fiscală distinctă pentru ieșire din sistem.',
    });
    const law2 = makeHit({
      chunkId: 2,
      contentHash: 'h2',
      content: '[P]\n(3) A doua regulă fiscală privind condiția salariatului.',
    });
    const law3 = makeHit({
      chunkId: 3,
      contentHash: 'h3',
      content: '[P]\n(6) A treia regulă fiscală privind calculul trimestrial.',
    });
    const norm1 = makeHit({
      chunkId: 4,
      contentHash: 'h4',
      isMethodologicalNorm: true,
      lawCode: LawCode.NormeMetodologice,
      content:
        '[Norme]\n5. (1) În aplicarea art. 52 din Codul fiscal, veniturile se cumulează.',
    });

    const result = dedupeHits([law1, law2, law3, norm1], 5, 2);
    expect(result.map((hit) => hit.chunkId)).toEqual([1, 2, 4]);
  });
});
