import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { LawIngestionOutcome } from './dto/law-advisor.enums.js';

@Entity('law_ingestion_runs')
@Index('idx_law_ingestion_runs_document_key_created_at', { synchronize: false })
export class LawIngestionRun {
  @PrimaryGeneratedColumn('identity', {
    type: 'integer',
    generatedIdentity: 'ALWAYS',
    primaryKeyConstraintName: 'law_ingestion_runs_pkey',
  })
  id!: number;

  @Column({ name: 'document_key', type: 'text' })
  documentKey!: string;

  @Column({ name: 'source_url', type: 'text' })
  sourceUrl!: string;

  @Column({ name: 'source_hash', type: 'text', nullable: true })
  sourceHash!: string | null;

  @Column({ name: 'fetched_at', type: 'timestamptz', default: () => 'now()' })
  fetchedAt!: Date;

  @Column({ name: 'law_edition', type: 'text', nullable: true })
  lawEdition!: string | null;

  @Column({ name: 'norms_edition', type: 'text', nullable: true })
  normsEdition!: string | null;

  @Column({ name: 'as_of_year', type: 'integer', nullable: true })
  asOfYear!: number | null;

  @Column({ name: 'chunker_version', type: 'integer' })
  chunkerVersion!: number;

  @Column({ type: 'text' })
  outcome!: LawIngestionOutcome;

  @Column({ name: 'total_chunks', type: 'integer', default: 0 })
  totalChunks!: number;

  @Column({ name: 'embedded_chunks', type: 'integer', default: 0 })
  embeddedChunks!: number;

  @Column({ name: 'reused_chunks', type: 'integer', default: 0 })
  reusedChunks!: number;

  @Column({ name: 'dropped_chunks', type: 'integer', default: 0 })
  droppedChunks!: number;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
