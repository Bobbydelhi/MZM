---
name: mzm-07-visual-content-audit
description: Evaluate public photo/video quality, visual brand consistency, and ad-ready creative assets from GBP, websites, and social profiles via browser/vision enrichment persisted with mzm_save_module_audit.
compatibility: Agent browser/vision tools; consumes outputs of mzm-02, mzm-03, and mzm-06.
---

# mzm-07-visual-content-audit

## Inputs
- `businesses_base.json`, `web_audit.json`, `social_audit.json` (optional).

## Pipeline (1 Coordinator + 3 Units)
1. `photo-video-quality-auditor`: inspect visible lighting, sharpness, framing, stock-vs-real authenticity.
2. `brand-visual-consistency`: check logo, color palette, typography, and cross-channel coherence.
3. `creative-format-inventory`: catalog venue/team/product/video assets usable for local marketing or ads → `visual_audit.json`.

## Rules & Errors
- Agent-executed visual audit persisted via `mzm_save_module_audit` (`module_id: "mzm-07-visual-content-audit"`).
- No accessible images or blocked profiles → `status: "unavailable"`/`"blocked"`, `score: null`.
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
