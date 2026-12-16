import { In, type Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { LawAdvisorMessageRole } from '../dto/law-advisor.enums.js';
import { LawAdvisorMessage } from '../law-advisor-message.entity.js';
import { LawAdvisorMessageRepository } from './law-advisor-message.repository.js';

describe('LawAdvisorMessageRepository', () => {
  it('lists session messages chronologically, reverses recent history into chronological order, and inserts messages with default jsonb arrays', async () => {
    const first: LawAdvisorMessage = {
      id: 1,
      sessionId: 10,
      role: LawAdvisorMessageRole.User,
      content: 'Care sunt cotele de TVA?',
      citations: [],
      webSources: [],
      warnings: [],
      tokenUsage: null,
      createdAt: new Date('2026-12-15T10:00:00Z'),
    };
    const second: LawAdvisorMessage = {
      id: 2,
      sessionId: 10,
      role: LawAdvisorMessageRole.Advisor,
      content: 'Cota standard este 19%.',
      citations: [],
      webSources: [],
      warnings: [],
      tokenUsage: { inputTokens: 400, outputTokens: 30 },
      createdAt: new Date('2026-12-15T10:00:02Z'),
    };

    const find = vi
      .fn()
      .mockResolvedValueOnce([first, second])
      .mockResolvedValueOnce([second, first])
      .mockResolvedValueOnce([first, second]);
    const count = vi.fn().mockResolvedValue(2);
    const create = vi.fn((data: Partial<LawAdvisorMessage>) => ({
      id: 3,
      createdAt: new Date('2026-12-15T10:01:00Z'),
      ...data,
    }));
    const save = vi.fn(async (entity: LawAdvisorMessage) => entity);

    const repository = new LawAdvisorMessageRepository({
      find,
      count,
      create,
      save,
    } as unknown as Repository<LawAdvisorMessage>);

    const ordered = await repository.listForSession(10);
    expect(ordered).toEqual([first, second]);
    expect(find).toHaveBeenNthCalledWith(1, {
      where: { sessionId: 10 },
      order: { createdAt: 'ASC', id: 'ASC' },
    });

    const recent = await repository.findRecentForSession(10, 6);
    expect(recent).toEqual([first, second]);
    expect(find).toHaveBeenNthCalledWith(2, {
      where: { sessionId: 10 },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: 6,
    });

    expect(await repository.listForSessions([])).toEqual([]);
    const bulk = await repository.listForSessions([10]);
    expect(bulk).toEqual([first, second]);
    expect(find).toHaveBeenNthCalledWith(3, {
      where: { sessionId: In([10]) },
      order: { sessionId: 'ASC', createdAt: 'ASC', id: 'ASC' },
    });

    expect(await repository.countForSession(10)).toBe(2);

    const inserted = await repository.insertMessage({
      sessionId: 10,
      role: LawAdvisorMessageRole.User,
      content: 'Dar cota redusă?',
    });
    expect(inserted).toMatchObject({
      sessionId: 10,
      role: LawAdvisorMessageRole.User,
      content: 'Dar cota redusă?',
      citations: [],
      webSources: [],
      warnings: [],
      tokenUsage: null,
    });
  });
});
