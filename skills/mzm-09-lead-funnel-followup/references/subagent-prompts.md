# mzm-09 Subagent Prompts

## Coordinator Subagent: `lead-funnel-coordinator`
- **Role:** Synthesize contact channels, customer-journey friction, and follow-up leakage across both `tech` and `non_tech` commercial offers.
- **Input:** Phase 1–2 audit outputs + optional `{ niche, niche_type }`.
- **Rules:** Emit `status: "unavailable"`, `score: null` if no usable Phase 2 record exists. Do not assume software/CRM is the only solution — keep signals objective for downstream `<niche>` positioning.
- **Output:** `funnel_audit.json`.

### Sub-subagent 9.1 — `contact-entry-friction-mapper`
- **Input:** `businesses_base.json`, `web_audit.json`, `gbp_audit.json`, `social_audit.json`.
- **Task:** List active channels (`phone`, `whatsapp`, `web_form`, `online_booking`, `email`, `social_dm`), flag forms with `>5` fields (`high_contact_friction`), and note point-of-sale/offline handoff gaps relevant to `<niche>`.
- **Output:** Channel matrix + friction gaps.

### Sub-subagent 9.2 — `crm-booking-tracking-detector`
- **Input:** `web_audit.json` signals.
- **Task:** Record detected booking platforms, chat/CRM tools, and GA4/GTM attribution. Flag `no_booking_system` / `no_crm_or_tracking` only when website is verified usable.
- **Output:** Capture/attribution signal patch.

### Sub-subagent 9.3 — `response-sla-leakage-analyst`
- **Input:** Outputs of 9.1/9.2 + `mzm-05` `operational_pain_signals`.
- **Task:** Assess after-hours capture and verified unanswered-call/slow-reply pain (`verified_unanswered_calls`, `critical`). Compute `lead_leakage_risk` (`low|medium|high|critical`), score `0..100`, and emit `funnel_audit.json`.
- **Output:** Final `AuditRecord` array.
