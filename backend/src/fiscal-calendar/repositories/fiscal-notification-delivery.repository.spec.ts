import { QueryFailedError, type EntityManager, type Repository } from 'typeorm';
import { Company } from '../../companies/company.entity.js';
import { PostgresErrorCode } from '../../common/dto/common.enums.js';
import {
  FiscalDeliveryStatus,
  FiscalNotificationChannel,
} from '../dto/fiscal-calendar.enums.js';
import { FiscalNotificationDelivery } from '../fiscal-notification-delivery.entity.js';
import { FiscalNotificationDeliveryRepository } from './fiscal-notification-delivery.repository.js';

describe('FiscalNotificationDeliveryRepository', () => {
  it('inserts sending claim row and returns null on unique constraint conflict', async () => {
    const entity = { id: 10, status: FiscalDeliveryStatus.Sending };
    const create = vi.fn().mockReturnValue(entity);
    const save = vi
      .fn()
      .mockResolvedValueOnce(entity)
      .mockRejectedValueOnce(
        new QueryFailedError('INSERT', [], {
          code: PostgresErrorCode.UniqueViolation,
        } as unknown as Error),
      );
    const repo = new FiscalNotificationDeliveryRepository({
      create,
      save,
      update: vi.fn(),
    } as unknown as Repository<FiscalNotificationDelivery>);

    const first = await repo.claimAccountantDigest(1, '2026-03-25', 3, {
      totalCompanies: 10,
    });
    const duplicate = await repo.claimAccountantDigest(1, '2026-03-25', 3, {
      totalCompanies: 10,
    });

    expect(first).toEqual(entity);
    expect(duplicate).toBeNull();
    expect(create).toHaveBeenCalledWith({
      accountantId: 1,
      companyId: null,
      dueDate: '2026-03-25',
      leadDays: 3,
      channel: FiscalNotificationChannel.SnsEmail,
      matchedSummary: { totalCompanies: 10 },
      status: FiscalDeliveryStatus.Sending,
      providerMessageId: null,
      error: null,
    });
  });

  it('marks sent, failed (truncating long errors), and purges company deliveries', async () => {
    const update = vi.fn().mockResolvedValue({});
    const deleteFn = vi.fn().mockResolvedValue({});
    const repo = new FiscalNotificationDeliveryRepository({
      update,
    } as unknown as Repository<FiscalNotificationDelivery>);

    await repo.markSent(10, 'msg-1');
    expect(update).toHaveBeenCalledWith(
      { id: 10 },
      {
        status: FiscalDeliveryStatus.Sent,
        providerMessageId: 'msg-1',
        error: null,
      },
    );

    await repo.markFailed(10, 'x'.repeat(700));
    expect(update).toHaveBeenLastCalledWith(
      { id: 10 },
      {
        status: FiscalDeliveryStatus.Failed,
        error: 'x'.repeat(500),
      },
    );

    await repo.purgeCompany(
      { delete: deleteFn } as unknown as EntityManager,
      7,
    );
    expect(deleteFn).toHaveBeenCalledWith(FiscalNotificationDelivery, {
      companyId: 7,
    });
  });

  it('excludes deliveries for soft-deleted companies when listing recent accountant deliveries', async () => {
    const rows = [{ id: 1, companyId: null }];
    const qb = {
      leftJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue(rows),
    };
    const createQueryBuilder = vi.fn().mockReturnValue(qb);
    const repo = new FiscalNotificationDeliveryRepository({
      createQueryBuilder,
    } as unknown as Repository<FiscalNotificationDelivery>);

    const result = await repo.listRecentForAccountant(5, 25);

    expect(result).toEqual(rows);
    expect(createQueryBuilder).toHaveBeenCalledWith('d');
    expect(qb.leftJoin).toHaveBeenCalledWith(
      Company,
      'c',
      'c.id = d.companyId',
    );
    expect(qb.where).toHaveBeenCalledWith('d.accountantId = :accountantId', {
      accountantId: 5,
    });
    expect(qb.andWhere).toHaveBeenCalledWith(
      '(d.companyId IS NULL OR c.id IS NOT NULL)',
    );
    expect(qb.orderBy).toHaveBeenCalledWith('d.createdAt', 'DESC');
    expect(qb.addOrderBy).toHaveBeenCalledWith('d.id', 'DESC');
    expect(qb.take).toHaveBeenCalledWith(25);
    expect(qb.getMany).toHaveBeenCalledOnce();
  });
});
