---
name: mzm-06-social-presence
description: Discover active social profiles, posting cadence, format mix, and bio-to-lead conversion paths across Instagram, Facebook, TikTok, LinkedIn, X, and YouTube via web/browser inspection persisted via mzm_save_module_audit.
compatibility: Agent web/browser tools; consumes social_links_raw from mzm-01 and mzm-03.
---

# mzm-06-social-presence

## Inputs
- `businesses_base.json`, `web_audit.json` (`social_links_detected`).

## Pipeline (1 Coordinator + 3 Units)
1. `social-profile-discoverer`: validate existing links and locate missing official local handles.
2. `social-cadence-format-analyst`: record latest post date, cadence, and short-video/reel usage.
3. `social-bio-conversion-auditor`: inspect bio link, WhatsApp/booking CTA, location/hours clarity → `social_audit.json`.

## Rules & Errors
- Login walls, bot gates, or rate limits → `status: "blocked"`, `score: null` (never bypass gates).
- Keep exact allowlisted platform hosts; persist verified results via `mzm_save_module_audit`.
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
