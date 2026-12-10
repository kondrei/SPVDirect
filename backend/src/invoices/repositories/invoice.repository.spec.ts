import type { Repository } from 'typeorm';
import { EU_NON_RO_VAT_SQL_REGEX } from '../dto/invoice.constants.js';
import type { Invoice } from '../invoice.entity.js';
import { InvoiceRepository } from './invoice.repository.js';

describe('InvoiceRepository.companiesWithIntraEuInPeriod', () => {
  it('queries distinct company ids with non-storno EU buyer VAT codes in period', async () => {
    const qb = {
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawMany: vi
        .fn()
        .mockResolvedValue([{ companyId: '12' }, { companyId: 34 }]),
    };
    const createQueryBuilder = vi.fn().mockReturnValue(qb);
    const repository = new InvoiceRepository({
      createQueryBuilder,
    } as unknown as Repository<Invoice>);

    const result = await repository.companiesWithIntraEuInPeriod(
      5,
      '2026-02-01',
      '2026-02-28',
    );

    expect(createQueryBuilder).toHaveBeenCalledWith('i');
    expect(qb.select).toHaveBeenCalledWith('DISTINCT i.companyId', 'companyId');
    expect(qb.where).toHaveBeenCalledWith('i.accountantId = :accountantId', {
      accountantId: 5,
    });
    expect(qb.andWhere).toHaveBeenCalledWith(
      'i.issueDate >= :fromDate AND i.issueDate <= :toDate',
      { fromDate: '2026-02-01', toDate: '2026-02-28' },
    );
    expect(qb.andWhere).toHaveBeenCalledWith('i.stornoOfInvoiceId IS NULL');
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('~ :euVatRegex'),
      { euVatRegex: EU_NON_RO_VAT_SQL_REGEX },
    );
    expect(result).toEqual([12, 34]);
  });
});
