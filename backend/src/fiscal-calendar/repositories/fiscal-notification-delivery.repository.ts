import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository, type EntityManager } from 'typeorm';
import { MAX_JOB_ERROR_LENGTH } from '../../api-logs/dto/api-log.constants.js';
import { isUniqueViolation } from '../../common/db-errors.js';
import { Company } from '../../companies/company.entity.js';
import {
  FiscalDeliveryStatus,
  FiscalNotificationChannel,
} from '../dto/fiscal-calendar.enums.js';
import { FiscalNotificationDelivery } from '../fiscal-notification-delivery.entity.js';

@Injectable()
export class FiscalNotificationDeliveryRepository {
  constructor(
    @InjectRepository(FiscalNotificationDelivery)
    private readonly fiscalNotificationDeliveryRepository: Repository<FiscalNotificationDelivery>,
  ) {}

  claimAccountantDigest(
    accountantId: number,
    dueDate: string,
    leadDays: number,
    matchedSummary: Record<string, unknown>,
  ): Promise<FiscalNotificationDelivery | null> {
    return this.claim({
      accountantId,
      companyId: null,
      dueDate,
      leadDays,
      channel: FiscalNotificationChannel.SnsEmail,
      matchedSummary,
    });
  }

  claimClientEmail(
    accountantId: number,
    companyId: number,
    dueDate: string,
    leadDays: number,
    matchedSummary: Record<string, unknown>,
  ): Promise<FiscalNotificationDelivery | null> {
    return this.claim({
      accountantId,
      companyId,
      dueDate,
      leadDays,
      channel: FiscalNotificationChannel.ClientEmail,
      matchedSummary,
    });
  }

  async markSent(id: number, providerMessageId: string | null): Promise<void> {
    await this.fiscalNotificationDeliveryRepository.update(
      { id },
      {
        status: FiscalDeliveryStatus.Sent,
        providerMessageId,
        error: null,
      },
    );
  }

  async markFailed(id: number, error: string): Promise<void> {
    await this.fiscalNotificationDeliveryRepository.update(
      { id },
      {
        status: FiscalDeliveryStatus.Failed,
        error: error.slice(0, MAX_JOB_ERROR_LENGTH),
      },
    );
  }

  listRecentForAccountant(
    accountantId: number,
    limit: number,
  ): Promise<FiscalNotificationDelivery[]> {
    return this.fiscalNotificationDeliveryRepository
      .createQueryBuilder('d')
      .leftJoin(Company, 'c', 'c.id = d.companyId')
      .where('d.accountantId = :accountantId', { accountantId })
      .andWhere('(d.companyId IS NULL OR c.id IS NOT NULL)')
      .orderBy('d.createdAt', 'DESC')
      .addOrderBy('d.id', 'DESC')
      .take(limit)
      .getMany();
  }

  findForCompany(companyId: number): Promise<FiscalNotificationDelivery[]> {
    return this.fiscalNotificationDeliveryRepository.find({
      where: { companyId },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
  }

  findAccountantDigests(
    accountantId: number,
  ): Promise<FiscalNotificationDelivery[]> {
    return this.fiscalNotificationDeliveryRepository.find({
      where: { accountantId, companyId: IsNull() },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
  }

  async purgeCompany(manager: EntityManager, companyId: number): Promise<void> {
    await manager.delete(FiscalNotificationDelivery, { companyId });
  }

  private async claim(values: {
    accountantId: number;
    companyId: number | null;
    dueDate: string;
    leadDays: number;
    channel: FiscalNotificationChannel;
    matchedSummary: Record<string, unknown>;
  }): Promise<FiscalNotificationDelivery | null> {
    try {
      const entity = this.fiscalNotificationDeliveryRepository.create({
        ...values,
        status: FiscalDeliveryStatus.Sending,
        providerMessageId: null,
        error: null,
      });
      return await this.fiscalNotificationDeliveryRepository.save(entity);
    } catch (err) {
      if (isUniqueViolation(err)) return null;
      throw err;
    }
  }
}
