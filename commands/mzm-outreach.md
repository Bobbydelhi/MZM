---
description: Draft personalized Spanish outreach messages for top prospects from an existing MZM run.
argument-hint: <zone_id> <YYYY-MM-DD> [A|B|C]
---

If `$ARGUMENTS` does not include `<zone_id>` and `<YYYY-MM-DD>`, call `mzm_list_runs` (or inspect `runs/`) and ask the user in **Spanish** which run to use.

Using `$ARGUMENTS`, call `mzm_query_prospects` (`limit: 10`, defaulting `tier` to `"A"`; if `returned === 0` for `"A"`, call `mzm_query_prospects` again with `tier: "B"`; if MCP is unavailable, read `runs/<zone_id>/<YYYY-MM-DD>/opportunities.json` + `businesses_base.json`). Write respectful, non-spammy **Spanish** outreach drafts (WhatsApp + short email subject/body) grounded strictly in each business's verified strength, `primary_bottleneck`, `evidence_gaps_summary`, and `quick_win`. Never invent facts absent from the audit output, and do not generate unsolicited cold emails targeting free personal email domains (`gmail.com`, `yahoo.*`, `hotmail.*`) without noting legal/GDPR review first.
