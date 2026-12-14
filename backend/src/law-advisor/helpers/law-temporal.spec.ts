import { describe, expect, it } from 'vitest';
import { extractTemporalMetadata } from './law-temporal.js';

describe('extractTemporalMetadata', () => {
  it('flags headings mentioning transitional or final provisions', () => {
    const meta = extractTemporalMetadata(
      'Pentru aplicarea sistemului în anul fiscal 2026 se verifică veniturile la 31 decembrie 2025.',
      'TITLUL III · ART. 54^1 - Reguli tranzitorii',
      2026,
    );

    expect(meta.isTransitional).toBe(true);
    expect(meta.referencedYears).toEqual([2025, 2026]);
  });

  it('flags historical single-year provisions (e.g. anul 2016 / 31 decembrie 2015) as transitional', () => {
    const meta = extractTemporalMetadata(
      '(4) Pentru activele puse în funcțiune în anul 2016, se ia în considerare valoarea înregistrată până la data de 31 decembrie 2015.',
      'TITLUL II · ART. 22',
      2026,
    );

    expect(meta.isTransitional).toBe(true);
    expect(meta.referencedYears).toEqual([2015, 2016]);
  });

  it('ignores act numbers (Legea nr. 227/2015, H.G. nr. 1/2016) and Monitorul Oficial publication dates', () => {
    const meta = extractTemporalMetadata(
      'În sensul Legii nr. 227/2015 privind Codul fiscal, publicată în Monitorul Oficial al României, Partea I, nr. 688 din 10 septembrie 2015, și al H.G. nr. 1/2016, factura se emite electronic.',
      'TITLUL VII · ART. 319',
      2026,
    );

    expect(meta.referencedYears).toEqual([]);
    expect(meta.isTransitional).toBe(false);
  });

  it('keeps open-ended rules ("începând cu 1 ianuarie 2024") and current suspensions ("până la 31 decembrie 2026") non-transitional', () => {
    const openRule = extractTemporalMetadata(
      'Începând cu data de 1 ianuarie 2024, cota de impozitare este de 1%.',
      'TITLUL III · ART. 51',
      2026,
    );
    expect(openRule.isTransitional).toBe(false);
    expect(openRule.referencedYears).toEqual([2024]);

    const currentWindow = extractTemporalMetadata(
      'Aplicarea prevederilor se suspendă începând cu data de 1 ianuarie 2024 și până la data de 31 decembrie 2026 inclusiv.',
      'TITLUL VII · ART. 324',
      2026,
    );
    expect(currentWindow.isTransitional).toBe(false);
    expect(currentWindow.referencedYears).toEqual([2024, 2026]);
  });
});
