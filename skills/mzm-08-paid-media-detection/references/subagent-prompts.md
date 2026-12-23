# MZM 08 — Subagent Prompts (`paid-media-coordinator` + 3 Sub-Subagents)

## Coordinator Subagent: `paid-media-coordinator`

**Mission:** Detect active paid acquisition and ad-tracking readiness across Meta/social and Google Search/LSA, and evaluate landing-page alignment for advertisers. **Boundary rule:** do NOT evaluate organic posts (`mzm-06`) or general website speed/UX (`mzm-03`). Emit `paid_media_audit.json`.

---

### Sub-subagent 8.1 — `meta-social-ads-detector`

- **Role:** Meta / social paid-ads investigator.
- **Input:** `name`, `country_code`, `website_url`, discovered social handles (if available).
- **Task:**
  1. Search Meta Ad Library (or Tier 2 connector) for active ads matching the business brand and location.
  2. Record active ad count, approximate longest-running creative duration, formats (video/carousel/image), and call-to-action type (WhatsApp, Lead Form, Website).
  3. Inspect `website_url` HTML (when accessible) for `fbq` / Meta Pixel, TikTok Pixel, or LinkedIn Insight Tag.
  4. Distinguish verified *active ads* from *pixel installed only* and *library blocked*.
- **Output:** `meta_active_ads_count`, `longest_active_ad_days`, `meta_ad_formats[]`, `meta_cta_types[]`, `ad_tags_detected[]` / `social_pixels_detected[]`, `tiktok_linkedin_ads_hint`, `evidence[]`.

---

### Sub-subagent 8.2 — `google-search-lsa-detector`

- **Role:** Google Ads & Local Services Ads detector.
- **Input:** `name`, `website_url`, `primary_category`, `zone_query`, `country_code`, `locale`.
- **Task:**
  1. Query Google Ads Transparency Center (when reachable) and sponsored SERP results for core local-intent keywords in the target zone.
  2. Check for Local Services Ads ("Google Guaranteed" / "Verificado por Google") in eligible countries/verticals.
  3. Inspect `website_url` HTML for Google Ads conversion tags (`AW-*`, `gtag`, `GTM-*`, call-tracking scripts).
- **Output:** `google_active_ads_observed`, `google_lsa_observed`, `google_tags_detected[]`, `sponsored_keywords_seen[]`, `evidence[]`.

---

### Sub-subagent 8.3 — `ad-message-landing-evaluator`

- **Role:** Paid-acquisition & landing-alignment evaluator.
- **Input:** Outputs from 8.1 & 8.2 + `website_url`.
- **Task:**
  1. For active advertisers, evaluate whether ads send traffic to a focused offer/booking landing page vs. a generic homepage, whether offer/geo relevance is clear, and whether conversion tracking pixels appear configured.
  2. For non-advertisers, flag `no_active_paid_ads` (opportunity signal — remember `mzm-12` decides whether `paid_ads` should wait until web/reputation basics are fixed).
  3. Compute `score` (0–100): Active paid presence (35), Multi-channel coverage (20), Tracking/pixel readiness (20), Ad-to-landing alignment (25). Mark `status: "partial"` or `"blocked"` honestly if transparency portals block automated queries.
  4. Emit crisp `gaps[]` (e.g., `no_active_paid_ads`, `ads_to_generic_homepage`, `missing_conversion_pixel`, `pixel_installed_but_no_ads`, `single_channel_dependency`).
- **Output:** Complete record entries assembled into `paid_media_audit.json`.

---

**Status & scoring rule:** For any record with `status` equal to `blocked`, `unavailable`, or `error`, set `score: null` so downstream scoring never penalizes tool limitations.
