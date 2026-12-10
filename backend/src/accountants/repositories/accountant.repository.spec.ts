import { MoreThan, type EntityManager, type Repository } from 'typeorm';
import { Accountant } from '../accountant.entity.js';
import { AccountStatus } from '../dto/accountant.enums.js';
import { AccountantRepository } from './accountant.repository.js';

describe('AccountantRepository', () => {
  it('stamps mfa_changed_at through the transaction manager', async () => {
    const update = vi.fn().mockResolvedValue({ affected: 1 });
    const repository = new AccountantRepository({} as Repository<Accountant>);
    const at = new Date('2026-10-23T10:00:00Z');
    await repository.markMfaChanged(
      { update } as unknown as EntityManager,
      7,
      at,
    );
    expect(update).toHaveBeenCalledWith(
      Accountant,
      { id: 7 },
      { mfaChangedAt: at },
    );
  });

  it('pages active accountants ordered by id after cursor', async () => {
    const find = vi
      .fn()
      .mockResolvedValue([{ id: 8, email: 'a@b.ro', name: 'Ana' }]);
    const repository = new AccountantRepository({
      find,
    } as unknown as Repository<Accountant>);

    const rows = await repository.findActivePage(5, 50);

    expect(find).toHaveBeenCalledWith({
      select: { id: true, email: true, name: true },
      where: { status: AccountStatus.Active, id: MoreThan(5) },
      order: { id: 'ASC' },
      take: 50,
    });
    expect(rows).toEqual([{ id: 8, email: 'a@b.ro', name: 'Ana' }]);
  });
});
