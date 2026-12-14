import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager } from 'typeorm';
import type { CreateLawIngestionRunInput } from '../dto/law-advisor.types.js';
import { LawIngestionRun } from '../law-ingestion-run.entity.js';

@Injectable()
export class LawIngestionRunRepository {
  constructor(
    @InjectRepository(LawIngestionRun)
    private readonly lawIngestionRunRepository: Repository<LawIngestionRun>,
  ) {}

  record(
    input: CreateLawIngestionRunInput,
    manager?: EntityManager,
  ): Promise<LawIngestionRun> {
    const payload = {
      documentKey: input.documentKey,
      sourceUrl: input.sourceUrl,
      sourceHash: input.sourceHash,
      fetchedAt: input.fetchedAt,
      lawEdition: input.lawEdition,
      normsEdition: input.normsEdition,
      asOfYear: input.asOfYear,
      chunkerVersion: input.chunkerVersion,
      outcome: input.outcome,
      totalChunks: input.totalChunks,
      embeddedChunks: input.embeddedChunks,
      reusedChunks: input.reusedChunks,
      droppedChunks: input.droppedChunks,
      errorMessage: input.errorMessage ?? null,
    };
    if (manager) {
      const entity = manager.create(LawIngestionRun, payload);
      return manager.save(LawIngestionRun, entity);
    }
    const entity = this.lawIngestionRunRepository.create(payload);
    return this.lawIngestionRunRepository.save(entity);
  }

  listRecentByDocumentKey(
    documentKey: string,
    limit: number,
  ): Promise<LawIngestionRun[]> {
    return this.lawIngestionRunRepository.find({
      where: { documentKey },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: limit,
    });
  }
}
