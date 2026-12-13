import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { numericTransformer } from '../common/numeric.transformer.js';
import {
  IncomeTaxRegime,
  PayrollPeriod,
  VatFilingPeriod,
} from './dto/fiscal-calendar.enums.js';

@Entity('company_fiscal_profiles')
export class CompanyFiscalProfile {
  @PrimaryColumn({
    name: 'company_id',
    type: 'integer',
    primaryKeyConstraintName: 'company_fiscal_profiles_pkey',
  })
  companyId: number;

  @Column({
    name: 'income_tax_regime',
    type: 'text',
    default: IncomeTaxRegime.None,
  })
  incomeTaxRegime: IncomeTaxRegime;

  @Column({
    name: 'vat_filing_period',
    type: 'text',
    default: VatFilingPeriod.None,
  })
  vatFilingPeriod: VatFilingPeriod;

  @Column({
    name: 'payroll_period',
    type: 'text',
    default: PayrollPeriod.None,
  })
  payrollPeriod: PayrollPeriod;

  @Column({ name: 'has_intracommunity_ops', type: 'boolean', default: false })
  hasIntracommunityOps: boolean;

  @Column({ name: 'has_oss', type: 'boolean', default: false })
  hasOss: boolean;

  @Column({ name: 'has_excise', type: 'boolean', default: false })
  hasExcise: boolean;

  @Column({ name: 'agric_special_regime', type: 'boolean', default: false })
  agricSpecialRegime: boolean;

  @Column({ name: 'cult_regime', type: 'boolean', default: false })
  cultRegime: boolean;

  @Column({ name: 'bilant_employees_hint', type: 'integer', nullable: true })
  bilantEmployeesHint: number | null;

  @Column({
    name: 'bilant_turnover_hint',
    type: 'numeric',
    precision: 16,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  bilantTurnoverHint: number | null;

  @Column({ name: 'notify_client_by_email', type: 'boolean', default: false })
  notifyClientByEmail: boolean;

  @Column({ name: 'profile_confirmed_at', type: 'timestamptz', nullable: true })
  profileConfirmedAt: Date | null;

  @Column({ name: 'anaf_enriched_at', type: 'timestamptz', nullable: true })
  anafEnrichedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
