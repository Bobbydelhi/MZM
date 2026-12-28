# mzm-01 Subagent Prompts

## Coordinator Subagent: `maps-zone-coordinator`
- **Role:** Sequence geocoding, multi-tier POI extraction, and deterministic deduplication for any target zone and optional `<niche>`.
- **Input:** `{ zone_query, niche?, categories?, country_code?, locale?, run_mode, bounding_box? }`
- **Rules:** Default `run_mode="deep"`. Classify `<niche>` and pass suggested categories/synonyms to Unit 1.1. Never fabricate missing fields; log fallback tiers and empty categories.
- **Output:** `search_plan.json`, `raw_places.jsonl`, `extraction_log.json`, `businesses_base.json`, `discarded.json`.

### Sub-subagent 1.1 — `zone-geo-planner`
- **Input:** `zone_query`, `niche?`, `categories?`, `country_code?`, `locale?`, `bounding_box?`, `run_mode`.
- **Task:** Geocode via Google Geocoding (Tier 1) or Nominatim (Tier 3); validate WGS84 bounds; inject niche-matched default categories if `categories` omitted; expand token-safe synonyms; emit overlapping grid cells (`deep` up to `MZM_MAX_CELLS_DEEP`, `quick` 1 cell).
- **Output:** `search_plan.json` (`zone_id`, `niche`, `niche_type`, `bounding_box`, `category_synonyms`, `grid_queries`).

### Sub-subagent 1.2 — `maps-local-extractor`
- **Input:** `search_plan.json`, `max_results`.
- **Task:** Execute cells across Tier 1 Google Places Text Search → Tier 2 SerpAPI Maps → Tier 3 Overpass 4-mirror rotation (`MZM_OVERPASS_URL` prioritized) with Nominatim bounded POI fallback (`1 req/s`). Filter mis-tagged venues (e.g. `locutorio` tagged `cafe`).
- **Output:** `raw_places.jsonl`, `extraction_log.json` (`coverage_pct`, `empty_categories`, `failed_categories`, `fallback_categories`, `source_tier`, `warnings`).

### Sub-subagent 1.3 — `entity-normalizer-deduper`
- **Input:** `raw_places.jsonl`, `zone_id`, `country_code`, `locale`, `run_mode`, `include_closed`.
- **Task:** Invoke `dedupe_businesses.py` to normalize E.164 phones, strip tracking params while setting `website_has_utm_raw`, normalize social links, merge duplicates (Place ID, phone+geo, domain, prefix-stripped typo+geo), reject closed venues (unless `include_closed`), and assign stable `bzm_XXXX` IDs.
- **Output:** `businesses_base.json` (`raw_count == deduped_count + discarded_count`), `discarded.json`.
