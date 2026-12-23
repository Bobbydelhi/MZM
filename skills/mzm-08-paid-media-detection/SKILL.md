---
name: mzm-08-paid-media-detection
description: "Detect active paid advertising and tracking pixels across Meta Ad Library, Google Ads/SERP, and crawled website tags. Never assumes no-ads from missing API keys; feeds the anti-paid_ads #1 safeguard in mzm-12."
compatibility: Tier 1 Meta Ad Library API, Tier 2 SerpAPI Ads, or Tier 3 web_audit.json pixel scanner.
---

# mzm-08-paid-media-detection

## Inputs
- `businesses_base.json`, `web_audit.json` (`ad_tags_detected`), optional `META_AD_LIBRARY_TOKEN` / `SERPAPI_API_KEY`.

## Pipeline (1 Coordinator + 3 Units)
1. `meta-social-ads-detector`: query Meta Ad Library API (Tier 1) or record `transparency_checked: false`.
2. `google-search-lsa-detector`: check SerpAPI sponsored/LSA ads with strict domain matching (Tier 2).
3. `ad-message-landing-evaluator`: synthesize installed pixels (`Meta`, `AW-*`, `GTM`, `TikTok`, `LinkedIn`) vs verified active ads → `paid_media_audit.json`.

## Rules & Errors
- Sparse business with no accessible site AND no Tier 1/2 key → `status: "unavailable"`, `score: null`.
- Installed pixel without verified active ad → flag `pixel_installed_but_no_ads` (do NOT claim active spend).
- Downstream rule (`mzm-12`): `paid_ads` can NEVER be `#1` without healthy website (`>= 55`) and healthy reputation.
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
