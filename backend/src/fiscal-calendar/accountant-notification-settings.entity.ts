import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('accountant_notification_settings')
export class AccountantNotificationSettings {
  @PrimaryColumn({
    name: 'accountant_id',
    type: 'integer',
    primaryKeyConstraintName: 'accountant_notification_settings_pkey',
  })
  accountantId: number;

  @Column({ name: 'sns_email_enabled', type: 'boolean', default: false })
  snsEmailEnabled: boolean;

  @Column({ name: 'sns_subscription_arn', type: 'text', nullable: true })
  snsSubscriptionArn: string | null;

  @Column({
    name: 'auto_notify_unconfirmed_companies',
    type: 'boolean',
    default: false,
  })
  autoNotifyUnconfirmedCompanies: boolean;

  @Column({
    name: 'lead_days',
    type: 'smallint',
    array: true,
    default: () => 'ARRAY[7,3,1]::smallint[]',
  })
  leadDays: number[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
