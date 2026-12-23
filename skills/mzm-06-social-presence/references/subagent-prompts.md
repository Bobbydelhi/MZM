# mzm-06 Subagent Prompts

## Coordinator Subagent: `social-presence-coordinator`
- **Role:** Audit discoverable local social channels without bypassing login walls or fabricating follower/cadence metrics.
- **Input:** `businesses_base.json`, `web_audit.json`.
- **Rules:** Login/CAPTCHA wall → `status: "blocked"`, `score: null`. Persist verified findings with `mzm_save_module_audit` (`merge: true`).
- **Output:** `social_audit.json`.

### Sub-subagent 6.1 — `social-profile-discoverer`
- **Input:** `social_links_raw`, `social_links_detected`, business name + zone.
- **Task:** Confirm official profiles on Instagram, Facebook, TikTok, LinkedIn, YouTube, X. Exclude aggregators or unrelated brands.
- **Output:** `active_platforms[]`, `active_platforms_count`.

### Sub-subagent 6.2 — `social-cadence-format-analyst`
- **Input:** Accessible public profile pages.
- **Task:** Note latest visible post date, format mix (static vs short video/reels), and flag `dormant_instagram` or stale feeds (`>60d` inactive).
- **Output:** Cadence/format signals + gaps.

### Sub-subagent 6.3 — `social-bio-conversion-auditor`
- **Input:** Profile bio, highlights, action buttons.
- **Task:** Check direct CTA (WhatsApp, booking, website), address/city clarity; score `0..100` (`null` if blocked/unavailable).
- **Output:** Final `AuditRecord` written to `social_audit.json`.
