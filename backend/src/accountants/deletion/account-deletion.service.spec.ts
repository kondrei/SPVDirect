import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { AuthorizationLink } from '../../anaf/authorization-links/authorization-link.entity.js';
import type { AnafConnectionsService } from '../../anaf/services/anaf-connections.service.js';
import { SpvMessage } from '../../anaf/spv/spv-message.entity.js';
import { hashPassword } from '../../common/crypto/password.js';
import type { SnsNotificationService } from '../../common/sns/sns-notification.service.js';
import { Company } from '../../companies/company.entity.js';
import { EfacturaInvoice } from '../../efactura/efactura-invoice.entity.js';
import { EfacturaUpload } from '../../efactura/efactura-upload.entity.js';
import { AccountantNotificationSettings } from '../../fiscal-calendar/accountant-notification-settings.entity.js';
import { AccountantNotificationSettingsRepository } from '../../fiscal-calendar/repositories/accountant-notification-settings.repository.js';
import { Invoice } from '../../invoices/invoice.entity.js';
import { Accountant } from '../accountant.entity.js';
import {
  ACCOUNT_UPLOAD_IN_PROGRESS,
  AccountDeletionService,
  WRONG_PASSWORD,
} from './account-deletion.service.js';
import { AuthorizationLinkRepository } from '../../anaf/authorization-links/repositories/authorization-link.repository.js';
import { AccountantMfa } from '../../auth/accountant-mfa.entity.js';
import { AccountantMfaRepository } from '../../auth/repositories/accountant-mfa.repository.js';
import { SpvMessageRepository } from '../../anaf/spv/repositories/spv-message.repository.js';
import { CompanyRepository } from '../../companies/repositories/company.repository.js';
import { EfacturaInvoiceRepository } from '../../efactura/repositories/efactura-invoice.repository.js';
import { EfacturaUploadRepository } from '../../efactura/repositories/efactura-upload.repository.js';
import { InvoiceRepository } from '../../invoices/repositories/invoice.repository.js';
import { AccountantRepository } from '../repositories/accountant.repository.js';

async function setup({
  sending = false,
  found = true,
  snsSubscriptionArn = null as string | null,
} = {}) {
  const passwordHash = await hashPassword('parola-corecta');
  const calls: unknown[][] = [];
  const builder = {
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    getOne: vi.fn().mockResolvedValue(found ? { id: 1, passwordHash } : null),
  };
  const manager = {
    find: vi.fn().mockResolvedValue([{ id: 7 }]),
    existsBy: vi.fn().mockResolvedValue(sending),
    softDelete: vi.fn((target: unknown, criteria: unknown) => {
      calls.push(['softDelete', target, criteria]);
      return Promise.resolve({});
    }),
    delete: vi.fn((target: unknown, criteria: unknown) => {
      calls.push(['delete', target, criteria]);
      return Promise.resolve({});
    }),
    update: vi.fn((target: unknown, criteria: unknown, values: unknown) => {
      calls.push(['update', target, criteria, values]);
      return Promise.resolve({});
    }),
  };
  const accountants = {
    createQueryBuilder: vi.fn().mockReturnValue(builder),
  };
  const settingsRepo = {
    findByAccountantId: vi.fn().mockResolvedValue(
      snsSubscriptionArn
        ? { accountantId: 1, snsEmailEnabled: true, snsSubscriptionArn }
        : null,
    ),
    disableSnsEmail: vi.fn((m: typeof manager, id: number) =>
      m.update(
        AccountantNotificationSettings,
        { accountantId: id },
        { snsEmailEnabled: false },
      ),
    ),
    clearSnsSubscriptionArn: vi.fn().mockResolvedValue(undefined),
  };
  const dataSource = {
    transaction: vi.fn((work: (m: typeof manager) => Promise<unknown>) =>
      work(manager),
    ),
  };
  const anaf = { removeAll: vi.fn().mockResolvedValue([]) };
  const snsNotificationService = {
    unsubscribe: vi.fn().mockResolvedValue(true),
  };
  const service = new AccountDeletionService(
    dataSource as unknown as DataSource,
    anaf as unknown as AnafConnectionsService,
    new AccountantRepository(accountants as never),
    new CompanyRepository({} as never),
    new InvoiceRepository({} as never),
    new EfacturaUploadRepository({} as never),
    new EfacturaInvoiceRepository({} as never),
    new SpvMessageRepository({} as never),
    new AuthorizationLinkRepository({} as never),
    new AccountantMfaRepository({} as never),
    settingsRepo as unknown as AccountantNotificationSettingsRepository,
    snsNotificationService as unknown as SnsNotificationService,
  );
  return {
    service,
    calls,
    manager,
    dataSource,
    anaf,
    settingsRepo,
    snsNotificationService,
  };
}

