---
name: mzm-02-gbp-audit
description: Audits Google Business Profile (GBP) completeness, categories, attributes, hours, services, products, Q&A, updates, and optimization health for every business in a target list. Trigger during MZM Phase 2 or whenever the user asks to audit Google Maps listings or Google Business Profiles for local businesses, even without naming MZM.
compatibility: Tool-agnostic (Tier 1 Google Places / Business Profile API or Maps MCP, Tier 2 Apify/SerpAPI/Outscraper, Tier 3 public search & listing page inspection).
---

# MZM 02 — Google Business Profile Audit

Evaluate how complete, accurate, and actively managed each business's Google Business Profile (GBP) listing is. Leave review metrics and sentiment strictly to `mzm-05-reputation-reviews`, and photo/video visual quality strictly to `mzm-07-visual-content-audit`.

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` before delegating.

- **Coordinator subagent:** `gbp-audit-coordinator`
  - **Input:** `businesses_base.json` (`business_id`, `place_id`, `name`, `maps_url`, `maps_url_is_synthetic`, `primary_category`, `secondary_categories`, `opening_hours`, `phone_e164`, `website_url`, `website_has_utm_raw`, `whatsapp_url`, `sources`).
  - **Output:** `gbp_audit.json` conforming to `references/output-schema.json`.

### Sub-subagent units

1. **`gbp-categories-attributes` (2.1)** — Audits primary category relevance vs. high-intent local searches, secondary category count/gaps, and key vertical attributes (accessibility, booking, payments, languages, delivery/in-store options).
2. **`gbp-hours-services-posts` (2.2)** — Checks opening hours completeness (including special/holiday hours signals), description keyword clarity, listed services/products/menus, booking/UTM links, and recent Google Posts cadence.
3. **`gbp-optimization-health` (2.3)** — Evaluates unclaimed/verification indicators, Q&A hygiene, duplicate-listing suspicion, computes the 0–100 GBP health score, and writes evidence-backed gaps.

## Workflow

1. Read `businesses_base.json` and preserve `zone_id` and every `business_id`.
2. Probe Tier 1/2/3 connectors; if a business has no GBP listing **after active Google Maps search**, emit `status: "not_found"` (strong `gbp_local_seo` opportunity). For sparse OSM-only records lacking address, phone, and real Maps listing, emit `status: "unavailable"` (`score: null`) rather than assuming GBP absence. If blocked by bot checks, emit `status: "blocked"` (or `"unavailable"`/`"error"`) and `score: null`.
3. Execute sub-subagents 2.1 and 2.2 in parallel, then feed their outputs into 2.3 to synthesize `score`, `gaps[]`, and `evidence[]`.
4. Validate `gbp_audit.json` against `references/output-schema.json`.

## Output contract

Emit `gbp_audit.json` with `module_id: "mzm-02-gbp-audit"`, `schema_version: "1.0"`, and one record per `business_id`. Summarize findings in Spanish only when reporting directly to the user.

## Evaluation

Use `evals/evals.json` to test incomplete-listing detection, missing-GBP cases, and non-overlap with `mzm-05` / `mzm-07`.
