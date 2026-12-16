import { describe, expect, it, vi } from 'vitest';
import type { QueryRunner } from 'typeorm';
import { LawAdvisorSessions1793100000000 } from './1793100000000-LawAdvisorSessions.js';

function run(direction: 'up' | 'down') {
  const query = vi.fn();
  return new LawAdvisorSessions1793100000000()
    [direction]({ query } as unknown as QueryRunner)
    .then(() =>
      query.mock.calls.map((c) => String(c[0]).replaceAll(/\s+/g, ' ').trim()),
    );
}

describe('LawAdvisorSessions1793100000000', () => {
  it('creates law_advisor_sessions and law_advisor_messages tables with cascade FKs, checks, and ordering indexes', async () => {
    const queries = await run('up');
    const joined = queries.join('\n');

    expect(joined).toContain('CREATE TABLE "law_advisor_sessions"');
    expect(joined).toContain(
      '"id" integer GENERATED ALWAYS AS IDENTITY NOT NULL',
    );
    expect(joined).toContain(
      'CONSTRAINT "law_advisor_sessions_pkey" PRIMARY KEY ("id")',
    );
    expect(joined).toContain(
      'CONSTRAINT "fk_law_advisor_sessions_accountant" FOREIGN KEY ("accountant_id") REFERENCES "accountants" ("id") ON DELETE CASCADE',
    );
    expect(joined).toContain(
      'CONSTRAINT "chk_law_advisor_sessions_title_length" CHECK (char_length("title") BETWEEN 1 AND 100)',
    );
    expect(joined).toContain(
      'CREATE INDEX "idx_law_advisor_sessions_accountant_updated" ON "law_advisor_sessions" ("accountant_id", "updated_at" DESC, "id" DESC)',
    );

    expect(joined).toContain('CREATE TABLE "law_advisor_messages"');
    expect(joined).toContain(
      'CONSTRAINT "law_advisor_messages_pkey" PRIMARY KEY ("id")',
    );
    expect(joined).toContain(
      'CONSTRAINT "fk_law_advisor_messages_session" FOREIGN KEY ("session_id") REFERENCES "law_advisor_sessions" ("id") ON DELETE CASCADE',
    );
    expect(joined).toContain(
      'CONSTRAINT "chk_law_advisor_messages_role" CHECK ("role" IN (\'user\', \'advisor\'))',
    );
    expect(joined).toContain(
      '"citations" jsonb NOT NULL DEFAULT \'[]\'::jsonb',
    );
    expect(joined).toContain(
      '"web_sources" jsonb NOT NULL DEFAULT \'[]\'::jsonb',
    );
    expect(joined).toContain(
      '"warnings" jsonb NOT NULL DEFAULT \'[]\'::jsonb',
    );
    expect(joined).toContain('"token_usage" jsonb');
    expect(joined).toContain(
      'CREATE INDEX "idx_law_advisor_messages_session_order" ON "law_advisor_messages" ("session_id", "created_at" ASC, "id" ASC)',
    );
  });

  it('drops law_advisor_messages before law_advisor_sessions on down', async () => {
    const queries = await run('down');
    expect(queries).toEqual([
      'DROP TABLE "law_advisor_messages"',
      'DROP TABLE "law_advisor_sessions"',
    ]);
  });
});
