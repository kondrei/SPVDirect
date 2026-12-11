import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { EmbeddingProviderName } from './dto/law-advisor.enums.js';

@Entity('law_documents')
@Unique('law_documents_key_unique', ['key'])
export class LawDocument {
  @PrimaryGeneratedColumn('identity', {
    type: 'integer',
    generatedIdentity: 'ALWAYS',
    primaryKeyConstraintName: 'law_documents_pkey',
  })
  id!: number;

  @Column({ type: 'text' })
  key!: string;

  @Column({ type: 'text' })
  title!: string;

  @Column({ name: 'source_url', type: 'text' })
  sourceUrl!: string;

  @Column({ name: 'source_hash', type: 'text' })
  sourceHash!: string;

  @Column({
    name: 'embedding_provider',
    type: 'text',
    default: EmbeddingProviderName.Gemini,
  })
  embeddingProvider!: EmbeddingProviderName;

  @Column({ name: 'embedding_model', type: 'text' })
  embeddingModel!: string;

  @Column({ name: 'embedding_dimensions', type: 'integer' })
  embeddingDimensions!: number;

  @Column({ name: 'chunk_count', type: 'integer', default: 0 })
  chunkCount!: number;

  @Column({ name: 'ingested_at', type: 'timestamptz', default: () => 'now()' })
  ingestedAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
