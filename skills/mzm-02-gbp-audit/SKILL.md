---
name: mzm-02-gbp-audit
description: Audit Google Business Profile completeness, secondary categories, opening hours, contact fields, UTM tracking, and profile health. Marks OSM-only sparse listings unavailable with score null and flags partial hours so downstream contact windows stay honest.
compatibility: Tier 1 Google Places Details API or honest baseline partial/unavailable evaluation.
---

# mzm-02-gbp-audit

## Inputs
- `businesses_base.json`, optional `GOOGLE_PLACES_API_KEY`.

## Pipeline (1 Coordinator + 3 Units)
1. `gbp-categories-attributes`: check listing presence, primary/secondary categories, description, attributes, website/phone.
2. `gbp-hours-services-posts`: capture `opening_hours`, WhatsApp links, booking links, UTM parameters (`website_has_utm_raw`), recent posts.
3. `gbp-optimization-health`: compute `0..100` completeness score (`null` when sparse/unavailable) and emit gap items linked to `evidence[]`.

## Rules & Errors
- **Sparse OSM-only records** (no real GBP listing, no phone/website/hours): emit `status: "unavailable"`, `score: null`, `gaps: []` — never fabricate `missing_gbp_listing`.
- **Status honesty for `mzm-12` contact windows:** only `status: "ok"` with real GBP `opening_hours` sets `contact_window.verified = true`. Any `partial`/`unavailable`/`error` status forces `verified = false` (general heuristic).
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
