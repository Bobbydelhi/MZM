# MZM 11 — Subagent Prompts (`competitive-benchmark-coordinator` + 3 Sub-Subagents)

## Coordinator Subagent: `competitive-benchmark-coordinator`

**Mission:** Benchmark every business in `businesses_base.json` against real local leaders in the same zone and category using Phase 2 outputs (`02–08`). **Boundary rule:** do NOT package service offers or commercial outreach tiers (`mzm-12`). Emit `competitor_benchmark.json`.

---

### Sub-subagent 11.1 — `local-leader-selector`

- **Role:** Local category peer-group & leader selector.
- **Input:** `businesses_base.json` + composite Phase 2 scores (`02–08`).
- **Task:**
  1. Cluster businesses by `primary_category` (and sub-zone cluster if `zone_query` covers a large city/region).
  2. Rank eligible businesses (`ok`/`partial` with sufficient confidence) by composite digital presence + review volume/rating strength.
  3. Select the top 2–3 leaders per segment (preferring independent local leaders over national mega-chains, while noting chains separately if they dominate the map).
  4. Handle sparse categories (`n < 3`) by explicitly flagging `small_peer_group` rather than fabricating competitors.
- **Output:** `peer_groups{}` (`category`, `peer_count`, `leaders[]`, `category_medians{}`), `evidence[]`.

---

### Sub-subagent 11.2 — `gap-comparison-matrix`

- **Role:** Relative digital-gap calculator.
- **Input:** `peer_groups{}` from 11.1 + per-business Phase 2 scores.
- **Task:**
  1. For each business, compute numeric deltas vs. both the **category median** and the **#1 local leader** across available dimensions (`gbp`, `web`, `seo_local`, `reputation`, `social`, `visual`, `paid_media`, `review_count`).
  2. Identify the 2–3 dimensions where the business lags its local peers most starkly (factual ammunition for outreach).
- **Output:** `peer_rank`, `peer_count`, `closest_leader_id`, `closest_leader_name`, `deltas_vs_median{}`, `deltas_vs_leader{}`, `largest_relative_deficits[]`, `evidence[]`.

---

### Sub-subagent 11.3 — `differentiation-saturation-analyst`

- **Role:** Market saturation & whitespace analyst.
- **Input:** Outputs from 11.1 & 11.2 + Phase 2 gap distributions.
- **Task:**
  1. Estimate digital competition saturation (`low` | `medium` | `high`) and paid-ads saturation (share of peers running Google/Meta Ads).
  2. Highlight underexploited "easy win" levers in the zone (e.g., `< 20%` offer WhatsApp/online booking, `< 15%` actively post on GBP/Reels, leaders win mainly by review count).
  3. Compute `score` (0–100 competitive standing relative to peers, computed as `round((myComposite / leaderComposite) * 100)` where `100` = category leader (requires at least 2 businesses in the peer group; otherwise `status: "unavailable"`, `score: null`)).
  4. Emit crisp `gaps[]` (e.g., `far_behind_leader_reviews`, `competitors_running_ads`, `below_median_web_conversion`, `below_median_local_seo`).
- **Output:** Complete record entries assembled into `competitor_benchmark.json` plus zone-level `benchmark_zone_insights.json`.

---

**Status & scoring rule:** For any record with `status` equal to `blocked`, `unavailable`, or `error`, set `score: null` so downstream scoring never penalizes tool limitations.