describe('AccountDeletionService.softDelete', () => {
  it('marks the account and all its data as deleted in one transaction', async () => {
    const { service, calls, dataSource, manager } = await setup();
    await service.softDelete(1, 'parola-corecta');
    expect(dataSource.transaction).toHaveBeenCalledOnce();
    expect(manager.find).toHaveBeenCalledWith(
      Company,
      expect.objectContaining({
        where: { accountantId: 1 },
        lock: { mode: 'pessimistic_write' },
      }),
    );
    expect(manager.find.mock.invocationCallOrder[0]).toBeLessThan(
      manager.existsBy.mock.invocationCallOrder[0],
    );
    expect(calls).toEqual([
      ['softDelete', Invoice, { accountantId: 1 }],
      ['softDelete', EfacturaUpload, { accountantId: 1 }],
      ['softDelete', EfacturaInvoice, { accountantId: 1 }],
      ['softDelete', SpvMessage, { accountantId: 1 }],
      ['softDelete', Company, { accountantId: 1 }],
      ['delete', AuthorizationLink, { accountantId: 1 }],
      ['delete', AccountantMfa, { accountantId: 1 }],
      [
        'update',
        AccountantNotificationSettings,
        { accountantId: 1 },
        { snsEmailEnabled: false },
      ],
      ['update', Accountant, { id: 1 }, { status: 'deleted' }],
      ['softDelete', Accountant, { id: 1 }],
    ]);
  });

  it('revokes ANAF certificates, unsubscribes SNS after commit, and clears ARN on success', async () => {
    const arn = 'arn:aws:sns:eu-central-1:123:topic:sub-1';
    const { service, anaf, dataSource, settingsRepo, snsNotificationService } =
      await setup({
        snsSubscriptionArn: arn,
      });
    await service.softDelete(1, 'parola-corecta');
    expect(anaf.removeAll).toHaveBeenCalledWith(1);
    expect(snsNotificationService.unsubscribe).toHaveBeenCalledWith(1, arn);
    expect(settingsRepo.clearSnsSubscriptionArn).toHaveBeenCalledWith(1);
    expect(
      dataSource.transaction.mock.invocationCallOrder[0],
    ).toBeLessThan(anaf.removeAll.mock.invocationCallOrder[0]);
  });

  it('preserves SNS ARN when unsubscribe fails so PurgeJob can retry later', async () => {
    const arn = 'arn:aws:sns:eu-central-1:123:topic:sub-1';
    const { service, settingsRepo, snsNotificationService } = await setup({
      snsSubscriptionArn: arn,
    });
    snsNotificationService.unsubscribe.mockRejectedValueOnce(
      new Error('sns timeout'),
    );
    await expect(
      service.softDelete(1, 'parola-corecta'),
    ).resolves.toBeUndefined();
    expect(settingsRepo.clearSnsSubscriptionArn).not.toHaveBeenCalled();
  });

  it('preserves SNS ARN when unsubscribe returns false so PurgeJob can retry later', async () => {
    const arn = 'arn:aws:sns:eu-central-1:123:topic:sub-1';
    const { service, settingsRepo, snsNotificationService } = await setup({
      snsSubscriptionArn: arn,
    });
    snsNotificationService.unsubscribe.mockResolvedValueOnce(false);
    await expect(
      service.softDelete(1, 'parola-corecta'),
    ).resolves.toBeUndefined();
    expect(snsNotificationService.unsubscribe).toHaveBeenCalledWith(1, arn);
    expect(settingsRepo.clearSnsSubscriptionArn).not.toHaveBeenCalled();
  });

  it('refuses a wrong password and changes nothing', async () => {
    const { service, dataSource, anaf } = await setup();
    const err = await service.softDelete(1, 'alta').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as Error).message).toBe(WRONG_PASSWORD);
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(anaf.removeAll).not.toHaveBeenCalled();
  });

  it('refuses while an invoice is being sent to ANAF', async () => {
    const { service, calls, anaf, manager } = await setup({ sending: true });
    const err = await service
      .softDelete(1, 'parola-corecta')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as Error).message).toBe(ACCOUNT_UPLOAD_IN_PROGRESS);
    expect(manager.existsBy).toHaveBeenCalledWith(EfacturaUpload, {
      accountantId: 1,
      status: 'sending',
    });
    expect(calls).toEqual([]);
    expect(anaf.removeAll).not.toHaveBeenCalled();
  });

  it('answers 404 for an account that is gone', async () => {
    const { service } = await setup({ found: false });
    await expect(
      service.softDelete(1, 'parola-corecta'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
