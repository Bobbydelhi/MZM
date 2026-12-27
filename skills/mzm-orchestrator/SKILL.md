---
name: mzm-orchestrator
description: "Orchestrate MZM (Money Zone Maker): multi-niche local-business discovery, 10-domain digital audits, competitive benchmarking, Mermaid attack playbooks, and self-contained HTML/Markdown/CSV exports for any geographic zone. Supports quoted niche invocation (mzm niche zone or /mzm niche), deep mode by default (/quick for sampling), and English-first output with Spanish prompt override."
compatibility: Node.js 20.18.1+ (MCP server/CLI), Python 3.10+ stdlib; tool-agnostic Tier 1/2/3 connectors.
---

# MZM Orchestrator

Coordinates 12 specialized sub-skills (`mzm-01`..`mzm-12`; 12 coordinators + 36 sub-subagents = 48 roles).

## Invocation & Niche Selector
- **CLI:** `mzm "<niche>" <zone> [--quick] [--country CC] [--lang en|es] [--categories a,b]`
- **Agent / Slash:** `/mzm "<niche>" <zone>` (or `/mzm "<niche>"` if zone already specified)
- **MCP:** `mzm_run_pipeline` with `{ zone_query, niche?, categories?, run_mode?, report_language? }`
- **Default mode:** `deep` (exhaustive grid coverage). Use `quick` only on explicit `/quick` or `run_mode="quick"`.

### Niche Pipeline Rules
1. **Classify `<niche>`:** `tech` (websites, apps, SaaS, AI/agents, automation, CRM, chatbots) vs `non_tech` (NFC review cards, local marketing, ads, photo/video, print/signage, consulting, in-person services). Omit `<niche>` → `general`.
2. **Inject into `mzm-01`:** expand local synonyms and pick niche-matched default categories (`suggested_categories_*`) when `categories` is omitted.
3. **Propagate to `mzm-09`..`mzm-12`:** adjust `buying_signal_score`, `opportunity_score`, Tiers A/B/C, `quick_win`, outreach angle, and Mermaid attack playbooks to match `<niche>`.

## Language Rule (Global)
- **Internal specs, `SKILL.md`, schemas, prompts, file names, and JSON keys:** 100% technical English.
- **Default outputs** (`mzm_report.md`, `report.html`, `opportunities.json`, summaries, outreach, Mermaid): **English**.
- **Single exception (runtime override):** only if the user explicitly writes their prompt in **Spanish** (or passes `report_language="es"` / `--lang es`), generate the final user-facing output in **Spanish** (still writing into `mzm_report.md` and `outreach_angle`). City names alone (e.g. `Madrid`, `Pamplona`) do NOT trigger Spanish.

## 4-Phase Workflow
1. **Phase 1 — Discovery (`mzm-01`):** `mzm_init_run` → `mzm_plan_zone_grid` → `mzm_discover_businesses` (Tier 1 Google Places → Tier 2 SerpAPI → Tier 3 OSM multi-mirror Overpass + Nominatim POI fallback) → `mzm_dedupe_businesses` (`dedupe_businesses.py`).
2. **Phase 2 — Parallel Audits (`mzm-02`..`mzm-08`):** run `mzm-02` (GBP), `mzm-03` (web/PageSpeed), `mzm-05` (reviews) → `mzm-08` (paid signals using `mzm-03` tags). Enrich `mzm-04` (local SEO/NAP), `mzm-06` (social), `mzm-07` (visual) via web/browser tools and persist with `mzm_save_module_audit`.
3. **Phase 3 — Cross-Signal (`mzm-09`..`mzm-11`):** `mzm_analyze_funnel_and_automation` (`mzm-09`, `mzm-10`) + `mzm_benchmark_zone` (`mzm-11`), passing `<niche>`.
4. **Phase 4 — Scoring & Delivery (`mzm-12`):** `mzm_score_and_export` → `opportunities.json`, `mzm_report.md`, self-contained `report.html`, `prospects.csv` (`export_csv.py`), and `validate_run.py`.

## Report Delivery (`report.html` + Mermaid)
- **Claude (Desktop/Code/Web):** emit `report.html` immediately as an interactive **Artifact** upon completion.
- **Antigravity / other hosts:** write `report.html` inside `MZM_OUTPUT_DIR/<zone_id>/<YYYY-MM-DD>/report.html` and return the path.
- **Mermaid attack diagrams:** include valid `flowchart LR` blocks per top Tier A prospect (Tier B fallback if Tier A = 0): Diagnosis → Attack Sequence → Contact Window. Label contact windows **Heuristic (unverified)** whenever `mzm-02` is `partial`/`unavailable`/`error` or lacks opening hours.

## Non-Negotiable Integrity & Security Rules
- Missing/blocked/unavailable/error records → `score: null`; NEVER fabricate metrics or penalize unscorable businesses (`<3` usable primary modules `02`–`08` → `priority_tier: "unscorable"`).
- **Anti-`paid_ads` #1 rule:** never assign `paid_ads` as `#1` without verified healthy website (`web >= 55`) and non-critical reputation (`rep >= 45` or unverified).
- **Security:** SSRF-safe crawling (`assertSafePublicUrl`, manual redirects, 2 MB cap), path-traversal/symlink guards (`assertInsideOutputDirReal`), HTML escaping + URL scheme allowlist (`http:`, `https:`, `tel:`, `mailto:`) in `report.html`, CWE-1236 formula neutralization in `export_csv.py`.

## References & Scripts
- Refs: `references/architecture.md`, `references/data-contracts.md`, `references/service-catalog.md`, `references/subagents-index.md`, `assets/report-template.md`.
- Scripts: `scripts/dedupe_businesses.py`, `scripts/validate_run.py`, `scripts/export_csv.py`, `scripts/validate_skills.py`.
