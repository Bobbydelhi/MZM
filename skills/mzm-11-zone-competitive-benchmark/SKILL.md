---
name: mzm-11-zone-competitive-benchmark
description: Benchmarks every discovered business against the strongest real local competitors in the same geographic zone and category across GBP, web, local SEO, reviews, social, visual content, and paid ads. Trigger during MZM Phase 3 or whenever the user asks for a local competitive gap analysis in a specific area, even without naming MZM.
compatibility: Tool-agnostic (synthesizes Phase 1–2 JSON artifacts from the same run; no external APIs required). Powered by mzm-mcp tool mzm_benchmark_zone when connected.
---

# MZM 11 — Zone Competitive Benchmark

Put each business's audit scores in real local context. A 4.2 rating with 40 reviews is strong in a quiet suburb, but weak in a dense city neighborhood where leaders hold 4.8 stars and 350 reviews. Leave final commercial scoring and service packaging strictly to `mzm-12-diagnosis-offer-scoring`.

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` before delegating.

- **Coordinator subagent:** `competitive-benchmark-coordinator`
  - **Input:** `businesses_base.json` + all available Phase 2 outputs (`02–08`).
  - **Output:** `competitor_benchmark.json` conforming to `references/output-schema.json`.

### Sub-subagent units

1. **`local-leader-selector` (11.1)** — Groups businesses by `primary_category`, computes a weighted composite across `>= 2` observed dimensions (`web: 1.6`, `reputation: 1.4`, `seo: 1.0`, `paid: 1.0`, `gbp: 0.9`, `social: 0.7`, `visual: 0.7`), excludes parked/placeholder sites (`is_parked_or_placeholder: true`), prioritizes independent venues over suspected chains, and picks the top real digital leader per segment.
2. **`gap-comparison-matrix` (11.2)** — Calculates category medians and leader deltas per business across modules `02–08` (reviews, GBP, web, local SEO, social, visual, paid ads) to pinpoint exact relative weaknesses.
3. **`differentiation-saturation-analyst` (11.3)** — Detects underused digital levers in the zone (e.g., nobody runs Meta Ads, few offer instant booking/WhatsApp), estimates ad/digital saturation, and computes the 0–100 competitive standing score.

## Workflow

1. Read `businesses_base.json` and whichever Phase 2 artifacts (`02–08`) are present. Exclude `blocked`, `unavailable`, and `error` records from median denominators so missing tool data never skews peer averages.
2. For single-business micro-categories (`n < 3`), flag `small_peer_group: true` honestly (optionally noting the nearest adjacent category in `notes`) rather than fabricating competitors.
3. Validate `competitor_benchmark.json` against `references/output-schema.json`.

## Output contract

Emit `competitor_benchmark.json` (`module_id: "mzm-11-zone-competitive-benchmark"`, `schema_version: "1.0"`). Summarize zone leaders and whitespace levers in Spanish when reporting directly to the user.

## Evaluation

Use `evals/evals.json` to test relative delta calculation, leader selection, and tiny-category fallback notes.
