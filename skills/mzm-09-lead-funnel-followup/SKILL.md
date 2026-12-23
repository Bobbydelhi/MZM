---
name: mzm-09-lead-funnel-followup
description: Analyze customer acquisition, contact friction, follow-up channels, and after-hours leakage for ANY commercial niche (tech and non-tech), synthesizing Phase 1-2 audit evidence into funnel_audit.json.
compatibility: Tool-agnostic synthesis over mzm-01..08 JSON outputs; propagates optional niche.
---

# mzm-09-lead-funnel-followup

## Inputs
- `businesses_base.json`, `gbp_audit.json`, `web_audit.json`, `reputation_audit.json`, optional `social_audit.json` / `paid_media_audit.json`, optional `niche`.

## Multi-Niche Framing
- Evaluates objective contact/conversion friction (phone, WhatsApp, form, online booking, email, social DM) regardless of niche.
- Aligns gap framing to `<niche>` (`tech`: CRM/booking/tracking integration; `non_tech`: walk-in→review friction, phone/front-desk drop-off, slow local inquiry follow-up).

## Pipeline (1 Coordinator + 3 Units)
1. `contact-entry-friction-mapper`: inventory active channels and mobile/in-person contact friction (`first_form_fields > 5`).
2. `crm-booking-tracking-detector`: detect booking tools, CRM/chat widgets, GA4/GTM attribution (when website exists).
3. `response-sla-leakage-analyst`: cross-check after-hours capture and verified `mzm-05` response complaints → `funnel_audit.json`.

## Rules & Errors
- No usable Phase 2 evidence → `status: "unavailable"`, `score: null`.
- OSM-only `not_found` web records stay `partial` with capped confidence (`0.42`) — never mark `critical` leakage solely from OSM omission.
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
