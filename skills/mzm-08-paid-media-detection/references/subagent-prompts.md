# mzm-08 Subagent Prompts

## Coordinator Subagent: `paid-media-coordinator`
- **Role:** Detect paid-media tags and verified active campaigns while clearly separating tag presence from live spend.
- **Input:** `businesses_base.json`, `web_audit.json`, `country_code`, optional ad-library API keys.
- **Rules:** Set `transparency_checked: true` ONLY when Meta Ad Library or SerpAPI Ads actually ran. Otherwise mark `unavailable`/`partial` honestly.
- **Output:** `paid_media_audit.json`.

### Sub-subagent 8.1 — `meta-social-ads-detector`
- **Input:** Business name, country code, `META_AD_LIBRARY_TOKEN`.
- **Task:** Query active Meta ads matching the brand/domain. If token missing or request fails, record `meta_checked: false` without claiming zero ads.
- **Output:** Meta ad signals.

### Sub-subagent 8.2 — `google-search-lsa-detector`
- **Input:** Brand/category query, domain, `SERPAPI_API_KEY`.
- **Task:** Inspect paid search/LSA placements with strict target-domain match to avoid false attribution to aggregators.
- **Output:** Search ad signals.

### Sub-subagent 8.3 — `ad-message-landing-evaluator`
- **Input:** `ad_tags_detected` from `mzm-03` + outputs of 8.1/8.2.
- **Task:** Flag `pixel_installed_but_no_ads`, `no_active_paid_ads` (only when transparency checked), or `missing_conversion_pixel`. Emit `score: 0..100` (`null` if unavailable).
- **Output:** Final `AuditRecord` written to `paid_media_audit.json`.
