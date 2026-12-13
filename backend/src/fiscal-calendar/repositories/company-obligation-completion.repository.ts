import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, Repository, type EntityManager } from 'typeorm';
import { CompanyObligationCompletion } from '../company-obligation-completion.entity.js';
import type { FiscalObligationCode } from '../dto/fiscal-calendar.enums.js';

@Injectable()
export class CompanyObligationCompletionRepository {
  constructor(
    @InjectRepository(CompanyObligationCompletion)
    private readonly companyObligationCompletionRepository: Repository<CompanyObligationCompletion>,
  ) {}

  findForCompaniesInRange(
    companyIds: number[],
    fromDate: string,
    toDate: string,
  ): Promise<CompanyObligationCompletion[]> {
    if (!companyIds.length) return Promise.resolve([]);
    return this.companyObligationCompletionRepository.find({
      where: {
        companyId: In(companyIds),
        dueDate: Between(fromDate, toDate),
      },
    });
  }

  findForCompany(companyId: number): Promise<CompanyObligationCompletion[]> {
    return this.companyObligationCompletionRepository.find({
      where: { companyId },
      order: { dueDate: 'DESC', obligationCode: 'ASC' },
    });
  }

  async markCompleted(
    companyId: number,
    obligationCode: FiscalObligationCode,
    dueDate: string,
    completedAt = new Date(),
    manager?: EntityManager,
  ): Promise<void> {
    const qb = manager
      ? manager.createQueryBuilder()
      : this.companyObligationCompletionRepository.createQueryBuilder();
    await qb
      .insert()
      .into(CompanyObligationCompletion)
      .values({ companyId, obligationCode, dueDate, completedAt })
      .orIgnore()
      .execute();
  }

  async removeCompleted(
    companyId: number,
    obligationCode: FiscalObligationCode,
    dueDate: string,
  ): Promise<boolean> {
    const res = await this.companyObligationCompletionRepository.delete({
      companyId,
      obligationCode,
      dueDate,
    });
    return (res.affected ?? 0) > 0;
  }

  async purgeCompany(manager: EntityManager, companyId: number): Promise<void> {
    await manager.delete(CompanyObligationCompletion, { companyId });
  }
}
