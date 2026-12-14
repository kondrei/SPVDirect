---
name: review-and-test
description: Finish step for any code change in SPVDirect. Self-review the diff, write/update unit tests, run verify-changes and build, and prompt a reminder to run hooks and applicable .claude/agents/ reviewers on demand (without auto-dispatching subagents).
---

# Self-review, test, and remind

Run this after **every** code change in this repo, before saying the work is done or committing. Do **not** dispatch `.claude/agents/` reviewer subagents automatically after code changes — only run them when the user explicitly asks.

## 1. Self-review
1. Look at the full diff: `git status --short` and `git diff` (plus `git diff --cached` if files are staged). Include new untracked files.
2. Review each changed file for:
   - **Correctness:** logic errors, edge cases, null/undefined, async mistakes (missing `await`, unhandled promises), race conditions.
   - **Security:** secrets or ANAF tokens in logs or responses; ownership checks (`accountantId`) on every query; input validation with DTOs and class-validator; no injected HTML without `escapeHtml`.
   - **ANAF rules from AGENTS.md:** Basic auth, `token_content_type=jwt`, save both tokens on refresh, 60 s cooldown, all api.anaf.ro calls go through `AnafApiService.request()`.
   - **Project conventions:** `.js` import suffixes, migrations for schema changes (registered in `migrations/index.ts`), env vars added to Joi + `Env` + `.env.example`, value sets as enums with no raw literals (`value-sets` skill), declarations in `dto/` (`module-dto` skill).
   - **Simplicity:** dead code, duplication, anything that doesn't match the surrounding style.
3. Fix every real finding.

## 2. Unit tests & checks
1. Every new or changed behaviour needs a unit test in a `*.spec.ts` file next to the source. Put shared fixtures in `src/testing/`.
   - Test the behaviour and edge cases found in self-review.
   - Mock HTTP (`HttpService.axiosRef`) and repositories. Unit tests never touch ANAF or the database.
2. While iterating, run only the affected specs (`npx vitest run <spec path>`). For the final check, run `node scripts/verify-changes.mjs` from the repo root (it runs `vitest related` on normal `src/` edits — or the full suite when config/setup/renamed/deleted files changed — plus typecheck, oxlint, and SonarJS on changed files, and caches the passing tree hash so the Stop hook does not re-run it on an unchanged tree), then run `npm run build` in each changed package (and `npm run test:e2e` in `backend/` when HTTP setup/routes changed).
   - If you run `npm run lint:sonar` directly, fix the code rather than disabling the rule. When a finding is wrong for this code (for example a TypeORM `find(Entity, …)` read as `Array#find`), say why in the report instead of rewriting working code. When you wrap a callback to satisfy a rule, keep every argument it used: `.map(fn)` passes the index too.
3. If something fails, fix it and rerun until everything passes. Don't weaken or delete a test to make it pass unless the test itself is wrong, and say so if it is.

## 3. On-demand reviewer reminder (do NOT auto-dispatch)
Determine which reviewers in `.claude/agents/` match the diff so you can list them in the final reminder:

| Reviewer | Matches when the diff |
|---|---|
| `spv-reviewer` | any code change |
| `data-lifecycle-auditor` | adds or changes an entity, a column, a jsonb field, a Storage path, an activity `details` key or a log field; registers an entity in `typeorm.config.ts`; touches `companies/deletion/`, `accountants/deletion/`, `common/logging/redact.ts` or `REDACTED_LOG_KEYS`; or adds raw SQL on a table with `deleted_at` |
| `migration-auditor` | touches `backend/src/database/migrations/`, an entity's columns or indexes, or the entity list in `typeorm.config.ts` |
| `route-auditor` | adds or changes a controller, a route, a route's DTO, a guard, a `Parse*Pipe`, a throttle constant in `common/constants.ts`, `app.setup.ts` or `SessionCookieService` |
| `anaf-integration-reviewer` | touches `backend/src/anaf/`, `backend/src/efactura/`, e-Transport, or code that calls an ANAF endpoint |
| `ui-reviewer` | touches a `.tsx` or `.css` file under `frontend/src` (other than `*.test.tsx`), `frontend/src/api/hooks/` or `frontend/src/api/enums.ts` |
| `test-gap-hunter` | changes high-risk backend logic — auth, guards, ownership checks, money/VAT/storno math, ANAF/e-Factura protocol or limits, soft-delete/purge, migrations, or advisory/row locks |

Only dispatch these subagents (on `Model: 'flash'` in Antigravity, or the harness's fast model; `test-gap-hunter` alone with `EnableWriteTools: true`) if the user explicitly asks to run them.

## 4. Report
End with a short summary:
- self-review findings and what was fixed
- the tests added or changed
- the exact results of test, lint, `verify-changes`, and build
- a **Reminder** section listing:
  - the verification hook command (`node scripts/verify-changes.mjs`, also wired as Stop hook in `.agents/hooks.json` and `.claude/settings.json`)
  - the applicable `.claude/agents/` reviewers for the diff (so the user can ask to run them if desired)

A Stop hook (`scripts/verify-changes.mjs`, wired via `.agents/hooks.json` and `.claude/settings.json`) also runs the same verification on uncommitted changes (using the cached passing fingerprint to exit immediately when already verified). CI (`.github/workflows/ci.yml`) runs every check, including the full test suites and migrations on an empty Postgres, on each push and pull request.
