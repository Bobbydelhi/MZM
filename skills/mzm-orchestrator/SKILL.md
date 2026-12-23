---
name: mzm-orchestrator
description: "Orchestrates MZM (Money Zone Maker) to exhaustively discover local businesses in any user-specified city, neighborhood, region, or country, audit their complete digital presence across 12 specialized sub-skills (12 coordinators + 36 sub-subagents = 48 roles), detect bottlenecks, and export prioritized Spanish reports (Markdown + JSON + CSV). Make sure to trigger this skill whenever the user asks to analyze businesses in a geographic zone, prospect local companies, audit local market digital gaps, identify what digital services local businesses need, or run MZM (including /quick scans) — even if they only name a city or neighborhood and ask for opportunities or clients."
compatibility: "Tool-agnostic with automatic fallbacks (works via OpenStreetMap Nominatim/Overpass + public HTTP/HTML crawler or web search when no APIs/MCPs exist; uses Google Places, PageSpeed, Meta Ad Library, or SerpAPI when configured). Optionally powered by the @bobbydelhi/mzm MCP server (mzm-mcp, 20 tools). Requires Node.js >= 18.18 for MCP and Python 3 for validation/dedupe/CSV scripts."
---

# MZM — Money Zone Maker (Master Orchestrator)

Coordinate an exhaustive digital-presence audit and opportunity analysis for **any** city, neighborhood, region, or country specified by the user. Keep all skill instructions and JSON schemas in technical English; **deliver executive reports, summaries, and user-facing explanations in Spanish**.

## Why this architecture is structured as 12 × 3

Splitting the workflow into 12 non-overlapping sub-skills (each deploying 1 coordinator subagent and 3 focused sub-subagents = 48 roles / 36 execution units) prevents duplicated tool calls, keeps agent context clean, lets Phase 2 audit modules run in parallel, and preserves verifiable evidence for every commercial recommendation emitted in Sub-skill 12.

## Default execution mode: Exhaustive (`deep`)

Run **`deep` (exhaustive) mode** by default (unless `MZM_DEFAULT_MODE=quick` is set or the user explicitly passes `/quick`). Subdivide large zones into overlapping grid cells, paginate every accessible source, gather all publicly available commercial data fields, and audit every operational business found.

## Tool-agnostic connector strategy & MCP hybrid flow

When the `@bobbydelhi/mzm` MCP server (`mzm-mcp`) is connected, prefer calling its deterministic tools (`mzm_doctor` → `mzm_run_pipeline` with `run_mode="deep"` or `"quick"` → browser/web enrichment for `mzm-04`, `mzm-06`, `mzm-07` via `mzm_save_module_audit` → `mzm_analyze_funnel_and_automation` → `mzm_benchmark_zone` → `mzm_score_and_export`). When running without MCP, fall back across the tiers documented in `references/architecture.md`:
1. **Tier 1 (Direct API / MCP):** Google Places API, PageSpeed Insights API, Meta Ad Library API.
2. **Tier 2 (Search / Scraper Connectors):** SerpAPI (wired); Apify/DataForSEO reserved for future connectors.
3. **Tier 3 (Public Fallback):** OpenStreetMap Nominatim + multi-mirror Overpass API (`MZM_OVERPASS_URL` optional override) + Nominatim bounded POI fallback + SSRF-safe HTML/UX/ad-pixel crawler (or built-in web search/browser).

Missing APIs never halt a run: degrade cleanly to the next tier and log exact sources. Do not invent missing data or bypass login walls, payment gates, or bot checks — record `status: "blocked"` or `"unavailable"` with `score: null` so downstream scoring never penalizes the business.

## Core workflow

