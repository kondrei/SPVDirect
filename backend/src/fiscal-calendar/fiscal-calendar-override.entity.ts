import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { FiscalObligationCode } from './dto/fiscal-calendar.enums.js';

@Entity('fiscal_calendar_overrides')
@Index('uq_fiscal_calendar_overrides_slot', ['year', 'month', 'obligationCode'], {
  unique: true,
})
export class FiscalCalendarOverride {
  @PrimaryGeneratedColumn('identity', {
    type: 'integer',
    generatedIdentity: 'ALWAYS',
    primaryKeyConstraintName: 'fiscal_calendar_overrides_pkey',
  })
  id: number;

  @Column({ name: 'year', type: 'smallint' })
  year: number;

  @Column({ name: 'month', type: 'smallint' })
  month: number;

  @Column({ name: 'obligation_code', type: 'varchar', length: 40 })
  obligationCode: FiscalObligationCode;

  @Column({ name: 'due_date', type: 'date' })
  dueDate: string;

  @Column({ name: 'source_url', type: 'text' })
  sourceUrl: string;

  @Column({
    name: 'anaf_verified_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  anafVerifiedAt: Date;
}
