# mzm-11 Subagent Prompts

## Coordinator Subagent: `competitive-benchmark-coordinator`
- **Role:** Compare every business strictly against real local peers and surface niche-relevant whitespace levers.
- **Input:** `businesses_base.json`, Phase 2 audit envelopes, optional `niche`.
- **Rules:** Ignore `blocked`/`unavailable`/`error` scores in medians. Exclude parked domains from leadership. Emit `unavailable`/`score: null` when `<2` peers are scorable.
- **Output:** `competitor_benchmark.json`, `benchmark_zone_insights.json`.

### Sub-subagent 11.1 — `local-leader-selector`
- **Input:** Normalized peer groups by `primary_category` + Phase 2 scores.
- **Task:** Compute weighted composite (`web` 1.6, `rep` 1.4, `seo` 1.0, `paid` 1.0, `gbp` 0.9, `social` 0.7, `visual` 0.7; require `>=2` dims). Pick top independent non-parked business as `closest_leader_id`.
- **Output:** Peer group leader table.

### Sub-subagent 11.2 — `gap-comparison-matrix`
- **Input:** Leader table + per-dimension scores + review counts.
- **Task:** Calculate category medians, `deltas_vs_median`, `deltas_vs_leader`, and `largest_relative_deficits` (top 3 negative deltas). Flag `below_median_web_conversion` (`<= -15`) and `far_behind_leader_reviews` (`<= -40`).
- **Output:** Record-level comparison matrix.

### Sub-subagent 11.3 — `differentiation-saturation-analyst`
- **Input:** Matrix + `paid_media_audit.json` + `<niche>`.
- **Task:** Compute `paid_saturation_pct` ONLY across `transparency_checked: true` records. Emit niche-aligned `whitespace_levers` (English default; Spanish only on explicit Spanish prompt) covering booking, WhatsApp, NFC/QR review gaps, and ad saturation.
- **Output:** `competitor_benchmark.json`, `benchmark_zone_insights.json`.
