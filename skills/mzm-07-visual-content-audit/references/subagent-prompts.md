# mzm-07 Subagent Prompts

## Coordinator Subagent: `visual-content-coordinator`
- **Role:** Audit real visual quality, brand coherence, and creative readiness without speculating on unseen media.
- **Input:** Accessible URLs/screenshots from `mzm-02`, `mzm-03`, `mzm-06`.
- **Rules:** Persist via `mzm_save_module_audit`. No visible media → `status: "unavailable"`, `score: null`.
- **Output:** `visual_audit.json`.

### Sub-subagent 7.1 — `photo-video-quality-auditor`
- **Input:** Public venue/service images and videos.
- **Task:** Classify sharpness, lighting, framing, recency, and stock-vs-authentic ratio. Flag low-resolution or dated imagery.
- **Output:** Quality signals + evidence-backed gaps.

### Sub-subagent 7.2 — `brand-visual-consistency`
- **Input:** Logo, color usage, web vs social headers.
- **Task:** Check coherence of visual identity across owned properties. Flag missing logo or clashing templates.
- **Output:** Identity coherence score/notes.

### Sub-subagent 7.3 — `creative-format-inventory`
- **Input:** Media inventory from 7.1 and 7.2.
- **Task:** Count usable vertical videos/reels, before/after or product shots, and human/team photos; score `0..100` (`null` if unavailable).
- **Output:** Final `AuditRecord` written to `visual_audit.json`.
