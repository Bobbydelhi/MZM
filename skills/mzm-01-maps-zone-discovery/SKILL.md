---
name: mzm-01-maps-zone-discovery
description: Discovers, extracts, normalizes, and deduplicates all local businesses in any user-specified city, neighborhood, region, or country using Google Maps and local public data (with automatic web-search fallbacks). Trigger during MZM Phase 1 or whenever the user asks to scrape, list, map, or discover businesses in a specific geographic area, even without naming MZM.
compatibility: Tool-agnostic (Tier 1 Google Places API / Maps MCP, Tier 2 SerpAPI wired; Apify/Outscraper reserved, Tier 3 multi-mirror OpenStreetMap Overpass + Nominatim bounded POI fallback + public search). Uses Python 3 skills/mzm-orchestrator/scripts/dedupe_businesses.py or mzm-mcp tools (mzm_plan_zone_grid, mzm_discover_businesses, mzm_dedupe_businesses).
---

# MZM 01 — Google Maps & Zone Discovery

Build the single verified, deduplicated business registry (`businesses_base.json`) for **any** geographic area worldwide. Leave completeness auditing, review sentiment, and website quality scoring to Phases 2–4 so discovery stays fast, clean, and non-overlapping.

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` before delegating.

- **Coordinator subagent:** `maps-zone-coordinator`
  - **Input:** `zone_query`, optional `categories`, `run_mode` (`"deep"` by default; `"quick"` only on explicit `/quick`), `output_dir`.
  - **Output:** `search_plan.json`, `raw_places.jsonl`, `extraction_log.json`, `businesses_base.json`, `discarded.json` conforming to `references/output-schema.json`.

### Sub-subagent units

1. **`zone-geo-planner` (1.1)** — Geocodes any neighborhood/city/region/country, splits large areas into overlapping search cells to bypass per-query result caps, and expands categories into local-language search terms.
2. **`maps-local-extractor` (1.2)** — Runs every grid query through the highest available connector tier (Tier 1 Google Places → Tier 2 SerpAPI → Tier 3 multi-mirror Overpass API with optional `MZM_OVERPASS_URL` override + Nominatim bounded POI fallback for failed categories), paginating exhaustively in `deep` mode and logging raw coverage + `empty_categories`.
3. **`entity-normalizer-deduper` (1.3)** — Normalizes URLs, phones (E.164), emails, categories, and coordinates; removes duplicates (including close-range prefix-stripped typo variants) and permanently closed places; preserves `maps_url_is_synthetic`; assigns immutable `business_id` keys (`bzm_0001`, ...).

## Workflow

1. Resolve `zone_query` into `zone_id` (`cc-<query-slug>`), `country_code`, `locale`, and `bounding_box`. Default to `run_mode: "deep"` unless `/quick` was passed.
2. Run **1.1 (`zone-geo-planner`)** to emit `search_plan.json`. In `deep` mode, subdivide any area larger than ~1.5 km radius (or dense urban neighborhood) into overlapping grid cells so hidden side-street businesses are captured.
3. Probe available tools and run **1.2 (`maps-local-extractor`)** across all cells. Append every raw observation to `raw_places.jsonl` with `source`, `cell_id`, `maps_url_is_synthetic`, and `fetched_at`. Never invent missing fields.
4. Run **1.3 (`entity-normalizer-deduper`)** — prefer executing the deterministic script:
   ```bash
   python3 skills/mzm-orchestrator/scripts/dedupe_businesses.py \
     --input <output_dir>/raw_places.jsonl \
     --zone-id <zone_id> --country-code <CC> --locale <locale> --run-mode <deep|quick> \
     --out-dir <output_dir>
   ```
5. Enrich `summary` with `grid_cells_planned`, `grid_cells_completed`, `coverage_pct`, and `empty_categories`. Return a brief summary in Spanish if reporting directly to the user.

## Output contract

Validate `businesses_base.json` against `references/output-schema.json` and `skills/mzm-orchestrator/scripts/validate_run.py --run-dir <output_dir>`. Ensure every operational business has a unique, stable `business_id`.

## Evaluation

Use `evals/evals.json` to test multi-country planning, deduplication, and API-less fallback extraction.
