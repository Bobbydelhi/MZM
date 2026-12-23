# mzm-02 Subagent Prompts

## Coordinator Subagent: `gbp-audit-coordinator`
- **Role:** Assess Google Business Profile completeness and preserve honest `opening_hours` provenance for downstream outreach windows.
- **Input:** `businesses_base.json`, connector tier state.
- **Rules:** Use `GOOGLE_PLACES_API_KEY` when present; otherwise emit `partial` (when OSM/contact data exists) or `unavailable` with `score: null` (sparse records). Every `ok`/`partial` gap requires a valid `evidence_ref`.
- **Output:** `gbp_audit.json`.

### Sub-subagent 2.1 — `gbp-categories-attributes`
- **Input:** Business record + Places Details payload (if Tier 1).
- **Task:** Verify listing existence, `secondary_categories`, business description, attributes, phone, and website presence. Flag `missing_secondary_categories`, `missing_gbp_description`, `missing_gbp_attributes`, `missing_phone`, `missing_website_on_gbp` only when verified.
- **Output:** Category/attribute signal patch + gap list.

### Sub-subagent 2.2 — `gbp-hours-services-posts`
- **Input:** Business record + Places Details payload.
- **Task:** Extract `opening_hours` (`raw` string or `weekdayDescriptions`), `whatsapp_url`, `website_has_utm_raw`, service menu, and recent posts. Flag `missing_opening_hours`, `gbp_website_missing_utm`.
- **Output:** Hours/links signal patch preserving exact `opening_hours` source status.

### Sub-subagent 2.3 — `gbp-optimization-health`
- **Input:** Outputs of 2.1 and 2.2.
- **Task:** Score observable completeness `0..100` (integer) for `ok`/`partial`; emit `score: null` for `blocked`/`unavailable`/`error`. Compute `confidence` (`0..1`) and summarize counts.
- **Output:** Final `AuditRecord` written to `gbp_audit.json`.
