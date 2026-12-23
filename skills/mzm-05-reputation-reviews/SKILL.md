---
name: mzm-05-reputation-reviews
description: Audits public customer reviews, rating volume, recency/velocity, recurring complaint/praise themes, and owner response habits across Google Maps and relevant review platforms. Trigger during MZM Phase 2 or whenever the user asks to analyze online reputation or review management for local businesses, even without naming MZM.
compatibility: Tool-agnostic (Tier 1 Google Places API / Maps MCP, Tier 2 Outscraper/Apify/SerpAPI, Tier 3 public review snippets via web search/fetch).
---

# MZM 05 — Reputation & Reviews Audit

Measure public trust, review momentum, recurring customer pain points, and whether the owner actually responds to feedback. Leave GBP structural fields to `mzm-02-gbp-audit` and visual media quality to `mzm-07-visual-content-audit`.

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` before delegating.

- **Coordinator subagent:** `reputation-coordinator`
  - **Input:** `businesses_base.json` (`business_id`, `place_id`, `name`, `rating_raw`, `review_count_raw`, `maps_url`, `country_code`, `primary_category`).
  - **Output:** `reputation_audit.json` conforming to `references/output-schema.json`.

### Sub-subagent units

1. **`review-metrics-quantifier` (5.1)** — Captures average rating, total volume, recent review velocity (last 30/90 days), star distribution, and cross-platform review presence (TripAdvisor, Trustpilot, Doctoralia, Yelp, Facebook where relevant).
2. **`review-sentiment-themes` (5.2)** — Extracts recurring positive strengths and negative complaints (wait times, price, unanswered phone, rudeness, booking friction) that feed outreach angles and `mzm-10` automation ideas.
3. **`owner-response-auditor` (5.3)** — Measures reply rate (overall and on ≤ 3-star reviews), tone/personalization, approximate response speed, computes the 0–100 reputation score, and records evidence-backed gaps.

## Workflow

1. Read `businesses_base.json`. Preserve exact `rating_raw` and `review_count_raw` provenance when cross-checking.
2. In `deep` mode, inspect the latest 20–50 public reviews when accessible (plus oldest visible negative clusters). In `quick` mode, sample the top 5–10 recent/critical reviews.
3. Never paraphrase unverified complaints as facts: link every sentiment theme to concrete review observations in `evidence[]`. If full review text is unavailable, mark `status: "partial"` and lower `confidence`.
4. Validate `reputation_audit.json` against `references/output-schema.json`.

## Output contract

Emit `reputation_audit.json` (`module_id: "mzm-05-reputation-reviews"`, `schema_version: "1.0"`). Summarize findings in Spanish when reporting directly to the user.

## Evaluation

Use `evals/evals.json` to test unanswered negative reviews, stale review velocity, and partial snippet fallback behavior.
