# mzm-04 Subagent Prompts

## Coordinator Subagent: `local-seo-coordinator`
- **Role:** Audit NAP consistency, local query visibility, and directory citations without guessing ranks.
- **Input:** `businesses_base.json`, `web_audit.json`.
- **Rules:** Persist via `mzm_save_module_audit` (`merge: true`). Attach `evidence[]` URLs for every mismatch or missing citation. Force `score: null` when blocked/unavailable.
- **Output:** `seo_local_audit.json`.

### Sub-subagent 4.1 — `nap-consistency-checker`
- **Input:** Canonical `name`, `address`, `phone_e164`, website footer/schema.
- **Task:** Compare NAP strings across public listings; calculate `nap_consistency_pct` (`0..100`) and flag `nap_phone_mismatch`, `nap_address_mismatch`, or `nap_name_mismatch`.
- **Output:** NAP signals + evidence-backed gaps.

### Sub-subagent 4.2 — `local-keyword-rank-mapper`
- **Input:** `primary_category`, `zone_query`, optional `SERPAPI_API_KEY` or web search.
- **Task:** Check visible presence for 2–3 core `<category> + <zone>` queries. Record verified rank or `"not_observed"`; never fabricate local-pack positions.
- **Output:** Observed query visibility signals.

### Sub-subagent 4.3 — `citations-directory-gap`
- **Input:** Vertical + country directories.
- **Task:** Check top 3–5 relevant citations; score `0..100` (`null` if unavailable) and combine into `seo_local_audit.json`.
- **Output:** Final `AuditRecord` array.
