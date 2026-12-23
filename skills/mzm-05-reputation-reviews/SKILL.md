---
name: mzm-05-reputation-reviews
description: Audit Google star rating, review volume, recency, recurring complaint themes, and owner response cadence. Returns unavailable with score null when review metrics are absent in Tier 3 so businesses are never falsely penalized.
compatibility: Tier 1 Google Places API or honest baseline evaluation.
---

# mzm-05-reputation-reviews

## Inputs
- `businesses_base.json`, optional `GOOGLE_PLACES_API_KEY`.

## Pipeline (1 Coordinator + 3 Units)
1. `review-metrics-quantifier`: capture `google_rating`, `google_review_count`, recency of latest reviews.
2. `review-sentiment-themes`: extract verified operational pain signals (`unanswered_phone`, `slow_reply`, `booking_friction`, `wrong_hours`).
3. `owner-response-auditor`: estimate owner reply rate on recent negative/positive reviews → `reputation_audit.json`.

## Rules & Errors
- Tier 3 OSM lacks reviews → emit `status: "unavailable"`, `score: null`, `gaps: []`.
- Never fabricate sentiment themes or star ratings.
- Verified `operational_pain_signals` feed `mzm-09` (`verified_unanswered_calls`) and `mzm-12` (`reputation_reviews` priority, including NFC review-card fit).
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
