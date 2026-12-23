---
name: mzm-12-diagnosis-offer-scoring
description: "Synthesizes all MZM Phase 1–3 audit outputs (01–11) to score business opportunity vs. buying signals, identify each business's #1 bottleneck, recommend the highest-priority practical digital service, and produce final Spanish deliverables (opportunities.json, mzm_report_es.md, and prospects.csv). Trigger during MZM Phase 4 or whenever the user wants audited businesses ranked and converted into concrete digital-service offers and outreach angles, even without naming MZM."
compatibility: "Tool-agnostic (consumes local run JSON artifacts plus ../mzm-orchestrator/references/service-catalog.md and ../mzm-orchestrator/assets/report-template.md when installed together; uses Python 3 skills/mzm-orchestrator/scripts/export_csv.py or MCP tool mzm_score_and_export)."
---

# MZM 12 — Diagnosis, Prioritization & Digital Offer Design

Convert raw audit facts (`01–11`) into commercially sharp, honest prospect prioritization. **Deliver every final report, bottleneck label, quick win, and outreach angle in clear Spanish.**

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` and `../mzm-orchestrator/references/service-catalog.md` before delegating.

- **Coordinator subagent:** `diagnosis-offer-coordinator`
  - **Input:** `runs/<zone_id>/<date>/businesses_base.json` + all available audit JSONs (`02–11`) + `../mzm-orchestrator/references/service-catalog.md` + `../mzm-orchestrator/assets/report-template.md`.
  - **Output:** `opportunities.json` (`module_id: "mzm-12-diagnosis-offer-scoring"`, `schema_version: "1.0"`, `report_language: "es"` validated against `references/output-schema.json`), `mzm_report_es.md` (following `../mzm-orchestrator/assets/report-template.md`), and `prospects.csv` (matching `export_csv.py` `CSV_COLUMNS`).

### Sub-subagent units

1. **`opportunity-solvency-scorer` (12.1)** — Crosses digital maturity deficit against real buying/operational signals (review volume showing customer flow, active ads/pixels, owned domain, multi-service scope) to produce `opportunity_score` (0–100) and `priority_tier` (`A`, `B`, `C`, or `unscorable`).
2. **`bottleneck-offer-packager` (12.2)** — Applies the bottleneck hierarchy in `../mzm-orchestrator/references/service-catalog.md` to pick **1 primary service** (solving the biggest bottleneck), up to **2 secondary services**, and **1 <7-day quick win** grounded in cited evidence.
3. **`spanish-executive-writer` (12.3)** — Writes crisp Spanish outreach angles per business, populates `mzm_report_es.md` using `../mzm-orchestrator/assets/report-template.md` (including a **Mejores oportunidades Tier B** preview table when `tier_a == 0`), transparently documents blocked/fallback limitations, and triggers CSV export.

## Workflow

1. Read `businesses_base.json` and all available JSON artifacts `02–11`. Exclude `blocked`, `unavailable`, and `error` records from scoring penalties; if fewer than 3 primary modules (`02–08`) produced usable scores, classify as `priority_tier: "unscorable"` with `opportunity_score: null` and explicit `limitations[]`.
2. Execute 12.1 → 12.2 → 12.3 sequentially (or invoke MCP tool `mzm_score_and_export` for deterministic execution).
3. Export the filterable spreadsheet (from repo root, passing `--web-audit` to include website-detected emails, WhatsApp, and social links):
   ```bash
   python3 skills/mzm-orchestrator/scripts/export_csv.py \
     --opportunities <run_dir>/opportunities.json \
     --businesses <run_dir>/businesses_base.json \
     --web-audit <run_dir>/web_audit.json \
     --output <run_dir>/prospects.csv
   ```
4. Validate with `python3 skills/mzm-orchestrator/scripts/validate_run.py --run-dir <run_dir>` before completing.

## Output contract

Emit `opportunities.json` (`module_id: "mzm-12-diagnosis-offer-scoring"`, `schema_version: "1.0"`, `report_language: "es"`) validated against `references/output-schema.json`, plus `mzm_report_es.md` (Spanish report following `../mzm-orchestrator/assets/report-template.md`) and `prospects.csv`.

## Evaluation

Use `evals/evals.json` to test bottleneck ordering (never pitching `paid_ads` #1 without a verified working website), Spanish deliverables, and `unscorable` handling.
