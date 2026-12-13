import { HttpService } from '@nestjs/axios';
import {
  BadGatewayException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isAxiosError } from 'axios';
import { ApiLogsService } from '../../api-logs/api-logs.service.js';
import { ApiLogMethod, ApiLogService } from '../../api-logs/dto/api-log.enums.js';
import { trackApiCall } from '../../api-logs/track-api-call.js';
import type { Env } from '../../config/env.validation.js';
import {
  ANAF_BATCH_LIMIT,
  ANAF_ENRICH_UNAVAILABLE,
  ANAF_HTTP_TIMEOUT_MS,
  ANAF_RATE_LIMIT_MS,
  BILANT_EMPLOYEES_INDICATOR,
  BILANT_TURNOVER_INDICATOR,
} from '../dto/fiscal-calendar.constants.js';
import type {
  AnafBilantResponse,
  AnafEnrichmentResult,
  AnafRegAgricResponse,
  AnafRegCultResponse,
} from '../dto/fiscal-calendar.types.js';
import { parseIsoDateParts, todayInBucharest } from '../helpers/romanian-holidays.js';

function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function numericCuiOf(cui: string): number {
  return Number(cui.replace(/^RO/i, '').trim());
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Injectable()
export class AnafFiscalEnrichmentService {
  private readonly logger = new Logger(AnafFiscalEnrichmentService.name);
  private queue: Promise<void> = Promise.resolve();
  private nextAt = 0;

  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly httpService: HttpService,
    private readonly apiLogsService: ApiLogsService,
  ) {}

  async enrichCompany(
    accountantId: number | null,
    companyId: number | null,
    cui: string,
    pauseMs = ANAF_RATE_LIMIT_MS,
  ): Promise<AnafEnrichmentResult> {
    const numericCui = numericCuiOf(cui);
    if (!Number.isInteger(numericCui) || numericCui <= 0) {
      return {
        agricSpecialRegime: false,
        cultRegime: false,
        bilantEmployeesHint: null,
        bilantTurnoverHint: null,
        enrichedAt: new Date(),
      };
    }

    const today = todayInBucharest();
    const { year } = parseIsoDateParts(today);

    const agricMap = await this.fetchRegAgricBatch(
      accountantId,
      companyId,
      [numericCui],
      today,
      pauseMs,
    );
    const cultMap = await this.fetchRegCultBatch(
      accountantId,
      companyId,
      [numericCui],
      today,
      pauseMs,
    );
    const bilant = await this.fetchLatestBilant(
      accountantId,
      companyId,
      numericCui,
      year,
      pauseMs,
    );

    return {
      agricSpecialRegime: agricMap.get(numericCui) ?? false,
      cultRegime: cultMap.get(numericCui) ?? false,
      bilantEmployeesHint: bilant.employees,
      bilantTurnoverHint: bilant.turnover,
      enrichedAt: new Date(),
    };
  }

  async fetchRegAgricBatch(
    accountantId: number | null,
    companyId: number | null,
    cuis: number[],
    date = todayInBucharest(),
    pauseMs = ANAF_RATE_LIMIT_MS,
  ): Promise<Map<number, boolean>> {
    const url = this.configService.get('ANAF_REG_AGRIC_ENDPOINT', {
      infer: true,
    });
    const map = new Map<number, boolean>();
    for (let i = 0; i < cuis.length; i += ANAF_BATCH_LIMIT) {
      const batch = cuis.slice(i, i + ANAF_BATCH_LIMIT);
      const wanted = new Set(batch);
      const data = await this.postPublicAnaf<AnafRegAgricResponse>(
        ApiLogService.AnafRegAgric,
        url,
        accountantId,
        companyId,
        batch.map((cui) => ({ cui, data: date })),
        pauseMs,
      );
      for (const item of data.found ?? []) {
        const cui = typeof item.cui === 'number' ? item.cui : Number(item.cui);
        if (Number.isInteger(cui) && cui > 0 && wanted.has(cui)) {
          map.set(cui, item.statusRegAgric === true);
        }
      }
    }
    return map;
  }

  async fetchRegCultBatch(
    accountantId: number | null,
    companyId: number | null,
    cuis: number[],
    date = todayInBucharest(),
    pauseMs = ANAF_RATE_LIMIT_MS,
  ): Promise<Map<number, boolean>> {
    const url = this.configService.get('ANAF_REG_CULT_ENDPOINT', {
      infer: true,
    });
    const map = new Map<number, boolean>();
    for (let i = 0; i < cuis.length; i += ANAF_BATCH_LIMIT) {
      const batch = cuis.slice(i, i + ANAF_BATCH_LIMIT);
      const wanted = new Set(batch);
      const data = await this.postPublicAnaf<AnafRegCultResponse>(
        ApiLogService.AnafRegCult,
        url,
        accountantId,
        companyId,
        batch.map((cui) => ({ cui, data: date })),
        pauseMs,
      );
      for (const item of data.found ?? []) {
        const cui = typeof item.cui === 'number' ? item.cui : Number(item.cui);
        if (Number.isInteger(cui) && cui > 0 && wanted.has(cui)) {
          map.set(cui, item.statusRegCult === true);
        }
      }
    }
    return map;
  }

  private async fetchLatestBilant(
    accountantId: number | null,
    companyId: number | null,
    numericCui: number,
    referenceYear: number,
    pauseMs: number,
  ): Promise<{ employees: number | null; turnover: number | null }> {
    const baseUrl = this.configService.get('ANAF_BILANT_ENDPOINT', {
      infer: true,
    });
    const candidateYears = [referenceYear - 1, referenceYear - 2];

    for (const year of candidateYears) {
      const payload = await this.getBilantYear(
        baseUrl,
        accountantId,
        companyId,
        numericCui,
        year,
        pauseMs,
      );
      if (payload && Array.isArray(payload.i) && payload.i.length > 0) {
        return extractBilantMetrics(payload);
      }
    }

    return { employees: null, turnover: null };
  }

  private async getBilantYear(
    baseUrl: string,
    accountantId: number | null,
    companyId: number | null,
    numericCui: number,
    year: number,
    pauseMs: number,
  ): Promise<AnafBilantResponse | null> {
    await this.waitTurn(pauseMs);

    return trackApiCall(
      this.apiLogsService,
      {
        accountantId,
        anafConnectionId: null,
        companyId,
        service: ApiLogService.AnafBilant,
        method: ApiLogMethod.Get,
        endpoint: new URL(baseUrl).pathname,
      },
      async (outcome) => {
        try {
          const response = await this.httpService.axiosRef.get<unknown>(baseUrl, {
            params: { an: year, cui: numericCui },
            timeout: ANAF_HTTP_TIMEOUT_MS,
            validateStatus: () => true,
          });
          outcome.statusCode = response.status;
          if (response.status === 404) {
            return null;
          }
          const rawData: unknown = response.data;
          if (
            response.status !== 200 ||
            !isPlainObject(rawData) ||
            Boolean(rawData.eroare) ||
            (rawData.i !== undefined && !Array.isArray(rawData.i))
          ) {
            outcome.error =
              response.status === 200
                ? 'Răspuns bilanț ANAF invalid'
                : `HTTP ${response.status}`;
            throw new BadGatewayException(ANAF_ENRICH_UNAVAILABLE);
          }
          return rawData as AnafBilantResponse;
        } catch (err) {
          if (err instanceof BadGatewayException) throw err;
          this.logAnafFailure(ApiLogService.AnafBilant, err, outcome);
          throw new BadGatewayException(ANAF_ENRICH_UNAVAILABLE);
        }
      },
    );
  }

  private async postPublicAnaf<T>(
    service: ApiLogService,
    endpoint: string,
    accountantId: number | null,
    companyId: number | null,
    body: unknown,
    pauseMs: number,
  ): Promise<T> {
    await this.waitTurn(pauseMs);

    return trackApiCall(
      this.apiLogsService,
      {
        accountantId,
        anafConnectionId: null,
        companyId,
        service,
        method: ApiLogMethod.Post,
        endpoint: new URL(endpoint).pathname,
      },
      async (outcome) => {
        try {
          const response = await this.httpService.axiosRef.post<unknown>(
            endpoint,
            body,
            {
              timeout: ANAF_HTTP_TIMEOUT_MS,
              validateStatus: () => true,
            },
          );
          outcome.statusCode = response.status;
          const rawData: unknown = response.data;
          if (response.status !== 200 || !isPlainObject(rawData)) {
            outcome.error = `HTTP ${response.status}`;
            throw new BadGatewayException(ANAF_ENRICH_UNAVAILABLE);
          }
          if (rawData.eroare) {
            outcome.error =
              typeof rawData.mesaj === 'string' && rawData.mesaj
                ? rawData.mesaj
                : 'ANAF eroare';
            throw new BadGatewayException(ANAF_ENRICH_UNAVAILABLE);
          }
          if (rawData.cod !== 200 || !Array.isArray(rawData.found)) {
            const codLabel =
              typeof rawData.cod === 'number' || typeof rawData.cod === 'string'
                ? String(rawData.cod)
                : 'necunoscut';
            outcome.error =
              typeof rawData.message === 'string' && rawData.message
                ? rawData.message
                : `ANAF cod ${codLabel}`;
            throw new BadGatewayException(ANAF_ENRICH_UNAVAILABLE);
          }
          return rawData as T;
        } catch (err) {
          if (err instanceof BadGatewayException) throw err;
          this.logAnafFailure(service, err, outcome);
          throw new BadGatewayException(ANAF_ENRICH_UNAVAILABLE);
        }
      },
    );
  }

  private waitTurn(intervalMs = ANAF_RATE_LIMIT_MS): Promise<void> {
    const turn = this.queue.then(async () => {
      const wait = this.nextAt - Date.now();
      if (wait > 0) await delay(wait);
      this.nextAt = Date.now() + intervalMs;
    });
    this.queue = turn;
    return turn;
  }

  private logAnafFailure(
    service: ApiLogService,
    err: unknown,
    outcome: { statusCode: number | null; error: string | null },
  ): void {
    if (isAxiosError(err)) {
      outcome.statusCode = err.response?.status ?? null;
      outcome.error = err.code ?? err.message;
    } else {
      outcome.error = err instanceof Error ? err.message : String(err);
    }
    this.logger.warn(`${service} call failed: ${outcome.error}`);
  }
}

export function extractBilantMetrics(payload: AnafBilantResponse): {
  employees: number | null;
  turnover: number | null;
} {
  const items = payload.i ?? [];
  let employees: number | null = null;
  let turnover: number | null = null;

  for (const item of items) {
    const code = item.indicator?.trim().toUpperCase();
    const rawVal = item.val_indicator;
    let val: number;
    if (typeof rawVal === 'number') {
      val = rawVal;
    } else if (typeof rawVal === 'string' && rawVal.trim() !== '') {
      val = Number(rawVal.trim());
    } else {
      continue;
    }
    if (!Number.isFinite(val)) continue;
    if (code === BILANT_EMPLOYEES_INDICATOR) {
      employees = Math.max(0, Math.round(val));
    } else if (code === BILANT_TURNOVER_INDICATOR) {
      turnover = Math.round(val * 100) / 100;
    }
  }

  return { employees, turnover };
}
