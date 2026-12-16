import { NotFoundException } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LAW_ADVISOR_DEFAULT_SESSION_TITLE,
  LAW_ADVISOR_DISCLAIMER,
  LAW_ADVISOR_SESSION_NOT_FOUND_MESSAGE,
  MAX_SESSION_HISTORY_MESSAGES,
} from '../dto/law-advisor.constants.js';
import { LawAdvisorMessageRole, LlmProvider } from '../dto/law-advisor.enums.js';
import type { LawAdvisorAnswer } from '../dto/law-advisor.types.js';
import type { LawAdvisorMessage } from '../law-advisor-message.entity.js';
import type { LawAdvisorSession } from '../law-advisor-session.entity.js';
import type { LawAdvisorMessageRepository } from '../repositories/law-advisor-message.repository.js';
import type { LawAdvisorSessionRepository } from '../repositories/law-advisor-session.repository.js';
import {
  buildSessionTitle,
  LawAdvisorSessionsService,
} from './law-advisor-sessions.service.js';

function makeSession(
  overrides: Partial<LawAdvisorSession> = {},
): LawAdvisorSession {
  return {
    id: 10,
    accountantId: 7,
    title: LAW_ADVISOR_DEFAULT_SESSION_TITLE,
    createdAt: new Date('2026-12-15T09:00:00.000Z'),
    updatedAt: new Date('2026-12-15T09:00:00.000Z'),
    ...overrides,
  };
}

function makeAnswer(): LawAdvisorAnswer {
  return {
    answer: 'Cota standard de TVA este 19%.',
    citations: [
      {
        article: 'Art. 291',
        paragraph: 'alin. (1)',
        heading: 'TITLUL VII',
        isMethodologicalNorm: false,
        isTransitional: false,
        excerpt: 'Cota standard este 19%.',
        sourceUrl: 'https://static.anaf.ro/cod.htm',
        documentTitle: 'Codul Fiscal',
      },
    ],
    webSources: [],
    warnings: [],
    corpus: {
      lawEdition: 'LEGEA nr. 204/2026',
      normsEdition: null,
      asOfYear: 2026,
      fetchedAt: '2026-12-11T10:00:00.000Z',
    },
    disclaimer: LAW_ADVISOR_DISCLAIMER,
    provider: LlmProvider.Gemini,
    model: 'gemini-3.8-flash',
    usage: { inputTokens: 600, outputTokens: 45 },
  };
}

describe('buildSessionTitle', () => {
  it('collapses whitespace and truncates long questions cleanly at word boundaries', () => {
    expect(buildSessionTitle('   ')).toBe(LAW_ADVISOR_DEFAULT_SESSION_TITLE);
    expect(buildSessionTitle('  Care   sunt cotele de TVA? ')).toBe(
      'Care sunt cotele de TVA?',
    );
    const longQuestion =
      'Care sunt toate condițiile cumulative și alternative pentru regimul microîntreprinderilor conform articolului 47 din Codul Fiscal?';
    const title = buildSessionTitle(longQuestion);
    expect(title).toBe(
      'Care sunt toate condițiile cumulative și alternative pentru regimul…',
    );
    expect(title.length).toBeLessThanOrEqual(73);
  });
});

