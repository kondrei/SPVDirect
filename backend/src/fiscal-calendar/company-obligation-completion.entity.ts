import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import type { FiscalObligationCode } from './dto/fiscal-calendar.enums.js';

@Entity('company_obligation_completions')
@Index('idx_company_obligation_completions_due_date', ['dueDate'])
export class CompanyObligationCompletion {
  @PrimaryColumn({
    name: 'company_id',
    type: 'integer',
    primaryKeyConstraintName: 'company_obligation_completions_pkey',
  })
  companyId: number;

  @PrimaryColumn({
    name: 'obligation_code',
    type: 'varchar',
    length: 40,
    primaryKeyConstraintName: 'company_obligation_completions_pkey',
  })
  obligationCode: FiscalObligationCode;

  @PrimaryColumn({
    name: 'due_date',
    type: 'date',
    primaryKeyConstraintName: 'company_obligation_completions_pkey',
  })
  dueDate: string;

  @Column({
    name: 'completed_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  completedAt: Date;
}
