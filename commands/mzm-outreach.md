---
description: Draft personalized outreach messages for top prospects from an existing MZM run. Default output is English; override to Spanish when the user writes in Spanish.
argument-hint: <zone_id> <YYYY-MM-DD> [A|B|C]
---

If `$ARGUMENTS` lacks `<zone_id>` and `<YYYY-MM-DD>`, call `mzm_list_runs` (or inspect `runs/`) and ask which run to use.

Call `mzm_query_prospects` (`limit: 10`, default `tier: "A"`; fallback to `"B"` if `returned === 0`). If any record has `gold_mine.is_gold_mine: true`, start with it and say which evidence supports it. If none does, name the closest one and what is missing; never call it a sure sale.

Skip anyone in `do_not_contact`, and check `contact_history` before you suggest a new message. When a record has `call_sheet`, build on it: keep its finding, questions, objections and `avoid` list. Before drafting, ask the user once for their name, their price range and one real client result, and use only what they give you. If the record has a `gift_page`, suggest checking it and offering it in the message. Offer to rehearse the call with `/mzm:mzm-rehearse`.

Generate respectful, non-spammy outreach drafts (cold-call opener + WhatsApp + short email subject/body) grounded strictly in verified strength, `primary_bottleneck`, `evidence_gaps_summary`, `quick_win`, and `contact_window` (explicitly mark heuristic windows as unverified). Match the user's language (English default; Spanish override if user wrote in Spanish). Never fabricate facts or target free personal email domains without noting GDPR/legal review.
