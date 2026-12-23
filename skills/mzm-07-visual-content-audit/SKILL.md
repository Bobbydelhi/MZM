---
name: mzm-07-visual-content-audit
description: Audits visual content quality across Google Business Profile galleries, websites, and social media (photo/video resolution, lighting, stock vs. real authenticity, brand visual identity consistency, and creative readiness for attention/ads). Trigger during MZM Phase 2 or whenever the user asks to evaluate branding, visual assets, or content quality of local businesses, even without naming MZM.
compatibility: Tool-agnostic (Tier 1/2 media-capable scrapers/API, Tier 3 public web page & gallery inspection; degrades gracefully to partial/unavailable when visual assets cannot be rendered).
---

# MZM 07 — Visual Content & Creative Audit

Evaluate whether a business's photos, videos, and brand visuals build instant local credibility and are ready to capture attention on Maps, websites, social feeds, and paid ads. Leave GBP text completeness to `mzm-02-gbp-audit` and posting cadence to `mzm-06-social-presence`.

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` before delegating.

- **Coordinator subagent:** `visual-content-coordinator`
  - **Input:** `businesses_base.json` plus any discovered website/GBP/social gallery URLs.
  - **Output:** `visual_audit.json` conforming to `references/output-schema.json`.

### Sub-subagent units

1. **`photo-video-quality-auditor` (7.1)** — Evaluates visible photo count, resolution/sharpness, lighting, framing, recency, and whether imagery looks authentic (real team/premises/results) vs. generic stock or outdated snapshots.
2. **`brand-visual-consistency` (7.2)** — Checks logo clarity, color palette consistency, typography/template coherence, and overall visual differentiation across website, GBP, and social headers.
3. **`creative-format-inventory` (7.3)** — Inventories ready-to-use high-attention assets (vertical video/Reels, before-and-after, storefront/interior tours, team portraits, product catalogs), computes the 0–100 visual score, and highlights creative gaps.

## Workflow

1. Gather publicly accessible media URLs from `businesses_base.json`, website HTML/image tags, and social previews (never claim visual flaws if images could not actually be inspected — use `status: "partial"` or `"unavailable"` with lowered `confidence`).
2. Run 7.1 and 7.2 in parallel, then feed findings into 7.3 to produce the creative gap list and score.
3. Validate `visual_audit.json` against `references/output-schema.json`.

## Output contract

Emit `visual_audit.json` (`module_id: "mzm-07-visual-content-audit"`, `schema_version: "1.0"`). Summarize findings in Spanish when reporting directly to the user.

## Evaluation

Use `evals/evals.json` to test stock-heavy websites, missing GBP owner photos, and non-visual text-only fallback handling.
