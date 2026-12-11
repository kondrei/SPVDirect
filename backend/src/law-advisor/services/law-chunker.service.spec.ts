import { describe, expect, it } from 'vitest';
import { MAX_CHUNK_CHARS } from '../dto/law-advisor.constants.js';
import { LawChunkerService } from './law-chunker.service.js';

describe('LawChunkerService', () => {
  const service = new LawChunkerService();

  it('splits ANAF HTML by Titlu, Capitol and Articol while keeping paired Norme metodologice', () => {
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

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toMatchObject({
      chunkIndex: 0,
      articleRef: 'Art. 319',
      headingPath:
        'TITLUL VII - Taxa pe valoarea adăugată · CAPITOLUL XII - Obligații',
    });
    expect(chunks[0].content).toContain('Norme metodologice');
    expect(chunks[0].content).not.toContain('alert(1)');
    expect(chunks[0].contentHash).toMatch(/^[a-f0-9]{64}$/);

    expect(chunks[1]).toMatchObject({
      chunkIndex: 1,
      articleRef: 'Art. 320',
      headingPath:
        'TITLUL VII - Taxa pe valoarea adăugată · CAPITOLUL XII - Obligații',
    });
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

  it('recognizes Title-Case and all-caps Romanian Titlul, Capitolul, Secțiunea, and Art. headings', () => {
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
      headingPath:
        'Titlul VII - Taxa pe valoarea adăugată · Capitolul XII - Obligații · Secțiunea a 2-a - Facturarea',
    });
    expect(chunks[1]).toMatchObject({
      articleRef: 'Art. 320',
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

  it('sub-splits long articles with bounded overlap even with a long heading path', () => {
    const paragraph =
      'Persoanele impozabile înregistrate în scopuri de TVA aplică cota corespunzătoare livrărilor de bunuri. '.repeat(
        25,
      );
    const html = `
      <body>
        <p>TITLUL VII - Taxa pe valoarea adăugată și dispoziții aplicabile operațiunilor impozabile</p>
        <p>ART. 291 - Cotele</p>
        <p>${paragraph}</p>
      </body>
    `;

    const chunks = service.chunkHtml(html);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.length).toBeLessThan(10);
    for (const [index, chunk] of chunks.entries()) {
      expect(chunk.chunkIndex).toBe(index);
      expect(chunk.articleRef).toBe('Art. 291');
      expect(chunk.content.startsWith('[TITLUL VII')).toBe(true);
      expect(chunk.content.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS + 5);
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
    // windows-1250 bytes: 0xAA = Ş, 0xFE = ţ, 0xE3 = ă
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
