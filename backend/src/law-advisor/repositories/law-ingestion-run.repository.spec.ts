import type { EntityManager, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import {
  LawDocumentKey,
  LawIngestionOutcome,
} from '../dto/law-advisor.enums.js';
import type { CreateLawIngestionRunInput } from '../dto/law-advisor.types.js';
import { LawIngestionRun } from '../law-ingestion-run.entity.js';
import { LawIngestionRunRepository } from './law-ingestion-run.repository.js';

describe('LawIngestionRunRepository', () => {
  const sampleRun: CreateLawIngestionRunInput = {
    documentKey: LawDocumentKey.CodFiscal,
    sourceUrl:
      'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme_2023.htm',
    sourceHash: 'sha-256-hash',
    fetchedAt: new Date('2026-12-13T08:00:00.000Z'),
    lawEdition: 'LEGEA nr. 204/2026',
    normsEdition: 'Hotărârea Guvernului nr. 602/2025',
    asOfYear: 2026,
    chunkerVersion: 2,
    outcome: LawIngestionOutcome.Reindexed,
    totalChunks: 4124,
    embeddedChunks: 120,
    reusedChunks: 4004,
    droppedChunks: 109,
  };

  it('records a run directly through the repository when no transaction manager is passed', async () => {
    const created = { id: 1, ...sampleRun, errorMessage: null };
    const create = vi.fn().mockReturnValue(created);
    const save = vi.fn().mockResolvedValue(created);
    const repo = new LawIngestionRunRepository({
      create,
      save,
    } as unknown as Repository<LawIngestionRun>);

    const result = await repo.record(sampleRun);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        documentKey: LawDocumentKey.CodFiscal,
        outcome: LawIngestionOutcome.Reindexed,
        errorMessage: null,
      }),
    );
    expect(save).toHaveBeenCalledWith(created);
    expect(result).toBe(created);
  });

  it('records a run through the provided EntityManager inside a transaction', async () => {
    const created = { id: 2, ...sampleRun, errorMessage: null };
    const managerCreate = vi.fn().mockReturnValue(created);
    const managerSave = vi.fn().mockResolvedValue(created);
    const manager = {
      create: managerCreate,
      save: managerSave,
    } as unknown as EntityManager;
    const repo = new LawIngestionRunRepository(
      {} as Repository<LawIngestionRun>,
    );

    const result = await repo.record(sampleRun, manager);

    expect(managerCreate).toHaveBeenCalledWith(
      LawIngestionRun,
      expect.objectContaining({ outcome: LawIngestionOutcome.Reindexed }),
    );
    expect(managerSave).toHaveBeenCalledWith(LawIngestionRun, created);
    expect(result).toBe(created);
  });

  it('lists recent runs for a document key ordered newest first', async () => {
    const find = vi.fn().mockResolvedValue([{ id: 3 }]);
    const repo = new LawIngestionRunRepository({
      find,
    } as unknown as Repository<LawIngestionRun>);

    await expect(
      repo.listRecentByDocumentKey(LawDocumentKey.CodFiscal, 5),
    ).resolves.toEqual([{ id: 3 }]);
    expect(find).toHaveBeenCalledWith({
      where: { documentKey: LawDocumentKey.CodFiscal },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: 5,
    });
  });
});
