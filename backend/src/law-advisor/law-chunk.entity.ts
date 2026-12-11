import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { EMBEDDING_DIMENSIONS } from './dto/law-advisor.constants.js';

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

  @Column({ name: 'article_ref', type: 'text', nullable: true })
  articleRef!: string | null;

  @Column({ name: 'heading_path', type: 'text' })
  headingPath!: string;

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
