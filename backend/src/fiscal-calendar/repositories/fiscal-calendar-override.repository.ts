import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { FiscalCalendarOverride } from '../fiscal-calendar-override.entity.js';

@Injectable()
export class FiscalCalendarOverrideRepository {
  constructor(
    @InjectRepository(FiscalCalendarOverride)
    private readonly fiscalCalendarOverrideRepository: Repository<FiscalCalendarOverride>,
  ) {}

  findForYearMonth(
    year: number,
    month: number,
  ): Promise<FiscalCalendarOverride[]> {
    return this.fiscalCalendarOverrideRepository.find({
      where: { year, month },
    });
  }

  findForYears(years: number[]): Promise<FiscalCalendarOverride[]> {
    if (!years.length) return Promise.resolve([]);
    return this.fiscalCalendarOverrideRepository.find({
      where: { year: In(years) },
    });
  }

  async upsertMany(
    items: Pick<
      FiscalCalendarOverride,
      'year' | 'month' | 'obligationCode' | 'dueDate' | 'sourceUrl' | 'anafVerifiedAt'
    >[],
  ): Promise<void> {
    if (!items.length) return;
    await this.fiscalCalendarOverrideRepository.upsert(items, [
      'year',
      'month',
      'obligationCode',
    ]);
  }
}
