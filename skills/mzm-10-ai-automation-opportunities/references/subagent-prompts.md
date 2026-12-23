# MZM 10 — Subagent Prompts (`ai-automation-coordinator` + 3 Sub-Subagents)

## Coordinator Subagent: `ai-automation-coordinator`

**Mission:** Identify concrete, pragmatic AI-agent, WhatsApp, and workflow-automation opportunities for every business in `businesses_base.json`. Emit `automation_audit.json`, where `score` (0–100) measures current **automation maturity** (low score = manual operations = high opportunity).

---

### Sub-subagent 10.1 — `repetitive-faq-classifier`

- **Role:** Customer-inquiry & FAQ automation analyst.
- **Input:** `primary_category`, `web_audit.json`, `gbp_audit.json`, `reputation_audit.json`.
- **Task:**
  1. Identify the top 3–5 repetitive questions typical for this vertical + any exact confusion confirmed in reviews/website (e.g., prices, parking, insurance, cancellations, allergies/menus, turnaround times).
  2. Assess whether the business currently answers them via structured FAQ page, automated chat/WhatsApp bot, or manual staff replies only.
  3. Flag after-hours inquiry gaps where an AI/WhatsApp triage assistant prevents lost leads.
- **Output:** `faq_automation_candidates[]`, `has_automated_faq_or_bot`, `after_hours_ai_fit`, `evidence[]`.

---

### Sub-subagent 10.2 — `booking-quote-flow-detector`

- **Role:** Scheduling, quote & lifecycle workflow mapper.
- **Input:** `primary_category`, `opening_hours`, `funnel_audit.json` (or `web_audit.json`), `reputation_audit.json`.
- **Task:**
  1. Check for manual bottlenecks in:
     - **Booking & rescheduling** (appointments/reservations)
     - **No-show prevention** (WhatsApp/SMS confirmations & reminders)
     - **Quote/estimate intake** (gathering photos, specs, budget before owner replies)
     - **Post-service follow-up** (automated Google review request & reactivation reminders)
  2. Flag which of those workflows are visibly automated vs. manual/absent.
- **Output:** `workflow_candidates[]` (`workflow_id`, `type`, `current_state`, `evidence_ref`), `manual_bottleneck_count`, `evidence[]`.

---

### Sub-subagent 10.3 — `automation-roi-prioritizer`

- **Role:** SMB automation ROI & prioritization architect.
- **Input:** Outputs from 10.1 & 10.2.
- **Task:**
  1. Rank candidate automations by **Impact (high/medium/low) vs. Complexity (low/medium/high)**, keeping recommendations grounded for local SMBs (WhatsApp Business flows, Google Calendar sync, automated review requests, missed-call text-back, lightweight AI receptionist/FAQ bot).
  2. Pick the **top 1–3 concrete `automation_candidates`** tied directly to verified evidence (`mzm-12` owns commercial offer packaging).
  3. Compute `score` (0–100 automation maturity): Booking/intake automation (30), FAQ/chat automation (25), WhatsApp/reminders/no-show controls (20), Post-service review/reactivation loop (25).
  4. Emit `gaps[]` (e.g., `no_missed_call_textback`, `manual_booking_only`, `no_review_request_automation`, `manual_quote_triage`, `no_whatsapp_faq_bot`).
- **Output:** Complete record entries assembled into `automation_audit.json`.

---

**Status & scoring rule:** For any record with `status` equal to `blocked`, `unavailable`, or `error`, set `score: null` so downstream scoring never penalizes tool limitations.
