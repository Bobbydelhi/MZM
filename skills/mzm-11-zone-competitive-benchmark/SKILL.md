---
name: mzm-11-zone-competitive-benchmark
description: Benchmark each local business against independent category leaders in the same geographic zone, computing medians, relative deficits, paid saturation, and niche-aligned whitespace levers in competitor_benchmark.json.
compatibility: Tool-agnostic comparison over mzm-02..08 audit records; propagates optional niche.
---

# mzm-11-zone-competitive-benchmark

## Inputs
- `businesses_base.json`, `gbp_audit.json`, `web_audit.json`, optional `seo_local_audit.json`, `reputation_audit.json`, `social_audit.json`, `visual_audit.json`, `paid_media_audit.json`, optional `niche`.

## Pipeline (1 Coordinator + 3 Units)
1. `local-leader-selector`: compute weighted composite scores and pick independent non-parked leader per category.
2. `gap-comparison-matrix`: compute category medians and `deltas_vs_median` / `deltas_vs_leader` (plus review-count delta).
3. `differentiation-saturation-analyst`: emit `paid_saturation_pct` (only across `transparency_checked: true` records) and niche-aligned `whitespace_levers` → `competitor_benchmark.json` + `benchmark_zone_insights.json`.

## Rules & Errors
- Exclude `is_parked_or_placeholder: true` domains and prefer non-chain independents when choosing category leaders.
- Peer group `< 2` scored businesses → `status: "unavailable"`, `score: null`; peer group `< 3` → `small_peer_group: true`, capped confidence (`0.55`).
- For `non_tech` NFC/review niches, report unverified review volume honestly when running Tier 3.
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
