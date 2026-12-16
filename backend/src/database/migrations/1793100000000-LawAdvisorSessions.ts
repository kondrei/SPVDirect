import type { MigrationInterface, QueryRunner } from 'typeorm';

export class LawAdvisorSessions1793100000000 implements MigrationInterface {
  name = 'LawAdvisorSessions1793100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "law_advisor_sessions" (
        "id" integer GENERATED ALWAYS AS IDENTITY NOT NULL,
        "accountant_id" integer NOT NULL,
        "title" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "law_advisor_sessions_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "fk_law_advisor_sessions_accountant" FOREIGN KEY ("accountant_id") REFERENCES "accountants" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_law_advisor_sessions_title_length" CHECK (char_length("title") BETWEEN 1 AND 100)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_law_advisor_sessions_accountant_updated"
      ON "law_advisor_sessions" ("accountant_id", "updated_at" DESC, "id" DESC)
    `);

    await queryRunner.query(`
      CREATE TABLE "law_advisor_messages" (
        "id" integer GENERATED ALWAYS AS IDENTITY NOT NULL,
        "session_id" integer NOT NULL,
        "role" text NOT NULL,
        "content" text NOT NULL,
        "citations" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "web_sources" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "warnings" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "token_usage" jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "law_advisor_messages_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "fk_law_advisor_messages_session" FOREIGN KEY ("session_id") REFERENCES "law_advisor_sessions" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_law_advisor_messages_role" CHECK ("role" IN ('user', 'advisor'))
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_law_advisor_messages_session_order"
      ON "law_advisor_messages" ("session_id", "created_at" ASC, "id" ASC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "law_advisor_messages"`);
    await queryRunner.query(`DROP TABLE "law_advisor_sessions"`);
  }
}
