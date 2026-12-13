import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, type EntityManager } from 'typeorm';
import { CompanyFiscalProfile } from '../company-fiscal-profile.entity.js';

@Injectable()
export class CompanyFiscalProfileRepository {
  constructor(
    @InjectRepository(CompanyFiscalProfile)
    private readonly companyFiscalProfileRepository: Repository<CompanyFiscalProfile>,
  ) {}

  findByCompanyId(
    companyId: number,
    manager?: EntityManager,
  ): Promise<CompanyFiscalProfile | null> {
    const repo = manager
      ? manager.getRepository(CompanyFiscalProfile)
      : this.companyFiscalProfileRepository;
    return repo.findOneBy({ companyId });
  }

  findByCompanyIds(
    companyIds: number[],
    manager?: EntityManager,
  ): Promise<CompanyFiscalProfile[]> {
    if (!companyIds.length) return Promise.resolve([]);
    const repo = manager
      ? manager.getRepository(CompanyFiscalProfile)
      : this.companyFiscalProfileRepository;
    return repo.find({
      where: { companyId: In(companyIds) },
    });
  }

  async upsert(
    data: Partial<CompanyFiscalProfile> &
      Pick<CompanyFiscalProfile, 'companyId'>,
    manager?: EntityManager,
  ): Promise<CompanyFiscalProfile> {
    const repo = manager
      ? manager.getRepository(CompanyFiscalProfile)
      : this.companyFiscalProfileRepository;
    await repo.upsert(data, ['companyId']);
    return repo.findOneByOrFail({ companyId: data.companyId });
  }

  async purgeCompany(manager: EntityManager, companyId: number): Promise<void> {
    await manager.delete(CompanyFiscalProfile, { companyId });
  }
}
