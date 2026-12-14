import type { EntityManager, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import {
  EmbeddingProviderName,
  LawDocumentKey,
} from '../dto/law-advisor.enums.js';
import type { UpsertLawDocumentInput } from '../dto/law-advisor.types.js';
import { LawDocument } from '../law-document.entity.js';
import { LawDocumentRepository } from './law-document.repository.js';

describe('LawDocumentRepository', () => {
  const sampleInput: UpsertLawDocumentInput = {
    key: LawDocumentKey.CodFiscal,
    title: 'Codul Fiscal 2026',
    sourceUrl:
      'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme_2023.htm',
    sourceHash: 'hash-new',
    fetchedAt: new Date('2026-12-13T08:00:00.000Z'),
    lawEdition: 'LEGEA nr. 204/2026',
    normsEdition: 'Hotărârea Guvernului nr. 602/2025',
    asOfYear: 2026,
    chunkerVersion: 2,
    embeddingProvider: EmbeddingProviderName.Gemini,
    embeddingModel: 'gemini-embedding-2',
    embeddingDimensions: 768,
    chunkCount: 1500,
    ingestedAt: new Date('2026-12-13T08:01:00.000Z'),
  };

  it('queries by document key, updates fetchedAt, and lists documents ordered ascending by key', async () => {
    const findOne = vi.fn().mockResolvedValue({ id: 1 });
    const find = vi.fn().mockResolvedValue([{ id: 1 }]);
    const update = vi.fn().mockResolvedValue(undefined);
    const repo = new LawDocumentRepository({
      findOne,
      find,
      update,
    } as unknown as Repository<LawDocument>);

    await expect(repo.findByKey(LawDocumentKey.CodFiscal)).resolves.toEqual({
      id: 1,
    });
    expect(findOne).toHaveBeenCalledWith({
      where: { key: LawDocumentKey.CodFiscal },
    });

    const refreshed = new Date('2026-12-13T10:00:00.000Z');
    await repo.updateFetchedAt(1, refreshed);
    expect(update).toHaveBeenCalledWith({ id: 1 }, { fetchedAt: refreshed });

    await expect(repo.listAll()).resolves.toEqual([{ id: 1 }]);
    expect(find).toHaveBeenCalledWith({ order: { key: 'ASC' } });
  });

  it('creates and saves a new LawDocument when upsert does not find an existing key', async () => {
    const findOne = vi.fn().mockResolvedValue(null);
    const createdEntity = { id: 4, ...sampleInput };
    const create = vi.fn().mockReturnValue(createdEntity);
    const save = vi.fn().mockResolvedValue(createdEntity);
    const manager = { findOne, create, save } as unknown as EntityManager;
    const repo = new LawDocumentRepository({} as Repository<LawDocument>);

    const saved = await repo.upsert(manager, sampleInput);

    expect(findOne).toHaveBeenCalledWith(LawDocument, {
      where: { key: LawDocumentKey.CodFiscal },
    });
    expect(create).toHaveBeenCalledWith(LawDocument, sampleInput);
    expect(save).toHaveBeenCalledWith(LawDocument, createdEntity);
    expect(saved).toBe(createdEntity);
  });

  it('updates fields including provenance in place without calling create when upsert finds an existing key', async () => {
    const existing = {
      id: 4,
      key: LawDocumentKey.CodFiscal,
      title: 'Old Title',
      sourceUrl: 'https://old.example',
      sourceHash: 'hash-old',
      fetchedAt: new Date('2025-01-01T00:00:00.000Z'),
      lawEdition: null,
      normsEdition: null,
      asOfYear: null,
      chunkerVersion: 0,
      embeddingProvider: EmbeddingProviderName.Gemini,
      embeddingModel: 'gemini-embedding-001',
      embeddingDimensions: 3072,
      chunkCount: 10,
      ingestedAt: new Date('2025-01-01T00:00:00.000Z'),
    } as LawDocument;
    const findOne = vi.fn().mockResolvedValue(existing);
    const create = vi.fn();
    const save = vi.fn().mockImplementation((_entity, doc: LawDocument) => doc);
    const manager = { findOne, create, save } as unknown as EntityManager;
    const repo = new LawDocumentRepository({} as Repository<LawDocument>);

    const saved = await repo.upsert(manager, sampleInput);

    expect(create).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith(LawDocument, existing);
    expect(saved).toMatchObject({
      id: 4,
      key: LawDocumentKey.CodFiscal,
      title: 'Codul Fiscal 2026',
      sourceUrl: sampleInput.sourceUrl,
      sourceHash: 'hash-new',
      fetchedAt: sampleInput.fetchedAt,
      lawEdition: 'LEGEA nr. 204/2026',
      normsEdition: 'Hotărârea Guvernului nr. 602/2025',
      asOfYear: 2026,
      chunkerVersion: 2,
      embeddingProvider: EmbeddingProviderName.Gemini,
      embeddingModel: 'gemini-embedding-2',
      embeddingDimensions: 768,
      chunkCount: 1500,
      ingestedAt: sampleInput.ingestedAt,
    });
  });
});
