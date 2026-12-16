import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager } from 'typeorm';
import { LAW_ADVISOR_SESSIONS_LIST_LIMIT } from '../dto/law-advisor.constants.js';
import { LawAdvisorSession } from '../law-advisor-session.entity.js';

@Injectable()
export class LawAdvisorSessionRepository {
  constructor(
    @InjectRepository(LawAdvisorSession)
    private readonly lawAdvisorSessionRepository: Repository<LawAdvisorSession>,
  ) {}

  private repo(manager?: EntityManager): Repository<LawAdvisorSession> {
    return manager
      ? manager.getRepository(LawAdvisorSession)
      : this.lawAdvisorSessionRepository;
  }

  async listOfAccountant(
    accountantId: number,
    limit = LAW_ADVISOR_SESSIONS_LIST_LIMIT,
  ): Promise<LawAdvisorSession[]> {
    return this.lawAdvisorSessionRepository.find({
      where: { accountantId },
      order: { updatedAt: 'DESC', id: 'DESC' },
      take: limit,
    });
  }

  async listAllOfAccountant(accountantId: number): Promise<LawAdvisorSession[]> {
    return this.lawAdvisorSessionRepository.find({
      where: { accountantId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  async findOwned(
    accountantId: number,
    id: number,
    manager?: EntityManager,
  ): Promise<LawAdvisorSession | null> {
    return this.repo(manager).findOne({
      where: { id, accountantId },
    });
  }

  async createSession(
    accountantId: number,
    title: string,
    manager?: EntityManager,
  ): Promise<LawAdvisorSession> {
    const repository = this.repo(manager);
    const entity = repository.create({ accountantId, title });
    return repository.save(entity);
  }

  async updateTitle(
    accountantId: number,
    id: number,
    title: string,
  ): Promise<LawAdvisorSession | null> {
    const existing = await this.findOwned(accountantId, id);
    if (!existing) return null;
    existing.title = title;
    existing.updatedAt = new Date();
    return this.lawAdvisorSessionRepository.save(existing);
  }

  async touchSession(
    id: number,
    updatedAt: Date,
    nextTitle?: string,
    manager?: EntityManager,
  ): Promise<void> {
    await this.repo(manager).update(
      { id },
      nextTitle === undefined
        ? { updatedAt }
        : { title: nextTitle, updatedAt },
    );
  }

  async deleteOwned(accountantId: number, id: number): Promise<boolean> {
    const result = await this.lawAdvisorSessionRepository.delete({
      id,
      accountantId,
    });
    return (result.affected ?? 0) > 0;
  }
}
