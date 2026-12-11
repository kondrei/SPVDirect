import { BadGatewayException } from '@nestjs/common';
import type { HttpService } from '@nestjs/axios';
import type { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiLogsService } from '../../api-logs/api-logs.service.js';
import { ApiLogService } from '../../api-logs/dto/api-log.enums.js';
import type { Env } from '../../config/env.validation.js';
import {
  AnafFiscalEnrichmentService,
  extractBilantMetrics,
} from './anaf-fiscal-enrichment.service.js';

function makeService() {
  const values: Partial<Env> = {
    ANAF_REG_AGRIC_ENDPOINT: 'https://webservicesp.anaf.ro/RegAgric/api/v2/ws/agric',
    ANAF_REG_CULT_ENDPOINT: 'https://webservicesp.anaf.ro/RegCult/api/v2/ws/cult',
    ANAF_BILANT_ENDPOINT: 'https://webservicesp.anaf.ro/bilant',
  };
  const configService = {
    get: vi.fn((key: keyof Env) => values[key]),
  } as unknown as ConfigService<Env, true>;
  const postMock = vi.fn();
  const getMock = vi.fn();
  const httpService = {
    axiosRef: { post: postMock, get: getMock },
  } as unknown as HttpService;
  const record = vi.fn().mockResolvedValue(undefined);
  const apiLogsService = { record } as unknown as ApiLogsService;

  return {
    service: new AnafFiscalEnrichmentService(
      configService,
      httpService,
      apiLogsService,
    ),
    postMock,
    getMock,
    record,
  };
}

describe('extractBilantMetrics', () => {
  it('extracts I20 rounded employees and I13 turnover from numbers and numeric strings', () => {
    expect(
      extractBilantMetrics({
        i: [
          { indicator: 'I20', val_indicator: 12.6 },
          { indicator: 'I13', val_indicator: '1450200.456' },
        ],
      }),
    ).toEqual({ employees: 13, turnover: 1450200.46 });
  });
});

describe('AnafFiscalEnrichmentService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('requires statusRegAgric/statusRegCult === true, supports string CUI, logs pathnames, and falls back bilant year-1 -> year-2 on 404', async () => {
    const { service, postMock, getMock, record } = makeService();
    postMock
      .mockResolvedValueOnce({
        status: 200,
        data: {
          cod: 200,
          message: 'SUCCESS',
          found: [
            { cui: '12345678', statusRegAgric: false },
            { cui: 999999, statusRegAgric: true }, // unwanted CUI must be ignored
          ],
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          cod: 200,
          message: 'SUCCESS',
          found: [{ cui: 12345678, statusRegCult: true }],
        },
      });

    getMock
      .mockResolvedValueOnce({ status: 404, data: {} })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          i: [
            { indicator: 'I13', val_indicator: 250000 },
            { indicator: 'I20', val_indicator: 3 },
          ],
        },
      });

    const res = await service.enrichCompany(1, 7, 'RO12345678', 0);

    expect(res.agricSpecialRegime).toBe(false);
    expect(res.cultRegime).toBe(true);
    expect(res.bilantEmployeesHint).toBe(3);
    expect(res.bilantTurnoverHint).toBe(250000);
    expect(postMock).toHaveBeenCalledTimes(2);
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        accountantId: 1,
        companyId: 7,
        service: ApiLogService.AnafRegAgric,
        endpoint: '/RegAgric/api/v2/ws/agric',
        statusCode: 200,
      }),
    );
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        service: ApiLogService.AnafRegCult,
        endpoint: '/RegCult/api/v2/ws/cult',
        statusCode: 200,
      }),
    );
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        service: ApiLogService.AnafBilant,
        endpoint: '/bilant',
        statusCode: 200,
      }),
    );
  });

  it('splits RegAgric batches at 100 CUIs', async () => {
    const { service, postMock } = makeService();
    postMock
      .mockResolvedValueOnce({
        status: 200,
        data: { cod: 200, found: [{ cui: 1, statusRegAgric: true }] },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: { cod: 200, found: [{ cui: 101, statusRegAgric: false }] },
      });

    const cuis = Array.from({ length: 101 }, (_, idx) => idx + 1);
    const map = await service.fetchRegAgricBatch(1, null, cuis, '2026-03-25', 0);

    expect(postMock).toHaveBeenCalledTimes(2);
    expect(postMock.mock.calls[0]?.[1]).toHaveLength(100);
    expect(postMock.mock.calls[1]?.[1]).toHaveLength(1);
    expect(map.get(1)).toBe(true);
  });

  it('fails closed on HTTP 200 HTML, eroare flag, or non-200 cod, and halts bilant retry on upstream 500', async () => {
    const { service, postMock, getMock, record } = makeService();
    postMock.mockResolvedValueOnce({
      status: 200,
      data: '<html>Mentenanta ANAF</html>',
    });
    await expect(service.enrichCompany(1, 7, '12345678', 0)).rejects.toThrow(
      BadGatewayException,
    );

    postMock.mockResolvedValueOnce({
      status: 200,
      data: { cod: 200, eroare: true, mesaj: 'Limită atinsă', found: [] },
    });
    await expect(service.enrichCompany(1, 7, '12345678', 0)).rejects.toThrow(
      BadGatewayException,
    );

    postMock
      .mockResolvedValueOnce({ status: 200, data: { cod: 200, found: [] } })
      .mockResolvedValueOnce({ status: 200, data: { cod: 200, found: [] } });
    getMock.mockResolvedValueOnce({ status: 500, data: { error: 'boom' } });

    await expect(service.enrichCompany(1, 7, '12345678', 0)).rejects.toThrow(
      BadGatewayException,
    );
    expect(getMock).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        service: ApiLogService.AnafBilant,
        statusCode: 500,
        error: 'HTTP 500',
      }),
    );
  });
});
