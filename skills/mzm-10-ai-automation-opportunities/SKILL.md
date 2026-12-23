---
name: mzm-10-ai-automation-opportunities
description: Detect operational leverage and repeatable workflow gaps suitable for either tech solutions (WhatsApp bots, AI agents, booking automation, CRM) or non-tech solutions (NFC review cards, front-desk scripts, local ops consulting, in-person capture), writing automation_audit.json.
compatibility: Tool-agnostic synthesis over mzm-01..09 outputs; aligns recommendations to optional niche.
---

# mzm-10-ai-automation-opportunities

## Inputs
- `businesses_base.json`, `gbp_audit.json`, `web_audit.json`, `reputation_audit.json`, `funnel_audit.json`, optional `niche`.

## Score Polarity
- `score` (`0..100`) measures **operational/automation maturity** (higher = more mature; lower = more manual friction = higher upside).

## Multi-Niche Leverage Rules
- **`tech` niches:** prioritize booking automation, missed-call WhatsApp recovery, FAQ AI assistant, CRM/quote triage.
- **`non_tech` niches:** prioritize physical point-of-sale triggers (e.g. NFC/QR review cards when reviews are low/moderate), in-person SOPs, photo/video production workflows, local ops consulting.

## Pipeline (1 Coordinator + 3 Units)
1. `repetitive-faq-classifier`: identify repetitive inquiry/review/hours friction from vertical and `mzm-05` pain signals.
2. `booking-quote-flow-detector`: check appointment/quote workflows (`auto_booking_reminders`, `quote_intake_flow`, `nfc_review_capture`).
3. `automation-roi-prioritizer`: rank top 3 quick-leverage actions by `impact` and `complexity` → `automation_audit.json`.

## Rules & Errors
- No usable Phase 2/funnel source → `status: "unavailable"`, `score: null`.
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
