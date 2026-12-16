import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, type EntityManager } from 'typeorm';
import type { InsertLawAdvisorMessageInput } from '../dto/law-advisor.types.js';
import { LawAdvisorMessage } from '../law-advisor-message.entity.js';

@Injectable()
export class LawAdvisorMessageRepository {
  constructor(
    @InjectRepository(LawAdvisorMessage)
    private readonly lawAdvisorMessageRepository: Repository<LawAdvisorMessage>,
  ) {}

  private repo(manager?: EntityManager): Repository<LawAdvisorMessage> {
    return manager
      ? manager.getRepository(LawAdvisorMessage)
      : this.lawAdvisorMessageRepository;
  }

  async listForSession(sessionId: number): Promise<LawAdvisorMessage[]> {
    return this.lawAdvisorMessageRepository.find({
      where: { sessionId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  async listForSessions(
    sessionIds: readonly number[],
  ): Promise<LawAdvisorMessage[]> {
    if (sessionIds.length === 0) return [];
    return this.lawAdvisorMessageRepository.find({
      where: { sessionId: In([...sessionIds]) },
      order: { sessionId: 'ASC', createdAt: 'ASC', id: 'ASC' },
    });
  }

  async findRecentForSession(
    sessionId: number,
    limit: number,
  ): Promise<LawAdvisorMessage[]> {
    const recent = await this.lawAdvisorMessageRepository.find({
      where: { sessionId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: limit,
    });
    return recent.reverse();
  }

  async countForSession(
    sessionId: number,
    manager?: EntityManager,
  ): Promise<number> {
    return this.repo(manager).count({ where: { sessionId } });
  }

  async insertMessage(
    input: InsertLawAdvisorMessageInput,
    manager?: EntityManager,
  ): Promise<LawAdvisorMessage> {
    const repository = this.repo(manager);
    const entity = repository.create({
      sessionId: input.sessionId,
      role: input.role,
      content: input.content,
      citations: input.citations ?? [],
      webSources: input.webSources ?? [],
      warnings: input.warnings ?? [],
      tokenUsage: input.tokenUsage ?? null,
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    });
    return repository.save(entity);
  }
}
