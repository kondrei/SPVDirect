import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { EMBEDDING_DIMENSIONS } from './dto/law-advisor.constants.js';
import { LawCode } from './dto/law-advisor.enums.js';

@Entity('law_chunks')
@Unique('law_chunks_document_chunk_unique', ['documentId', 'chunkIndex'])
@Index('idx_law_chunks_article_ref_lower', { synchronize: false })
@Index('idx_law_chunks_search_vector', { synchronize: false })
@Index('idx_law_chunks_embedding_hnsw', { synchronize: false })
export class LawChunk {
  @PrimaryGeneratedColumn('identity', {
    type: 'integer',
    generatedIdentity: 'ALWAYS',
    primaryKeyConstraintName: 'law_chunks_pkey',
  })
  id!: number;

  @Column({ name: 'document_id', type: 'integer' })
  documentId!: number;

  @Column({ name: 'chunk_index', type: 'integer' })
  chunkIndex!: number;

  @Column({ name: 'law_code', type: 'text', default: LawCode.CodFiscal })
  lawCode!: string;

  @Column({ type: 'text', default: '' })
  title!: string;

  @Column({ type: 'text', default: '' })
  chapter!: string;

  @Column({ type: 'text', default: '' })
  section!: string;

  @Column({ name: 'article_ref', type: 'text', nullable: true })
  articleRef!: string | null;

  @Column({ name: 'paragraph_ref', type: 'text', nullable: true })
  paragraphRef!: string | null;

  @Column({ name: 'heading_path', type: 'text' })
  headingPath!: string;

  @Column({ name: 'is_methodological_norm', type: 'boolean', default: false })
  isMethodologicalNorm!: boolean;

  @Column({ name: 'is_transitional', type: 'boolean', default: false })
  isTransitional!: boolean;

  @Column({
    name: 'referenced_years',
    type: 'integer',
    array: true,
    default: () => "'{}'::integer[]",
  })
  referencedYears!: number[];

  @Column({ name: 'effective_from', type: 'date', nullable: true })
  effectiveFrom!: string | null;

  @Column({ name: 'effective_to', type: 'date', nullable: true })
  effectiveTo!: string | null;

  @Column({ type: 'text' })
  content!: string;

  @Column({ name: 'content_hash', type: 'text' })
  contentHash!: string;

  @Column({
    type: 'vector',
    length: EMBEDDING_DIMENSIONS,
    select: false,
  })
  embedding!: number[];

  @Column({
    name: 'search_vector',
    type: 'tsvector',
    generatedType: 'STORED',
    asExpression: `to_tsvector('romanian', coalesce("article_ref", '') || ' ' || "heading_path" || ' ' || "content")`,
    select: false,
    nullable: true,
  })
  searchVector!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
