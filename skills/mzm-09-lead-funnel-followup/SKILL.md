---
name: mzm-09-lead-funnel-followup
description: Audits the end-to-end lead capture funnel, contact friction, booking/CRM/analytics tools, and likely follow-up/response leakage for local businesses using Phase 1–2 evidence. Trigger during MZM Phase 3 or whenever the user asks to evaluate lead capture, contact friction, CRM readiness, or follow-up gaps for local businesses, even without naming MZM.
compatibility: Tool-agnostic (synthesizes Phase 1–2 artifacts plus optional public HTML/booking-flow checks; never submits fake lead forms). Powered by mzm-mcp tool mzm_analyze_funnel_and_automation when connected.
---

# MZM 09 — Lead Capture, Funnel & Follow-Up Audit

Map how a real local customer moves from discovery (Maps/web/social) to a booked appointment or qualified inquiry — and pinpoint where leads leak due to friction, missing CRM/tracking, or slow manual follow-up. Leave specific website page-speed/tech audits to `mzm-03-web-conversion-audit` and AI/workflow opportunity design to `mzm-10-ai-automation-opportunities`.

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` before delegating.

- **Coordinator subagent:** `lead-funnel-coordinator`
  - **Input:** `businesses_base.json`, `gbp_audit.json`, `web_audit.json`, `reputation_audit.json`, `social_audit.json`, `paid_media_audit.json`.
  - **Output:** `funnel_audit.json` conforming to `references/output-schema.json`.

### Sub-subagent units

1. **`contact-entry-friction-mapper` (9.1)** — Maps every public contact entry point (phone, WhatsApp, form, booking link, social DM, email) and measures friction (required fields, clicks from home/GBP, mobile usability, after-hours path).
2. **`crm-booking-tracking-detector` (9.2)** — Detects visible booking engines, live chats, WhatsApp Business API widgets, CRM form embeds (HubSpot, GoHighLevel, Calendly, Treatwell, Doctoralia, Mirai, Roiback, ParatyTech, Makro.rest, Dish.co, etc.), and lead-tracking analytics (GA4, GTM, call tracking).
3. **`response-sla-leakage-analyst` (9.3)** — Crosses contact friction with `mzm-05` review complaints (e.g., unanswered calls, slow replies, missed bookings), estimates leakage risk, computes the 0–100 funnel score, and flags CRM/funnel gaps.

## Workflow

1. Synthesize evidence across `01`, `02`, `03`, `05`, `06`, and `08` before issuing any extra web fetches. When `web_audit.json` flags `missing_from_osm_only: true`, set `status: "partial"`, lower `confidence` (`0.42`), and avoid `critical` leakage risk unless review complaints verify pain.
2. Never submit fake inquiries or spam business contact forms/WhatsApp numbers to test response times — infer SLA risks strictly from published hours, visible tooling, and verified public review evidence.
3. Validate `funnel_audit.json` against `references/output-schema.json`.

## Output contract

Emit `funnel_audit.json` (`module_id: "mzm-09-lead-funnel-followup"`, `schema_version: "1.0"`). Summarize findings in Spanish when reporting directly to the user.

## Evaluation

Use `evals/evals.json` to test friction diagnosis, CRM detection, and the non-spamming guardrail.
