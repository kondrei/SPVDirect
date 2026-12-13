import type { HttpService } from '@nestjs/axios';
import type { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiLogsService } from '../../api-logs/api-logs.service.js';
import { ApiLogService } from '../../api-logs/dto/api-log.enums.js';
import type { Env } from '../../config/env.validation.js';
import { FiscalObligationCode } from '../dto/fiscal-calendar.enums.js';
import type { FiscalCalendarOverrideRepository } from '../repositories/fiscal-calendar-override.repository.js';
import {
  AnafCalendarSyncService,
  parseAnafCalendarHtml,
  stripHtmlText,
} from './anaf-calendar-sync.service.js';

const BASE_URL =
  'https://static.anaf.ro/static/10/Anaf/AsistentaContribuabili_r/Calendar';

function makeService() {
  const configService = {
    get: vi.fn((key: keyof Env) =>
      key === 'ANAF_CALENDAR_BASE_URL' ? BASE_URL : undefined,
    ),
  } as unknown as ConfigService<Env, true>;
  const getMock = vi.fn();
  const httpService = {
    axiosRef: { get: getMock },
  } as unknown as HttpService;
  const record = vi.fn().mockResolvedValue(undefined);
  const apiLogsService = { record } as unknown as ApiLogsService;
  const upsertMany = vi.fn().mockResolvedValue(undefined);
  const overrideRepo = {
    upsertMany,
  } as unknown as FiscalCalendarOverrideRepository;

  return {
    service: new AnafCalendarSyncService(
      configService,
      httpService,
      apiLogsService,
      overrideRepo,
    ),
    getMock,
    record,
    upsertMany,
  };
}

function card(dateValue: string, ...obligations: string[]): string {
  const rows = obligations
    .map(
      (text) =>
        `<tr><td data-col="0"><div class="cell-content">${text}</div></td></tr>`,
    )
    .join('');
  return `
    <div class="card" style="">
      <div class="card-left"><div class="date-value">${dateValue}</div></div>
      <div class="card-right"><table class="fiscal-table"><tbody>${rows}</tbody></table></div>
    </div>
  `;
}

describe('stripHtmlText', () => {
  it('strips HTML tags, collapses whitespace, and decodes supported HTML entities', () => {
    expect(
      stripHtmlText('<b>A&nbsp;&nbsp;B</b> &amp; &quot;C&quot; &#39;D&#39;'),
    ).toBe('A B & "C" \'D\'');
  });

  it('decodes entities in a single pass without double-unescaping', () => {
    expect(stripHtmlText('&amp;nbsp; &amp;quot; &amp;#39; &amp;amp;')).toBe(
      '&nbsp; &quot; &#39; &amp;',
    );
  });
});

