import { describe, expect, it } from 'vitest';
import { extractLegalYears, parseLawEdition } from './law-edition.js';

describe('parseLawEdition', () => {
  it('extracts lawEdition, normsEdition, and asOfYear=2026 from the updated ANAF header', () => {
    const lines = [
      'Legea nr.227/2015',
      'Legea nr. 227/2015 privind Codul fiscal',
      'ultima actualizare: LEGEA nr. 204/2026',
      'Ediție adnotată cu Normele metodologice aprobate prin H.G. 1/2016,',
      'ultima actualizare: Hotărârea Guvernului nr. 602/2025',
      'Textul este actualizat prin mijloace informatice și nu reprezintă o republicare.',
      'TITLUL I - Dispoziții generale (art. 1 - 12)',
    ];

    expect(parseLawEdition(lines)).toEqual({
      lawEdition: 'LEGEA nr. 204/2026',
      normsEdition: 'Hotărârea Guvernului nr. 602/2025',
      asOfYear: 2026,
    });
  });

  it('detects the legacy 2016 ANAF compilation header with asOfYear=2016', () => {
    const lines = [
      'Legea nr. 227/2015 privind Codul fiscal',
      'ultima actualizare : Ordonanța de urgență a Guvernului nr. 32 din 28 iunie 2016',
      'Ediție adnotată cu Normele metodologice aprobate prin H.G. 1/2016,',
      'ultima actualizare : Hotărârea Guvernului nr. 159 din 11 martie 2016',
      'emise până la data de 29 iulie 2016',
    ];

    expect(parseLawEdition(lines)).toEqual({
      lawEdition:
        'Ordonanța de urgență a Guvernului nr. 32 din 28 iunie 2016',
      normsEdition: 'Hotărârea Guvernului nr. 159 din 11 martie 2016',
      asOfYear: 2016,
    });
  });

  it('returns null fields when no edition markers exist in the preamble', () => {
    expect(
      parseLawEdition(['TITLUL I - Dispoziții generale', 'ART. 1 - Scopul']),
    ).toEqual({
      lawEdition: null,
      normsEdition: null,
      asOfYear: null,
    });
  });

  it('extracts sorted unique legal years within [1990, 2100]', () => {
    expect(
      extractLegalYears('Anii 2026, 2015, 2026 și codul 1850 sau 9999'),
    ).toEqual([2015, 2026]);
  });
});