describe('LawAdvisorSessionsService', () => {
  let listOfAccountant: ReturnType<typeof vi.fn>;
  let findOwned: ReturnType<typeof vi.fn>;
  let createSession: ReturnType<typeof vi.fn>;
  let updateTitle: ReturnType<typeof vi.fn>;
  let touchSession: ReturnType<typeof vi.fn>;
  let deleteOwned: ReturnType<typeof vi.fn>;
  let listForSession: ReturnType<typeof vi.fn>;
  let findRecentForSession: ReturnType<typeof vi.fn>;
  let countForSession: ReturnType<typeof vi.fn>;
  let insertMessage: ReturnType<typeof vi.fn>;
  let service: LawAdvisorSessionsService;

  beforeEach(() => {
    listOfAccountant = vi.fn().mockResolvedValue([
      makeSession({ title: 'Cote TVA art. 291' }),
    ]);
    findOwned = vi.fn().mockResolvedValue(makeSession());
    createSession = vi.fn(async (accountantId: number, title: string) =>
      makeSession({ id: 25, accountantId, title }),
    );
    updateTitle = vi.fn(async (_accountantId: number, id: number, title: string) =>
      makeSession({ id, title }),
    );
    touchSession = vi.fn().mockResolvedValue(undefined);
    deleteOwned = vi.fn().mockResolvedValue(true);

    listForSession = vi.fn().mockResolvedValue([
      {
        id: 1,
        sessionId: 10,
        role: LawAdvisorMessageRole.User,
        content: 'Care sunt cotele de TVA?',
        citations: [],
        webSources: [],
        warnings: [],
        tokenUsage: null,
        createdAt: new Date('2026-12-15T09:01:00.000Z'),
      } satisfies LawAdvisorMessage,
      {
        id: 2,
        sessionId: 10,
        role: LawAdvisorMessageRole.Advisor,
        content: 'Cota standard este 19%.',
        citations: makeAnswer().citations,
        webSources: [],
        warnings: [],
        tokenUsage: { inputTokens: 600, outputTokens: 45 },
        createdAt: new Date('2026-12-15T09:01:02.000Z'),
      } satisfies LawAdvisorMessage,
    ]);
    findRecentForSession = vi.fn().mockResolvedValue([
      {
        id: 1,
        sessionId: 10,
        role: LawAdvisorMessageRole.User,
        content: 'Care sunt cotele de TVA?',
      },
      {
        id: 2,
        sessionId: 10,
        role: LawAdvisorMessageRole.Advisor,
        content: 'Cota standard este 19%.',
      },
    ]);
    countForSession = vi.fn().mockResolvedValue(0);
    insertMessage = vi.fn().mockResolvedValue({ id: 99 });

    const dataSource = {
      transaction: vi.fn((cb: (m: EntityManager) => Promise<unknown>) =>
        cb({} as EntityManager),
      ),
    } as unknown as DataSource;

    service = new LawAdvisorSessionsService(
      dataSource,
      {
        listOfAccountant,
        findOwned,
        createSession,
        updateTitle,
        touchSession,
        deleteOwned,
      } as unknown as LawAdvisorSessionRepository,
      {
        listForSession,
        findRecentForSession,
        countForSession,
        insertMessage,
      } as unknown as LawAdvisorMessageRepository,
    );
  });

  it('lists, creates, renames, and deletes sessions scoped to the accountant', async () => {
    const listed = await service.listSessions(7);
    expect(listed).toEqual([
      {
        id: 10,
        title: 'Cote TVA art. 291',
        createdAt: '2026-12-15T09:00:00.000Z',
        updatedAt: '2026-12-15T09:00:00.000Z',
      },
    ]);

    const createdDefault = await service.createSession(7, {});
    expect(createSession).toHaveBeenCalledWith(
      7,
      LAW_ADVISOR_DEFAULT_SESSION_TITLE,
    );
    expect(createdDefault.id).toBe(25);

    const renamed = await service.renameSession(7, 10, {
      title: 'Regim TVA 2026',
    });
    expect(renamed.title).toBe('Regim TVA 2026');

    await service.deleteSession(7, 10);
    expect(deleteOwned).toHaveBeenCalledWith(7, 10);
  });

  it('throws 404 NotFoundException when session is missing or belongs to another accountant', async () => {
    findOwned.mockResolvedValueOnce(null);
    await expect(service.listMessages(99, 10)).rejects.toThrow(
      new NotFoundException(LAW_ADVISOR_SESSION_NOT_FOUND_MESSAGE),
    );

    findOwned.mockResolvedValueOnce(null);
    await expect(service.loadHistoryForSession(99, 10)).rejects.toThrow(
      new NotFoundException(LAW_ADVISOR_SESSION_NOT_FOUND_MESSAGE),
    );

    updateTitle.mockResolvedValueOnce(null);
    await expect(
      service.renameSession(99, 10, { title: 'Alt titlu' }),
    ).rejects.toThrow(
      new NotFoundException(LAW_ADVISOR_SESSION_NOT_FOUND_MESSAGE),
    );

    deleteOwned.mockResolvedValueOnce(false);
    await expect(service.deleteSession(99, 10)).rejects.toThrow(
      new NotFoundException(LAW_ADVISOR_SESSION_NOT_FOUND_MESSAGE),
    );
  });

  it('loads ordered messages and recent LLM conversation history for an owned session', async () => {
    const messages = await service.listMessages(7, 10);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({
      role: LawAdvisorMessageRole.Advisor,
      usage: { inputTokens: 600, outputTokens: 45 },
      citations: [expect.objectContaining({ article: 'Art. 291' })],
    });

    const history = await service.loadHistoryForSession(7, 10);
    expect(findRecentForSession).toHaveBeenCalledWith(
      10,
      MAX_SESSION_HISTORY_MESSAGES,
    );
    expect(history).toEqual([
      {
        role: LawAdvisorMessageRole.User,
        content: 'Care sunt cotele de TVA?',
      },
      {
        role: LawAdvisorMessageRole.Advisor,
        content: 'Cota standard este 19%.',
      },
    ]);
  });

  it('auto-creates a session when sessionId is null, or auto-titles an empty default session, and persists user + advisor messages', async () => {
    const askedAt = new Date('2026-12-15T09:10:00.000Z');
    const answer = makeAnswer();

    const createdId = await service.recordExchange({
      accountantId: 7,
      sessionId: null,
      question: 'Care sunt cotele de TVA conform art. 291?',
      askedAt,
      answer,
    });
    expect(createdId).toBe(25);
    expect(createSession).toHaveBeenCalledWith(
      7,
      'Care sunt cotele de TVA conform art. 291?',
      expect.anything(),
    );
    expect(insertMessage).toHaveBeenCalledTimes(2);
    expect(insertMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        sessionId: 25,
        role: LawAdvisorMessageRole.User,
        content: 'Care sunt cotele de TVA conform art. 291?',
        createdAt: askedAt,
      }),
      expect.anything(),
    );
    expect(insertMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        sessionId: 25,
        role: LawAdvisorMessageRole.Advisor,
        content: answer.answer,
        citations: answer.citations,
        tokenUsage: answer.usage,
      }),
      expect.anything(),
    );

    // Existing empty session with default title gets auto-titled on first exchange
    insertMessage.mockClear();
    const existingId = await service.recordExchange({
      accountantId: 7,
      sessionId: 10,
      question: 'Care este plafonul micro în 2026?',
      askedAt,
      answer,
    });
    expect(existingId).toBe(10);
    expect(touchSession).toHaveBeenCalledWith(
      10,
      expect.any(Date),
      'Care este plafonul micro în 2026?',
      expect.anything(),
    );

    // Existing session with prior messages preserves its title
    touchSession.mockClear();
    countForSession.mockResolvedValueOnce(2);
    await service.recordExchange({
      accountantId: 7,
      sessionId: 10,
      question: 'Dar pentru consultanță?',
      askedAt,
      answer,
    });
    expect(touchSession).toHaveBeenCalledWith(
      10,
      expect.any(Date),
      undefined,
      expect.anything(),
    );
  });
});
