---
description: Draft personalized outreach messages for top prospects from an existing MZM run. Default output is English; override to Spanish when the user writes in Spanish.
argument-hint: <zone_id> <YYYY-MM-DD> [A|B|C]
---

If `$ARGUMENTS` lacks `<zone_id>` and `<YYYY-MM-DD>`, call `mzm_list_runs` (or inspect `runs/`) and ask which run to use.

Call `mzm_query_prospects` (`limit: 10`, default `tier: "A"`; fallback to `"B"` if `returned === 0`). Generate respectful, non-spammy outreach drafts (cold-call opener + WhatsApp + short email subject/body) grounded strictly in verified strength, `primary_bottleneck`, `evidence_gaps_summary`, `quick_win`, and `contact_window` (explicitly mark heuristic windows as unverified). Match the user's language (English default; Spanish override if user wrote in Spanish). Never fabricate facts or target free personal email domains without noting GDPR/legal review.
