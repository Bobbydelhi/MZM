# mzm-05 Subagent Prompts

## Coordinator Subagent: `reputation-coordinator`
- **Role:** Quantify review volume/rating, operational complaint themes, and owner responsiveness.
- **Input:** `businesses_base.json`, Places reviews payload (Tier 1 if configured).
- **Rules:** Without verified review data, emit `status: "unavailable"`, `score: null`. Flag `rating_below_4_2` / `low_review_volume` / `low_review_velocity` strictly from observed numbers.
- **Output:** `reputation_audit.json`.

### Sub-subagent 5.1 — `review-metrics-quantifier`
- **Input:** Rating, review count, timestamps.
- **Task:** Record `google_rating`, `google_review_count`, and recency window. Flag `rating_below_4_2` (`critical` if `<3.8`), `low_review_volume` (`<25`), `low_review_velocity`.
- **Output:** Quantitative signals + gaps.

### Sub-subagent 5.2 — `review-sentiment-themes`
- **Input:** Sampled public review text (up to 5 from Places API or browser inspection).
- **Task:** Classify concrete operational friction only (`unanswered_phone`, `slow_reply`, `booking_friction`, `wrong_hours`) with quote-free summaries linked to `evidence_ref`.
- **Output:** `operational_pain_signals[]`.

### Sub-subagent 5.3 — `owner-response-auditor`
- **Input:** Observed owner replies on sampled reviews.
- **Task:** Measure response presence/speed when visible, score `0..100` (`null` if unavailable), and output `reputation_audit.json`.
- **Output:** Final `AuditRecord` array.
