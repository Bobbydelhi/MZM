---
name: mzm-10-ai-automation-opportunities
description: Identifies repetitive operational tasks (FAQs, appointment booking, reminders, quotes, review requests, follow-ups) inside local businesses that can be automated with WhatsApp flows, simple workflows, or AI agents, ranked by ROI vs. effort. Trigger during MZM Phase 3 or whenever the user asks what AI agents or automations to sell to local businesses, even without naming MZM.
compatibility: Tool-agnostic (synthesizes Phase 1–2 artifacts and optional funnel findings; no extra API keys required).
---

# MZM 10 — Operational AI & Automation Opportunities

Translate each business's vertical characteristics, service catalog, review pain points, and funnel gaps into concrete, high-ROI automation/WhatsApp/AI-agent use cases. Note: in this module, `score` represents **automation maturity** (low score = heavily manual = strong automation sales opportunity).

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` before delegating.

- **Coordinator subagent:** `ai-automation-coordinator`
  - **Input:** `businesses_base.json`, `gbp_audit.json`, `web_audit.json`, `reputation_audit.json`, `funnel_audit.json` (when available).
  - **Output:** `automation_audit.json` conforming to `references/output-schema.json`.

### Sub-subagent units

1. **`repetitive-faq-classifier` (10.1)** — Spots high-volume repetitive inquiries (hours, pricing, location, availability, prep/aftercare, insurance/menus) from website/GBP/reviews that a WhatsApp or web AI assistant can resolve 24/7.
2. **`booking-quote-flow-detector` (10.2)** — Maps manual scheduling, confirmation/no-show reminders, quote triage, and post-visit review-request workflows suitable for deterministic automation.
3. **`automation-roi-prioritizer` (10.3)** — Scores each candidate workflow by expected business impact vs. implementation complexity, picks the top 1–3 realistic automations, and computes the 0–100 automation maturity score.

## Workflow

1. Analyze factual evidence from `01`, `02`, `03`, `05`, and `09` (if `09` is unavailable, proceed with `01–05` and lower `confidence`).
2. Keep proposals pragmatic for local SMBs — avoid over-engineered multi-agent fantasies where a clean WhatsApp flow + calendar sync + automated review SMS/WhatsApp wins in days.
3. Validate `automation_audit.json` against `references/output-schema.json`.

## Output contract

Emit `automation_audit.json` (`module_id: "mzm-10-ai-automation-opportunities"`, `schema_version: "1.0"`). Summarize findings in Spanish when reporting directly to the user.

## Evaluation

Use `evals/evals.json` to test vertical-specific workflow discovery and realistic SMB ROI prioritization.
