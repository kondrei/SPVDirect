import { describe, expect, it } from 'vitest';
import { ANAF_COD_FISCAL_2026_EXCERPT_HTML } from '../../testing/law-html-fixture.js';
import { MAX_CHUNK_CHARS } from '../dto/law-advisor.constants.js';
import { LawCode } from '../dto/law-advisor.enums.js';
import { LawChunkerService } from './law-chunker.service.js';

describe('LawChunkerService', () => {
  const service = new LawChunkerService();

  it('splits ANAF HTML by Titlu, Capitol and Articol while separating paired Norme metodologice into flagged chunks', () => {
    const html = `
      <html>
        <head><style>.x { color: red; }</style><script>alert(1)</script></head>
        <body>
          <p>TITLUL VII - Taxa pe valoarea adăugată</p>
          <p>CAPITOLUL XII - Obligații</p>
          <p>ART. 319 - Facturarea</p>
          <p>(16) Pentru livrările de bunuri, factura se emite până în cea de-a 15-a zi a lunii următoare.</p>
          <p>Norme metodologice: Factura poate fi emisă și electronic prin sistemul RO e-Factura.</p>
          <p>ART. 320 - Evidența operațiunilor</p>
          <p>(1) Persoanele impozabile trebuie să țină evidențe corecte.</p>
        </body>
      </html>
    `;

    const chunks = service.chunkHtml(html);

    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toMatchObject({
      chunkIndex: 0,
      lawCode: LawCode.CodFiscal,
      articleRef: 'Art. 319',
      paragraphRef: 'alin. (16)',
      isMethodologicalNorm: false,
      headingPath:
        'TITLUL VII - Taxa pe valoarea adăugată · CAPITOLUL XII - Obligații',
    });
    expect(chunks[0].content).not.toContain('Norme metodologice:');
    expect(chunks[0].content).not.toContain('alert(1)');
    expect(chunks[0].contentHash).toMatch(/^[a-f0-9]{64}$/);

    expect(chunks[1]).toMatchObject({
      chunkIndex: 1,
      lawCode: LawCode.NormeMetodologice,
      articleRef: 'Art. 319',
      isMethodologicalNorm: true,
      headingPath:
        'TITLUL VII - Taxa pe valoarea adăugată · CAPITOLUL XII - Obligații',
    });
    expect(chunks[1].content).toContain('RO e-Factura');

    expect(chunks[2]).toMatchObject({
      chunkIndex: 2,
      lawCode: LawCode.CodFiscal,
      articleRef: 'Art. 320',
      paragraphRef: 'alin. (1)',
      isMethodologicalNorm: false,
      headingPath:
        'TITLUL VII - Taxa pe valoarea adăugată · CAPITOLUL XII - Obligații',
    });
  });

  it('eliminates TOC/header-only chunks (bare ART. 47 / ART. 48), preserves superscripts (Art. 54^1, alin. 5^1), strips ACTE NORMATIVE noise, and parses the 2026 edition', () => {
    const parsed = service.parseHtml(ANAF_COD_FISCAL_2026_EXCERPT_HTML);

    expect(parsed.edition).toEqual({
      lawEdition: 'LEGEA nr. 204/2026',
      normsEdition: 'Hotărârea Guvernului nr. 602/2025',
      asOfYear: 2026,
    });
    expect(parsed.droppedChunks).toBeGreaterThanOrEqual(4);

    // No bare TOC / repealed header-only chunk is emitted
    for (const chunk of parsed.chunks) {
      expect(chunk.articleRef).not.toBe('Art. 48');
      expect(chunk.articleRef).not.toBe('Art. 160');
      expect(chunk.content).not.toContain('OMFP_1098_2016');
      expect(chunk.content).not.toContain('Ascultă');
    }

    const art47 = parsed.chunks.find((c) => c.articleRef === 'Art. 47');
    expect(art47).toBeDefined();
    expect(art47?.title).toBe(
      'TITLUL III - Impozitul pe venitul microîntreprinderilor',
    );
    // Internal jump link `<a href="#B47">Norme metodologice</a>` stripped
    expect(art47?.content).not.toMatch(/100\.000 euro\.\s*Norme metodologice/);

    // Multi-condition Art. 52 alin. (1) stays intact with both revenue and consultancy/management conditions
    const art52Law = parsed.chunks.find(
      (c) => c.articleRef === 'Art. 52' && !c.isMethodologicalNorm,
    );
    expect(art52Law).toBeDefined();
    expect(art52Law?.paragraphRef).toBe('alin. (1)-(5^1)');
    expect(art52Law?.content).toContain('venituri mai mari de 100.000 euro');
    expect(art52Law?.content).toContain(
      'ponderea veniturilor realizate din consultanță și/sau management în veniturile totale este de peste 20% inclusiv',
    );

    // Superscript article with duplicated ANAF prefix `ART. 54^1 ART. 54^1` is parsed and flagged transitional
    const art54_1 = parsed.chunks.find((c) => c.articleRef === 'Art. 54^1');
    expect(art54_1).toBeDefined();
    expect(art54_1?.isTransitional).toBe(true);
    expect(art54_1?.referencedYears).toEqual([2025, 2026]);

    // Part 2 Norme metodologice point linked to Art. 52
    const art52Norm = parsed.chunks.find(
      (c) => c.articleRef === 'Art. 52' && c.isMethodologicalNorm,
    );
    expect(art52Norm).toMatchObject({
      lawCode: LawCode.NormeMetodologice,
      articleRef: 'Art. 52',
      paragraphRef: 'pct. 5 alin. (1)',
      isMethodologicalNorm: true,
    });
  });

  it('handles malformed unclosed ANAF superscript tags (e.g. 136<sup>9<sup>) without swallowing paragraph text', () => {
    const html = `
      <body>
        <p>NORME METODOLOGICE</p>
        <p>TITLUL VIII - Accize</p>
        <p>136<sup>9<sup>. (1) În aplicarea prevederilor art. 414<sup>1</sup> din Codul fiscal, atestatul se emite electronic.</sup></sup></p>
      </body>
    `;

    const chunks = service.chunkHtml(html);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({
      articleRef: 'Art. 414^1',
      paragraphRef: 'pct. 136^9 alin. (1)',
      isMethodologicalNorm: true,
    });
    expect(chunks[0].content).toContain('136^9. (1) În aplicarea');
  });

  it('preserves text in tables, nested lists, and divs without dropping sibling content', () => {
    const html = `
      <body>
        <div>TITLUL VII - TVA</div>
        <table>
          <tr><td>ART. 319 - Facturarea</td><td><p>Termenul este ziua 15.</p></td></tr>
        </table>
        <ul>
          <li>Obligații generale<ul><li>Emitere factură</li></ul></li>
        </ul>
      </body>
    `;

    const chunks = service.chunkHtml(html);

    expect(chunks).toHaveLength(1);
    expect(chunks[0].articleRef).toBe('Art. 319');
    expect(chunks[0].content).toContain('Termenul este ziua 15.');
    expect(chunks[0].content).toContain('Obligații generale');
    expect(chunks[0].content).toContain('Emitere factură');
  });

  it('does not misclassify inline prose cross-references as new headings or articles', () => {
    const html = `
      <body>
        <p>TITLUL VII - TVA</p>
        <p>ART. 319 - Facturarea</p>
        <p>Art. 280 alin. (2) se aplică în mod corespunzător facturilor emise.</p>
        <p>Titlul VII reglementează taxa pe valoarea adăugată în România.</p>
      </body>
    `;

    const chunks = service.chunkHtml(html);

    expect(chunks).toHaveLength(1);
    expect(chunks[0].articleRef).toBe('Art. 319');
    expect(chunks[0].headingPath).toBe('TITLUL VII - TVA');
    expect(chunks[0].content).toContain('Art. 280 alin. (2) se aplică');
    expect(chunks[0].content).toContain('Titlul VII reglementează');
  });

  it('recognizes Title-Case and all-caps Romanian Titlul, Capitolul, Secțiunea, and Art. headings (including inline single-line articles)', () => {
    const html = `
      <body>
        <p>Titlul VII - Taxa pe valoarea adăugată</p>
        <p>Capitolul XII - Obligații</p>
        <p>Secțiunea a 2-a - Facturarea</p>
        <p>Art. 319 - Facturarea</p>
        <p>(1) Factura conține elementele obligatorii.</p>
        <p>SECȚIUNEA A 2-A - EVIDENȚE</p>
        <p>Art. 320. - (1) Evidența operațiunilor impozabile.</p>
      </body>
    `;

    const chunks = service.chunkHtml(html);

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toMatchObject({
      articleRef: 'Art. 319',
      paragraphRef: 'alin. (1)',
      headingPath:
        'Titlul VII - Taxa pe valoarea adăugată · Capitolul XII - Obligații · Secțiunea a 2-a - Facturarea',
    });
    expect(chunks[1]).toMatchObject({
      articleRef: 'Art. 320',
      paragraphRef: 'alin. (1)',
      headingPath:
        'Titlul VII - Taxa pe valoarea adăugată · Capitolul XII - Obligații · SECȚIUNEA A 2-A - EVIDENȚE',
    });
  });

  it('clears stale chapter and section paths when a new TITLUL or CAPITOLUL begins', () => {
    const html = `
      <body>
        <p>TITLUL I - Dispoziții generale</p>
        <p>CAPITOLUL I - Scopul</p>
        <p>SECȚIUNEA 1 - Definiții</p>
        <p>ART. 1 - Scopul</p>
        <p>(1) Text art 1.</p>
        <p>TITLUL II - Impozitul pe profit</p>
        <p>ART. 13 - Contribuabili</p>
        <p>(1) Text art 13.</p>
        <p>CAPITOLUL II - Calculul rezultatului fiscal</p>
        <p>SECȚIUNEA 1 - Reguli generale</p>
        <p>ART. 19 - Reguli generale</p>
        <p>(1) Text art 19.</p>
        <p>CAPITOLUL III - Aspecte fiscale internaționale</p>
        <p>ART. 36 - Venituri externe</p>
        <p>(1) Text art 36.</p>
      </body>
    `;

    const chunks = service.chunkHtml(html);

    expect(chunks).toHaveLength(4);
    expect(chunks[0].headingPath).toBe(
      'TITLUL I - Dispoziții generale · CAPITOLUL I - Scopul · SECȚIUNEA 1 - Definiții',
    );
    expect(chunks[1].headingPath).toBe('TITLUL II - Impozitul pe profit');
    expect(chunks[2].headingPath).toBe(
      'TITLUL II - Impozitul pe profit · CAPITOLUL II - Calculul rezultatului fiscal · SECȚIUNEA 1 - Reguli generale',
    );
    expect(chunks[3].headingPath).toBe(
      'TITLUL II - Impozitul pe profit · CAPITOLUL III - Aspecte fiscale internaționale',
    );
  });

  it('splits multi-paragraph articles on alineat boundaries without cutting an alineat mid-sentence and bounds oversized blocks to MAX_CHUNK_CHARS', () => {
    const clause = (n: number) =>
      `(${n}) Microîntreprinderea verifică plafonul veniturilor cumulate și ponderea serviciilor de consultanță sau management la sfârșitul fiecărui trimestru fiscal conform regulilor în vigoare. `.repeat(
        3,
      );
    const multiAlineatHtml = `
      <body>
        <p>TITLUL III - Microîntreprinderi</p>
        <p>ART. 52 - Reguli de ieșire</p>
        <p>${clause(1)}</p>
        <p>${clause(2)}</p>
        <p>${clause(3)}</p>
        <p>${clause(4)}</p>
      </body>
    `;

    const multiChunks = service.chunkHtml(multiAlineatHtml);
    expect(multiChunks.length).toBeGreaterThan(1);
    for (const chunk of multiChunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
      expect(chunk.paragraphRef).toMatch(/^alin\. \(\d+\)(?:-\(\d+\))?$/);
    }

    const hugeParagraph =
      'Persoanele impozabile înregistrate în scopuri de TVA aplică cota corespunzătoare livrărilor de bunuri. '.repeat(
        25,
      );
    const oversizedHtml = `
      <body>
        <p>TITLUL VII - Taxa pe valoarea adăugată și dispoziții aplicabile operațiunilor impozabile</p>
        <p>ART. 291 - Cotele</p>
        <p>${hugeParagraph}</p>
      </body>
    `;

    const chunks = service.chunkHtml(oversizedHtml);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.length).toBeLessThan(10);
    for (const [index, chunk] of chunks.entries()) {
      expect(chunk.chunkIndex).toBe(index);
      expect(chunk.articleRef).toBe('Art. 291');
      expect(chunk.content.startsWith('[Legea nr. 227/2015 · TITLUL VII')).toBe(
        true,
      );
      expect(chunk.content.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
    }
  });

  it('produces identical content hashes for identical HTML input', () => {
    const html =
      '<p>ART. 1 - Scopul</p><p>Prezentul cod stabilește cadrul legal.</p>';
    const first = service.chunkHtml(html);
    const second = service.chunkHtml(html);

    expect(first[0].contentHash).toBe(second[0].contentHash);
  });

  it('decodes windows-1250 Romanian characters using meta charset or header', () => {
    const bytes = Buffer.concat([
      Buffer.from('<meta charset="windows-1250"><p>', 'latin1'),
      Buffer.from([0xaa, 0xfe, 0xe3]),
      Buffer.from('</p>', 'latin1'),
    ]);

    const decoded = service.decodeHtmlBuffer(bytes);
    expect(decoded).toContain('Şţă');
  });

  it('falls back to UTF-8 when charset is unsupported', () => {
    const bytes = Buffer.from('<p>Codul Fiscal român</p>', 'utf8');
    expect(service.decodeHtmlBuffer(bytes, 'text/html; charset=bogus-999')).toBe(
      '<p>Codul Fiscal român</p>',
    );
  });
});
