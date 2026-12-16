import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { LawAdvisorMessageRole } from './dto/law-advisor.enums.js';
import type {
  LawCitation,
  LawWebSource,
  LlmTokenUsage,
} from './dto/law-advisor.types.js';

@Entity('law_advisor_messages')
export class LawAdvisorMessage {
  @PrimaryGeneratedColumn('identity', {
    type: 'integer',
    generatedIdentity: 'ALWAYS',
    primaryKeyConstraintName: 'law_advisor_messages_pkey',
  })
  id!: number;

  @Column({ name: 'session_id', type: 'integer' })
  sessionId!: number;

  @Column({ type: 'text' })
  role!: LawAdvisorMessageRole;

  @Column({ type: 'text' })
  content!: string;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  citations!: LawCitation[];

  @Column({
    name: 'web_sources',
    type: 'jsonb',
    default: () => "'[]'::jsonb",
  })
  webSources!: LawWebSource[];

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  warnings!: string[];

  @Column({ name: 'token_usage', type: 'jsonb', nullable: true })
  tokenUsage!: LlmTokenUsage | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
