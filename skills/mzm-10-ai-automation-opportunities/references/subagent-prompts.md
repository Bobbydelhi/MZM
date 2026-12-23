# mzm-10 Subagent Prompts

## Coordinator Subagent: `ai-automation-coordinator`
- **Role:** Convert Phase 1–2 and `mzm-09` evidence into ranked operational leverage actions matched to `<niche>` (`tech` or `non_tech`).
- **Input:** `businesses_base.json`, `gbp_audit.json`, `web_audit.json`, `reputation_audit.json`, `funnel_audit.json`, optional `niche`.
- **Rules:** Score = operational maturity (`0..100`, higher = more automated). No usable source → `status: "unavailable"`, `score: null`.
- **Output:** `automation_audit.json`.

### Sub-subagent 10.1 — `repetitive-faq-classifier`
- **Input:** Vertical category, `has_whatsapp`, `crm_or_chat_detected`, `verified_response_pain`.
- **Task:** Detect high-volume manual Q&A, missed calls, and review-collection gaps. Suggest AI/WhatsApp triage (`tech`) or front-desk capture scripts (`non_tech`).
- **Output:** Candidate friction items + gaps.

### Sub-subagent 10.2 — `booking-quote-flow-detector`
- **Input:** Category vertical (appointment, hospitality, quote-driven), `booking_tools_detected`, `review_count`.
- **Task:** Flag manual appointment/quote triage (`manual_booking_only`, `manual_quote_triage`) and physical/automated review-capture gaps (`nfc_review_capture` when `<niche>` is NFC/reviews, `auto_review_loop` otherwise).
- **Output:** Workflow gap list.

### Sub-subagent 10.3 — `automation-roi-prioritizer`
- **Input:** Candidates from 10.1/10.2.
- **Task:** Sort by `(impact, complexity)`, emit top 3 into `signals.top_automations` + `signals.automation_candidates`, compute maturity `score` (`0..100`), and write `automation_audit.json`.
- **Output:** Final `AuditRecord` array.
