---
name: mzm-01-maps-zone-discovery
description: Discover, normalize, and deduplicate local businesses in any geographic zone using Google Places, SerpAPI, or OpenStreetMap Overpass/Nominatim fallbacks. Injects optional quoted niche synonyms and target categories into search_plan.json.
compatibility: Python 3.10+ stdlib (dedupe_businesses.py); Tier 1/2/3 connectors.
---

# mzm-01-maps-zone-discovery

## Inputs
- `zone_query` (required), `country_code?`, `locale?`, `bounding_box?`, `niche?`, `categories?`, `run_mode` (`deep` default | `quick`).

## Niche Injection
- When `<niche>` is supplied, classify (`tech` | `non_tech`) via `classifyNiche()`.
- Omit `categories` → auto-select `suggested_categories_*` matching `<niche>` (e.g. hospitality/clinics/salons for `"NFC review cards"`).
- Append `<niche>` to `category_synonyms[cat]` in `search_plan.json` for local query expansion.

## Pipeline (1 Coordinator + 3 Units)
1. `zone-geo-planner`: geocode zone (`Google Geocoding` → `OSM Nominatim`), emit overlapping grid cells (`deep`: up to 16 cells, `quick`: 1 cell) → `search_plan.json`.
2. `maps-local-extractor`: run `search_plan.json` via Tier 1 (`GOOGLE_PLACES_API_KEY`) → Tier 2 (`SERPAPI_API_KEY`) → Tier 3 (4-mirror Overpass + `MZM_OVERPASS_URL` + Nominatim bounded POI fallback) → `raw_places.jsonl` + `extraction_log.json`.
3. `entity-normalizer-deduper`: run `dedupe_businesses.py` (NFD accent fold, prefix-stripped typo geo-merge, toll-free collision guard, UTM flag preservation, closed filtering) → `businesses_base.json` (`bzm_XXXX`) + `discarded.json`.

## Rules & Errors
- Preserve `raw_count == deduped_count + discarded_count`.
- Mark synthetic Maps URLs with `maps_url_is_synthetic: true`.
- Never drop `opening_hours` when provided by Places or OSM.
- Log a category in `empty_categories` only when a source answered and has nothing. If none answered, use `failed_categories`, and never say there are no businesses. `fallback_categories` lists fewer than there are.
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
