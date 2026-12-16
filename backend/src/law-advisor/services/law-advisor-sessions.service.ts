import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type {
  CreateLawAdvisorSessionDto,
  RenameLawAdvisorSessionDto,
} from '../dto/law-advisor-session.dto.js';
import {
  LAW_ADVISOR_AUTO_TITLE_MAX_LENGTH,
  LAW_ADVISOR_DEFAULT_SESSION_TITLE,
  LAW_ADVISOR_SESSION_NOT_FOUND_MESSAGE,
  MAX_SESSION_HISTORY_MESSAGES,
} from '../dto/law-advisor.constants.js';
import { LawAdvisorMessageRole } from '../dto/law-advisor.enums.js';
import type {
  LawAdvisorAnswer,
  LawAdvisorMessageView,
  LawAdvisorSessionSummary,
  LlmConversationTurn,
} from '../dto/law-advisor.types.js';
import type { LawAdvisorMessage } from '../law-advisor-message.entity.js';
import type { LawAdvisorSession } from '../law-advisor-session.entity.js';
import { LawAdvisorMessageRepository } from '../repositories/law-advisor-message.repository.js';
import { LawAdvisorSessionRepository } from '../repositories/law-advisor-session.repository.js';

export function buildSessionTitle(question: string): string {
  const clean = question.replaceAll(/\s+/g, ' ').trim();
  if (!clean) return LAW_ADVISOR_DEFAULT_SESSION_TITLE;
  if (clean.length <= LAW_ADVISOR_AUTO_TITLE_MAX_LENGTH) return clean;
  const slice = clean.slice(0, LAW_ADVISOR_AUTO_TITLE_MAX_LENGTH).trimEnd();
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= 40 ? slice.slice(0, lastSpace).trimEnd() : slice;
  return `${cut}…`;
}

export function toSessionSummary(
  session: LawAdvisorSession,
): LawAdvisorSessionSummary {
  return {
    id: session.id,
    title: session.title,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };
}

export function toMessageView(
  message: LawAdvisorMessage,
): LawAdvisorMessageView {
  return {
    id: message.id,
    sessionId: message.sessionId,
    role: message.role,
    content: message.content,
    citations: message.citations ?? [],
    webSources: message.webSources ?? [],
    warnings: message.warnings ?? [],
    usage: message.tokenUsage ?? null,
    createdAt: message.createdAt.toISOString(),
  };
}

@Injectable()
export class LawAdvisorSessionsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly lawAdvisorSessionRepository: LawAdvisorSessionRepository,
    private readonly lawAdvisorMessageRepository: LawAdvisorMessageRepository,
  ) {}

  async listSessions(
    accountantId: number,
  ): Promise<LawAdvisorSessionSummary[]> {
    const sessions =
      await this.lawAdvisorSessionRepository.listOfAccountant(accountantId);
    return sessions.map((session) => toSessionSummary(session));
  }

  async createSession(
    accountantId: number,
    dto: CreateLawAdvisorSessionDto,
  ): Promise<LawAdvisorSessionSummary> {
    const title = dto.title || LAW_ADVISOR_DEFAULT_SESSION_TITLE;
    const created = await this.lawAdvisorSessionRepository.createSession(
      accountantId,
      title,
    );
    return toSessionSummary(created);
  }

  async listMessages(
    accountantId: number,
    sessionId: number,
  ): Promise<LawAdvisorMessageView[]> {
    const session = await this.lawAdvisorSessionRepository.findOwned(
      accountantId,
      sessionId,
    );
    if (!session) {
      throw new NotFoundException(LAW_ADVISOR_SESSION_NOT_FOUND_MESSAGE);
    }
    const messages =
      await this.lawAdvisorMessageRepository.listForSession(sessionId);
    return messages.map((message) => toMessageView(message));
  }

  async renameSession(
    accountantId: number,
    sessionId: number,
    dto: RenameLawAdvisorSessionDto,
  ): Promise<LawAdvisorSessionSummary> {
    const updated = await this.lawAdvisorSessionRepository.updateTitle(
      accountantId,
      sessionId,
      dto.title,
    );
    if (!updated) {
      throw new NotFoundException(LAW_ADVISOR_SESSION_NOT_FOUND_MESSAGE);
    }
    return toSessionSummary(updated);
  }

  async deleteSession(accountantId: number, sessionId: number): Promise<void> {
    const deleted = await this.lawAdvisorSessionRepository.deleteOwned(
      accountantId,
      sessionId,
    );
    if (!deleted) {
      throw new NotFoundException(LAW_ADVISOR_SESSION_NOT_FOUND_MESSAGE);
    }
  }

  async loadHistoryForSession(
    accountantId: number,
    sessionId: number,
  ): Promise<LlmConversationTurn[]> {
    const session = await this.lawAdvisorSessionRepository.findOwned(
      accountantId,
      sessionId,
    );
    if (!session) {
      throw new NotFoundException(LAW_ADVISOR_SESSION_NOT_FOUND_MESSAGE);
    }
    const recent =
      await this.lawAdvisorMessageRepository.findRecentForSession(
        sessionId,
        MAX_SESSION_HISTORY_MESSAGES,
      );
    return recent.map((message) => ({
      role: message.role,
      content: message.content,
    }));
  }

  async recordExchange(params: {
    accountantId: number;
    sessionId: number | null;
    question: string;
    askedAt: Date;
    answer: LawAdvisorAnswer;
  }): Promise<number> {
    const { accountantId, sessionId, question, askedAt, answer } = params;
    const answeredAt = new Date(Math.max(Date.now(), askedAt.getTime() + 1));

    return this.dataSource.transaction(async (manager) => {
      let targetSessionId: number;

      if (sessionId === null) {
        const created = await this.lawAdvisorSessionRepository.createSession(
          accountantId,
          buildSessionTitle(question),
          manager,
        );
        targetSessionId = created.id;
      } else {
        const existing = await this.lawAdvisorSessionRepository.findOwned(
          accountantId,
          sessionId,
          manager,
        );
        if (!existing) {
          throw new NotFoundException(LAW_ADVISOR_SESSION_NOT_FOUND_MESSAGE);
        }
        const priorCount =
          await this.lawAdvisorMessageRepository.countForSession(
            existing.id,
            manager,
          );
        const autoTitle =
          priorCount === 0 &&
          existing.title === LAW_ADVISOR_DEFAULT_SESSION_TITLE
            ? buildSessionTitle(question)
            : undefined;
        await this.lawAdvisorSessionRepository.touchSession(
          existing.id,
          answeredAt,
          autoTitle,
          manager,
        );
        targetSessionId = existing.id;
      }

      await this.lawAdvisorMessageRepository.insertMessage(
        {
          sessionId: targetSessionId,
          role: LawAdvisorMessageRole.User,
          content: question,
          createdAt: askedAt,
        },
        manager,
      );
      await this.lawAdvisorMessageRepository.insertMessage(
        {
          sessionId: targetSessionId,
          role: LawAdvisorMessageRole.Advisor,
          content: answer.answer,
          citations: answer.citations,
          webSources: answer.webSources,
          warnings: answer.warnings,
          tokenUsage: answer.usage,
          createdAt: answeredAt,
        },
        manager,
      );

      return targetSessionId;
    });
  }
}
