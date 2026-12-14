# Law Advisor Corpus Provenance, Structure-Aware Chunking, and Non-Blocking Staleness Warnings

SPVDirect's Law Advisor answers Romanian fiscal and accounting questions from ANAF's consolidated HTML compilation of *Legea nr. 227/2015 privind Codul fiscal* and *Normele metodologice aprobate prin H.G. nr. 1/2016*. Early indexing revealed three practical failure modes:
1. ANAF keeps two static files side by side: `Cod_fiscal_norme.htm` (frozen at OUG 32/2016) and `Cod_fiscal_norme_2023.htm` (updated in place under the same URL, through *Legea nr. 204/2026* and *H.G. nr. 602/2025*). Even inside the current file, repealed headings, collapsible `ACTE NORMATIVE` link lists, and historical/transitional clauses (`anul 2016`, `31 decembrie 2015`, `Art. 54^1 - Reguli tranzitorii`) coexist with active rules.
2. Blind character slicing emitted standalone Table-of-Contents / bare headings (`ART. 47`, `ART. 48`), flattened HTML superscripts (`54<sup>1</sup>` → `541`), and could cut multi-condition alineate in half.
3. Because ANAF mutates `Cod_fiscal_norme_2023.htm` in place without versioned URLs or per-article effective-date markup, stale snapshots or unconfirmed target years must be surfaced transparently without preventing accountants from reading what is currently indexed.

## Decision

1. **Switch default source to `Cod_fiscal_norme_2023.htm` and record provenance on every ingestion run.**
   - `law_documents` stores `fetched_at`, `source_hash` (`SHA-256`), parsed `law_edition`, `norms_edition`, `as_of_year`, and `chunker_version`.
   - `law_ingestion_runs` records an append-only audit row (`unchanged`, `reindexed`, `dry_run`, `failed`) on every `npm run law:ingest` run. When `source_hash`, `chunker_version`, and embedding space match, ingestion updates `fetched_at`, writes an `unchanged` run row, and performs zero embedding calls. Changed runs reuse existing vectors by `content_hash` and batch new chunks via `EmbeddingProvider.embedTexts()` (Gemini `batchEmbedContents`).

2. **Structure-aware, alineat-preserving chunking with historical/transitional tagging.**
   - `LawChunkerService` strips collapsible `.accordion` / `.panel` chrome and internal `"Norme metodologice"` jump links, converts `<sup>` markers to `^n` (`Art. 54^1`, `alin. (5^1)`), drops TOC and repealed header-only entries, separates *Codul fiscal* articles from *Norme metodologice* (`H.G. nr. 1/2016`) chunks, and packs whole alineate `(n)` so multi-condition paragraphs (such as `Art. 52 alin. (1)`) stay intact.
   - Heuristic temporal metadata (`referenced_years` excluding act numbers and Monitorul Oficial publication dates, plus `is_transitional`) is stored on `law_chunks`. Hybrid RRF search applies a modest penalty (`TRANSITIONAL_SCORE_PENALTY`) to transitional chunks unless the user's question asks about one of their `referenced_years`, keeping transitional rules retrievable when asked directly while preferring active provisions by default.

3. **Non-blocking staleness and year-coverage warnings.**
   - `LawAdvisorService.ask()` never blocks answers with 503 when `chunker_version` is behind, `fetched_at` exceeds `LAW_CORPUS_MAX_AGE_DAYS` (30 days), or a requested year exceeds `as_of_year`. Instead, it returns the best available answer together with structured `warnings[]` and `corpus` metadata, and prepends deterministic `EDIȚIE CORPUS` and `ACOPERIRE AN <Y>: confirmată | neconfirmată` lines to `CONTEXT LEGISLATIV` so the model distinguishes retrieved provisions from unconfirmed year updates without guessing.

## Considered Options

- **Hard-blocking `/law-advisor/ask` with HTTP 503 whenever `chunker_version` or corpus age is stale:** rejected. Blocking denies accountants access to existing indexed articles during maintenance windows or before a re-index runs; returning explicit `warnings[]` and prompt coverage headers informs the user while still serving available citations.
- **Excluding all transitional or past-year chunks from retrieval:** rejected. Transitional articles (such as `Art. 54^1`) and past-year rules remain legally relevant for prior-period audits and transitional fiscal calculations; down-ranking and labeling them `[TRANZITORIU / ISTORIC]` avoids silent confusion with active rules without hiding valid law.
- **Scraping `legislatie.just.ro` at runtime:** rejected for the default pipeline; ANAF's consolidated single-file HTML pairs the Fiscal Code with H.G. 1/2016 Methodological Norms and remains overridable via `--url` or `--file`.

## Consequences

- After deploying migration `LawAdvisorProvenance1793000000000`, existing pre-migration rows carry `chunker_version = 0` and automatically include an outdated-parser warning until `npm run law:ingest` refreshes the corpus from `Cod_fiscal_norme_2023.htm`.
- `law_documents`, `law_chunks`, and `law_ingestion_runs` contain exclusively public statutory reference data and operational counts (no accountant or company PII), so account/company soft-delete, purge, and GDPR export paths remain unaffected.
