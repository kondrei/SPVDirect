import type { EntityManager, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { LAW_ADVISOR_SESSIONS_LIST_LIMIT } from '../dto/law-advisor.constants.js';
import { LawAdvisorSession } from '../law-advisor-session.entity.js';
import { LawAdvisorSessionRepository } from './law-advisor-session.repository.js';

describe('LawAdvisorSessionRepository', () => {
  it('lists an accountant sessions newest first and scopes findOwned, updateTitle, and deleteOwned by accountantId', async () => {
    const sample: LawAdvisorSession = {
      id: 11,
      accountantId: 3,
      title: 'Termen facturare art. 319',
      createdAt: new Date('2026-12-15T10:00:00Z'),
      updatedAt: new Date('2026-12-15T10:05:00Z'),
    };
    const find = vi.fn().mockResolvedValue([sample]);
    const findOne = vi
      .fn()
      .mockResolvedValueOnce(sample)
      .mockResolvedValueOnce(null);
    const create = vi.fn((data: Partial<LawAdvisorSession>) => ({
      id: 12,
      ...data,
    }));
    const save = vi.fn(async (entity: LawAdvisorSession) => entity);
    const update = vi.fn().mockResolvedValue({ affected: 1 });
    const del = vi
      .fn()
      .mockResolvedValueOnce({ affected: 1 })
      .mockResolvedValueOnce({ affected: 0 });

    const repository = new LawAdvisorSessionRepository({
      find,
      findOne,
      create,
      save,
      update,
      delete: del,
    } as unknown as Repository<LawAdvisorSession>);

    const rows = await repository.listOfAccountant(3);
    expect(rows).toEqual([sample]);
    expect(find).toHaveBeenCalledWith({
      where: { accountantId: 3 },
      order: { updatedAt: 'DESC', id: 'DESC' },
      take: LAW_ADVISOR_SESSIONS_LIST_LIMIT,
    });

    await repository.listAllOfAccountant(3);
    expect(find).toHaveBeenLastCalledWith({
      where: { accountantId: 3 },
      order: { createdAt: 'ASC', id: 'ASC' },
    });

    const created = await repository.createSession(3, 'Conversație nouă');
    expect(created).toMatchObject({
      id: 12,
      accountantId: 3,
      title: 'Conversație nouă',
    });

    const renamed = await repository.updateTitle(3, 11, 'Plafon micro 2026');
    expect(findOne).toHaveBeenCalledWith({
      where: { id: 11, accountantId: 3 },
    });
    expect(renamed?.title).toBe('Plafon micro 2026');

    const missing = await repository.updateTitle(99, 11, 'Alt contabil');
    expect(missing).toBeNull();

    const touchedAt = new Date('2026-12-15T11:00:00Z');
    const txUpdate = vi.fn().mockResolvedValue({ affected: 1 });
    const manager = {
      getRepository: vi.fn().mockReturnValue({ update: txUpdate }),
    } as unknown as EntityManager;
    await repository.touchSession(11, touchedAt, 'Titlu generat', manager);
    expect(txUpdate).toHaveBeenCalledWith(
      { id: 11 },
      { title: 'Titlu generat', updatedAt: touchedAt },
    );

    expect(await repository.deleteOwned(3, 11)).toBe(true);
    expect(del).toHaveBeenCalledWith({ id: 11, accountantId: 3 });
    expect(await repository.deleteOwned(99, 11)).toBe(false);
  });
});