describe('parseAnafCalendarHtml', () => {
  it('parses live ANAF <div class="card"> layout, disambiguates 101 vs 101 ONG, excludes Restituire accize, and maps shifted dates to closest statutory month', () => {
    const html = `
      <h1 class="page-title">Calendarul Obligațiilor Fiscale pentru anul 2026</h1>
      ${card(
        'luni 2 martie',
        'Fișier standard de control fiscal (SAF-T) - Formularul D406',
        'Depunerea Declarației informative privind livrările/prestările - Formular 394',
      )}
      ${card(
        'luni 2 martie',
        'Depunerea Cererii de restituire a accizelor conform Codului fiscal',
      )}
      ${card(
        'miercuri 25 martie',
        'Depunerea Declarației privind obligațiile de plată a contribuțiilor sociale - Formularul 112',
        'Depunerea Decontului de taxă pe valoarea adăugată - Formularul 300',
      )}
      ${card(
        'marți 31 martie',
        'Depunerea Declarație specială de TVA - Formularul 398',
        'Fișier standard de control fiscal (SAF-T) - Formularul D406',
      )}
      ${card(
        'miercuri 25 februarie',
        'Depunerea Declarației privind impozitul pe profit - organizații nonprofit / ONG - Formularul 101',
      )}
      ${card(
        'joi 25 iunie',
        'Depunerea Declarației privind impozitul pe profit - Formularul 101',
      )}
      ${card(
        'miercuri 25 martie',
        'Notă plafon 100.000 EUR conform art. 300 din lege',
        'Declarație inventată 31 februarie',
      )}
      ${card(
        'marți 31 februarie',
        'Formularul 300 data imposibilă',
      )}
    `;

    const items = parseAnafCalendarHtml(html, 2026, `${BASE_URL}/test.htm`);
    const pairs = items.map((i) => [i.month, i.obligationCode, i.dueDate]);

    expect(pairs).toContainEqual([2, FiscalObligationCode.D406SaftMonthly, '2026-03-02']);
    expect(pairs).toContainEqual([2, FiscalObligationCode.D394Monthly, '2026-03-02']);
    expect(pairs).toContainEqual([3, FiscalObligationCode.D406SaftMonthly, '2026-03-31']);
    expect(pairs).toContainEqual([3, FiscalObligationCode.D112Monthly, '2026-03-25']);
    expect(pairs).toContainEqual([3, FiscalObligationCode.D300Monthly, '2026-03-25']);
    expect(pairs).toContainEqual([2, FiscalObligationCode.D101OngAnnual, '2026-02-25']);
    expect(pairs).toContainEqual([6, FiscalObligationCode.D101Annual, '2026-06-25']);

    expect(items.some((i) => i.obligationCode === FiscalObligationCode.AccizeMonthly)).toBe(false);
    expect(pairs.some(([, code, dt]) => code === FiscalObligationCode.D300Monthly && dt === '2026-02-31')).toBe(false);
  });

  it('rejects HTML whose H1 year or card weekdays do not match expectedYear', () => {
    const wrongH1 = `
      <h1>Calendarul Obligațiilor Fiscale pentru anul 2025</h1>
      ${card('25.03.2026', 'Formularul 300')}
    `;
    expect(parseAnafCalendarHtml(wrongH1, 2026, `${BASE_URL}/2025.htm`)).toEqual([]);

    const wrongWeekday = `
      ${card('marți 25 martie', 'Formularul 300')}
    `;
    expect(parseAnafCalendarHtml(wrongWeekday, 2026, `${BASE_URL}/x.htm`)).toEqual([]);
  });

  it('ignores cards farther than ANAF_CALENDAR_MAX_SHIFT_DAYS from every statutory deadline', () => {
    const html = `
      <h1>Calendarul Obligațiilor Fiscale pentru anul 2026</h1>
      ${card('marți 10 martie', 'Notă explicativă pentru Formularul 101')}
    `;
    expect(parseAnafCalendarHtml(html, 2026, `${BASE_URL}/shift.htm`)).toEqual(
      [],
    );
  });
});

describe('AnafCalendarSyncService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('falls back from primary year URL to year-1 URL when primary returns 404 and logs URL pathname + HTTP errors', async () => {
    const html2026 = `
      <h1>Calendarul Obligațiilor Fiscale pentru anul 2026</h1>
      ${card('luni 27 aprilie', 'Declarație - Formularul 100')}
    `;
    const { service, getMock, upsertMany, record } = makeService();
    getMock
      .mockResolvedValueOnce({ status: 404, data: 'Not found' })
      .mockResolvedValueOnce({ status: 200, data: html2026 });

    const res = await service.syncYear(2026);

    expect(res).toEqual({
      verified: 1,
      sourceUrl: `${BASE_URL}/Calendar_obligatii_fiscale_2025.htm`,
    });
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(upsertMany).toHaveBeenCalledWith([
      expect.objectContaining({
        year: 2026,
        month: 4,
        obligationCode: FiscalObligationCode.D100Quarterly,
        dueDate: '2026-04-27',
      }),
    ]);
    expect(record).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        service: ApiLogService.AnafCalendar,
        endpoint: '/static/10/Anaf/AsistentaContribuabili_r/Calendar/Calendar_obligatii_fiscale_2026.htm',
        statusCode: 404,
        error: 'HTTP 404',
      }),
    );
    expect(record).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        service: ApiLogService.AnafCalendar,
        endpoint: '/static/10/Anaf/AsistentaContribuabili_r/Calendar/Calendar_obligatii_fiscale_2025.htm',
        statusCode: 200,
      }),
    );
  });

  it('returns verified 0 and sets outcome.error when ANAF rejects or returns oversized body', async () => {
    const { service, getMock, upsertMany, record } = makeService();
    getMock
      .mockRejectedValueOnce(new Error('ETIMEDOUT'))
      .mockResolvedValueOnce({ status: 200, data: { unexpected: true } });

    const res = await service.syncYear(2026);
    expect(res.verified).toBe(0);
    expect(upsertMany).not.toHaveBeenCalled();
    expect(record).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        error: 'Răspuns ANAF invalid sau prea mare',
      }),
    );
  });
});
