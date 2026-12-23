---
name: mzm-04-local-seo-audit
description: Audit local SEO visibility, NAP consistency across directories, service-by-zone search presence, and citation gaps using web search or browser enrichment persisted via mzm_save_module_audit.
compatibility: Agent web/browser tools; optional SERPAPI_API_KEY.
---

# mzm-04-local-seo-audit

## Inputs
- `businesses_base.json`, `web_audit.json` (optional).

## Pipeline (1 Coordinator + 3 Units)
1. `nap-consistency-checker`: compare Name, Address, Phone across GBP/OSM, website, and top directories.
2. `local-keyword-rank-mapper`: check top local commercial query visibility (`<service> + <zone>`).
3. `citations-directory-gap`: identify missing or conflicting vertical/local directory citations → `seo_local_audit.json`.

## Rules & Errors
- Agent-executed enrichment module persisted via `mzm_save_module_audit` (`module_id: "mzm-04-local-seo-audit"`).
- Never invent rank positions. If SERP is blocked or unavailable → `status: "blocked"`/`"unavailable"`, `score: null`.
- Re-run Phase 3 and `mzm_score_and_export` after enriching so `mzm-11`/`mzm-12` stay fresh.
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
