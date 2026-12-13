import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  FiscalDeliveryStatus,
  type FiscalNotificationChannel,
} from './dto/fiscal-calendar.enums.js';

@Entity('fiscal_notification_deliveries')
@Index('uq_fiscal_deliveries_accountant', { synchronize: false })
@Index('uq_fiscal_deliveries_company', { synchronize: false })
@Index('idx_fiscal_notification_deliveries_accountant_created', {
  synchronize: false,
})
@Index('idx_fiscal_notification_deliveries_company', { synchronize: false })
export class FiscalNotificationDelivery {
  @PrimaryGeneratedColumn('identity', {
    type: 'integer',
    generatedIdentity: 'ALWAYS',
    primaryKeyConstraintName: 'fiscal_notification_deliveries_pkey',
  })
  id: number;

  @Column({ name: 'accountant_id', type: 'integer' })
  accountantId: number;

  @Column({ name: 'company_id', type: 'integer', nullable: true })
  companyId: number | null;

  @Column({ name: 'due_date', type: 'date' })
  dueDate: string;

  @Column({ name: 'lead_days', type: 'smallint' })
  leadDays: number;

  @Column({ name: 'channel', type: 'text' })
  channel: FiscalNotificationChannel;

  @Column({
    name: 'status',
    type: 'text',
    default: FiscalDeliveryStatus.Sending,
  })
  status: FiscalDeliveryStatus;

  @Column({ name: 'provider_message_id', type: 'text', nullable: true })
  providerMessageId: string | null;

  @Column({
    name: 'matched_summary',
    type: 'jsonb',
    default: () => "'{}'::jsonb",
  })
  matchedSummary: Record<string, unknown>;

  @Column({ name: 'error', type: 'text', nullable: true })
  error: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
