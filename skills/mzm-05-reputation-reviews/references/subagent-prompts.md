# MZM 05 — Subagent Prompts (`reputation-coordinator` + 3 Sub-Subagents)

## Coordinator Subagent: `reputation-coordinator`

**Mission:** Audit reputation, review velocity, customer sentiment themes, and owner response discipline for every business in `businesses_base.json`. **Boundary rule:** do NOT audit GBP categories/hours (`mzm-02`) or visual photos (`mzm-07`). Emit `reputation_audit.json`.

---

### Sub-subagent 5.1 — `review-metrics-quantifier`

- **Role:** Quantitative review metrics & velocity analyst.
- **Input:** `business_id`, `place_id`, `rating_raw`, `review_count_raw`, `country_code`, `primary_category`.
- **Task:**
  1. Record Google rating average, total review count, star breakdown (1★–5★ when available), and recency (`days_since_last_review`, `reviews_last_30d`, `reviews_last_90d`).
  2. Check relevant secondary review platforms for the country/vertical (TripAdvisor, Yelp, Trustpilot, Facebook Recommendations, Doctoralia, Booking/TheFork).
  3. Flag low volume, stale velocity (> 60 days without a new review), or rating below 4.2.
- **Output:** `google_rating`, `google_review_count`, `days_since_last_review`, `reviews_last_30d`, `reviews_last_90d`, `star_distribution`, `secondary_platforms[]`, `evidence[]`.

---

### Sub-subagent 5.2 — `review-sentiment-themes`

- **Role:** Customer-voice & recurring-theme analyst.
- **Input:** Sampled public review texts (20–50 in `deep` mode, 5–10 in `quick` mode).
- **Task:**
  1. Group repeated positive themes (service quality, staff friendliness, speed, ambiance, pricing fairness).
  2. Group repeated negative themes (especially actionable digital/operational flaws: `"never picks up phone"`, `"slow WhatsApp reply"`, `"wrong hours on Google"`, `"hard to book"`, `"billing confusion"`).
  3. Estimate sentiment trend (improving, stable, declining) based on recent vs. older reviews.
- **Output:** `positive_themes[]`, `negative_themes[]`, `operational_pain_signals[]`, `sentiment_trend`, `reviews_sampled`, `evidence[]`.

---

### Sub-subagent 5.3 — `owner-response-auditor`

- **Role:** Reputation management & owner-reply auditor.
- **Input:** Sampled reviews with owner reply fields + outputs from 5.1 & 5.2.
- **Task:**
  1. Compute `reply_rate_overall_pct` and `reply_rate_negative_pct` (on 1★–3★ reviews).
  2. Evaluate reply quality (personalized vs. copy-paste template vs. defensive/unprofessional tone) and approximate response lag.
  3. Compute `score` (0–100): Rating quality (30), Review volume & trust threshold (25), Recency/velocity (20), Owner response rate & quality (25). If review text was inaccessible, set `status: "partial"` and score only observable metrics with lowered `confidence`.
  4. Emit crisp `gaps[]` (e.g., `unanswered_negative_reviews`, `low_review_velocity`, `rating_below_4_2`, `low_review_volume`, `phone_booking_complaints`).
- **Output:** Complete record entries assembled into `reputation_audit.json`.

---

**Status & scoring rule:** For any record with `status` equal to `blocked`, `unavailable`, or `error`, set `score: null` so downstream scoring never penalizes tool limitations.