1. **Resolve run parameters.**
   - Extract `zone_query` (required: neighborhood, city, region, or country). If omitted, ask one concise question in Spanish.
   - Extract `categories` (optional; if unspecified, cover high-value local business verticals localized to the zone's language).
   - Determine `run_mode`: `"quick"` if `/quick` is present (or `MZM_DEFAULT_MODE=quick`); otherwise `"deep"`.
   - Derive `zone_id` (lowercase slug in `cc-<query-slug>` order, e.g., `es-chamberi-madrid`), `country_code`, and local search `locale` (run search queries in the zone's local language while keeping the final report in Spanish).
   - Initialize the output folder: `runs/<zone_id>/<YYYY-MM-DD>/` (with `run_manifest.json`).

2. **Load shared contracts before dispatching sub-skills.**
   - Read `references/architecture.md` for phase dependencies and module boundaries.
   - Read `references/data-contracts.md` for exact envelope schemas, `business_id` rules, and `status` codes.
   - Read `references/subagents-index.md` for the single-table view of all 12 coordinators and 36 sub-subagents.

3. **Execute Phase 1 — Discovery (gatekeeper).**
   - Run `mzm-01-maps-zone-discovery` (or MCP `mzm_plan_zone_grid` + `mzm_discover_businesses` + `mzm_dedupe_businesses`) to produce `search_plan.json`, `raw_places.jsonl`, `extraction_log.json`, `businesses_base.json`, and `discarded.json`.
   - If running CLI scripts directly from repo root:
     ```bash
     python3 skills/mzm-orchestrator/scripts/dedupe_businesses.py \
       --input runs/<zone_id>/<YYYY-MM-DD>/raw_places.jsonl \
       --zone-id <zone_id> --country-code <CC> --locale <locale> --run-mode <deep|quick> \
       --out-dir runs/<zone_id>/<YYYY-MM-DD>
     ```
   - Validate Phase 1 before Phase 2:
     ```bash
     python3 skills/mzm-orchestrator/scripts/validate_run.py --run-dir runs/<zone_id>/<YYYY-MM-DD>
     ```

4. **Execute Phase 2 — Asset audits (parallel fan-out, `mzm-08` reuses `mzm-03` tags).**
   - Dispatch `mzm-02-gbp-audit`, `mzm-03-web-conversion-audit`, `mzm-04-local-seo-audit`, `mzm-05-reputation-reviews`, `mzm-06-social-presence`, and `mzm-07-visual-content-audit` in parallel; run `mzm-08-paid-media-detection` alongside them or right after `mzm-03` to reuse `ad_tags_detected`.
   - Pass file paths (`runs/<zone_id>/<YYYY-MM-DD>/businesses_base.json`), not large pasted JSON payloads.

5. **Execute Phase 3 — Operations & market benchmark.**
   - After Phase 2 outputs exist (and whenever `mzm-04`/`06`/`07` are enriched afterwards), dispatch `mzm-09-lead-funnel-followup`, `mzm-10-ai-automation-opportunities`, and `mzm-11-zone-competitive-benchmark` (emitting `benchmark_zone_insights.json` alongside `competitor_benchmark.json`).

6. **Execute Phase 4 — Synthesis, offer prioritization & exports.**
   - Load `references/service-catalog.md` and run `mzm-12-diagnosis-offer-scoring` to emit:
     - `opportunities.json` (structured scores, bottleneck #1, primary/secondary service IDs, quick wins, outreach angles in Spanish)
     - `mzm_report_es.md` (executive report in Spanish following `assets/report-template.md`)
   - Validate the full run directory:
     ```bash
     python3 skills/mzm-orchestrator/scripts/validate_run.py --run-dir runs/<zone_id>/<YYYY-MM-DD>
     ```
   - Export the filterable prospect spreadsheet (passing `--web-audit` to include website-detected corporate emails, WhatsApp links, and socials):
     ```bash
     python3 skills/mzm-orchestrator/scripts/export_csv.py \
       --opportunities runs/<zone_id>/<YYYY-MM-DD>/opportunities.json \
       --businesses runs/<zone_id>/<YYYY-MM-DD>/businesses_base.json \
       --web-audit runs/<zone_id>/<YYYY-MM-DD>/web_audit.json \
       --output runs/<zone_id>/<YYYY-MM-DD>/prospects.csv
     ```

7. **Deliver concise Spanish summary.**
   - Present total businesses analyzed (raw → deduplicated → discarded), coverage percentage, any `empty_categories`, connector tiers used, Tier A count (or top Tier B leads if Tier A is 0 due to API-less confidence), top bottleneck services, and paths to `mzm_report_es.md`, `prospects.csv`, and `opportunities.json`.
   - Call out any `blocked` or `unavailable` modules transparently so the user knows where manual review or an optional API connector would add precision.

## Guardrails & transparency

- Preserve `business_id` verbatim across every artifact from `01` to `12`.
- Collect only publicly published business contact information (no private personal data scraping).
- Distinguish clearly between `not_found` (genuine digital gap — valuable sales signal) and `blocked`/`unavailable`/`error` (tool limitation — `score: null`, never penalize).

## Verification & maintenance

Run from the repository root after modifying any MZM skill:
```bash
python3 skills/mzm-orchestrator/scripts/validate_skills.py
npm run test:all
```
