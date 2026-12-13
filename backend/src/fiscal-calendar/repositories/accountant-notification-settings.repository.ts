import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, type EntityManager } from 'typeorm';
import { AccountantNotificationSettings } from '../accountant-notification-settings.entity.js';

@Injectable()
export class AccountantNotificationSettingsRepository {
  constructor(
    @InjectRepository(AccountantNotificationSettings)
    private readonly accountantNotificationSettingsRepository: Repository<AccountantNotificationSettings>,
  ) {}

  findByAccountantId(
    accountantId: number,
    manager?: EntityManager,
  ): Promise<AccountantNotificationSettings | null> {
    const repo = manager
      ? manager.getRepository(AccountantNotificationSettings)
      : this.accountantNotificationSettingsRepository;
    return repo.findOneBy({
      accountantId,
    });
  }

  findByAccountantIds(
    accountantIds: number[],
  ): Promise<AccountantNotificationSettings[]> {
    if (!accountantIds.length) return Promise.resolve([]);
    return this.accountantNotificationSettingsRepository.find({
      where: { accountantId: In(accountantIds) },
    });
  }

  async upsert(
    data: Partial<AccountantNotificationSettings> &
      Pick<AccountantNotificationSettings, 'accountantId'>,
    manager?: EntityManager,
  ): Promise<AccountantNotificationSettings> {
    const repo = manager
      ? manager.getRepository(AccountantNotificationSettings)
      : this.accountantNotificationSettingsRepository;
    await repo.upsert(data, ['accountantId']);
    return repo.findOneByOrFail({ accountantId: data.accountantId });
  }

  async disableSnsEmail(
    manager: EntityManager,
    accountantId: number,
  ): Promise<void> {
    await manager.update(
      AccountantNotificationSettings,
      { accountantId },
      { snsEmailEnabled: false },
    );
  }

  async clearSnsSubscriptionArn(accountantId: number): Promise<void> {
    await this.accountantNotificationSettingsRepository.update(
      { accountantId },
      { snsSubscriptionArn: null },
    );
  }
}
