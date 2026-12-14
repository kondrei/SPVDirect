import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager } from 'typeorm';
import type { UpsertLawDocumentInput } from '../dto/law-advisor.types.js';
import { LawDocument } from '../law-document.entity.js';

@Injectable()
export class LawDocumentRepository {
  constructor(
    @InjectRepository(LawDocument)
    private readonly lawDocumentRepository: Repository<LawDocument>,
  ) {}

  findByKey(key: string): Promise<LawDocument | null> {
    return this.lawDocumentRepository.findOne({ where: { key } });
  }

  listAll(): Promise<LawDocument[]> {
    return this.lawDocumentRepository.find({ order: { key: 'ASC' } });
  }

  async updateFetchedAt(id: number, fetchedAt: Date): Promise<void> {
    await this.lawDocumentRepository.update({ id }, { fetchedAt });
  }

  async upsert(
    manager: EntityManager,
    input: UpsertLawDocumentInput,
  ): Promise<LawDocument> {
    const existing = await manager.findOne(LawDocument, {
      where: { key: input.key },
    });
    if (existing) {
      existing.title = input.title;
      existing.sourceUrl = input.sourceUrl;
      existing.sourceHash = input.sourceHash;
      existing.fetchedAt = input.fetchedAt;
      existing.lawEdition = input.lawEdition;
      existing.normsEdition = input.normsEdition;
      existing.asOfYear = input.asOfYear;
      existing.chunkerVersion = input.chunkerVersion;
      existing.embeddingProvider = input.embeddingProvider;
      existing.embeddingModel = input.embeddingModel;
      existing.embeddingDimensions = input.embeddingDimensions;
      existing.chunkCount = input.chunkCount;
      existing.ingestedAt = input.ingestedAt;
      return manager.save(LawDocument, existing);
    }
    const created = manager.create(LawDocument, {
      key: input.key,
      title: input.title,
      sourceUrl: input.sourceUrl,
      sourceHash: input.sourceHash,
      fetchedAt: input.fetchedAt,
      lawEdition: input.lawEdition,
      normsEdition: input.normsEdition,
      asOfYear: input.asOfYear,
      chunkerVersion: input.chunkerVersion,
      embeddingProvider: input.embeddingProvider,
      embeddingModel: input.embeddingModel,
      embeddingDimensions: input.embeddingDimensions,
      chunkCount: input.chunkCount,
      ingestedAt: input.ingestedAt,
    });
    return manager.save(LawDocument, created);
  }
}
