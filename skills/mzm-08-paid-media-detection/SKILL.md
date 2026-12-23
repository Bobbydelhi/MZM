---
name: mzm-08-paid-media-detection
description: Detects active or absent paid advertising across Meta Ad Library (Facebook/Instagram), Google Ads Transparency Center, Local Services Ads, search SERP ads, and TikTok/LinkedIn ads, plus evaluates ad-to-landing alignment. Trigger during MZM Phase 2 or whenever the user asks whether local businesses are running paid ads or losing out on paid acquisition, even without naming MZM.
compatibility: Tool-agnostic (Tier 1 Meta Ad Library API / Google Ads Transparency, Tier 2 SerpAPI wired; Apify reserved, Tier 3 public web search & site ad-pixel detection fallback). Powered by mzm-mcp tool mzm_audit_paid_signals when connected.
---

# MZM 08 — Paid Media Detection Audit

Identify which local businesses are actively buying traffic, which ones rely purely on organic discovery, and whether active advertisers are wasting budget on weak messaging or mismatched landing pages. Leave organic social cadence to `mzm-06-social-presence` and deep website performance/UX to `mzm-03-web-conversion-audit`.

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` before delegating.

- **Coordinator subagent:** `paid-media-coordinator`
  - **Input:** `businesses_base.json` (`business_id`, `name`, `website_url`, `primary_category`, `zone_id`, `country_code`, `locale`), plus optional `web_audit.json` to reuse `ad_tags_detected`.
  - **Output:** `paid_media_audit.json` conforming to `references/output-schema.json`.

### Sub-subagent units

1. **`meta-social-ads-detector` (8.1)** — Checks Meta Ad Library (and TikTok/LinkedIn ad libraries where relevant) for active ads, count, run duration, formats, and Meta Pixel / TikTok Pixel signals on the website.
2. **`google-search-lsa-detector` (8.2)** — Checks Google Ads Transparency Center, live SERP sponsored placements for core local keywords, Local Services Ads (where supported by country), and Google Ads tag (`AW-` / `gtag` / GTM) presence on the site.
3. **`ad-message-landing-evaluator` (8.3)** — Evaluates observed ad hooks, CTAs, offer specificity, and destination URL match (homepage vs. dedicated conversion landing page), computes the 0–100 paid readiness/execution score, and tags active vs. untapped ad opportunities.

## Workflow

1. Run 8.1 and 8.2 in parallel for every business. Note clearly that tag/pixel presence implies *capability/history*, not guaranteed *current spend*.
2. Pass detected ads (if any) into 8.3 to assess message-to-landing alignment. If zero active ads are found after checking public transparency sources, set `status: "ok"` with `signals.has_active_ads: false` (or `status: "partial"` if transparency libraries were unreachable). For unverified OSM-only records lacking a website (`missing_from_osm_only: true`) when no ad library is checked, emit `status: "unavailable"` with `score: null` so they are never scored as zero.
3. Validate `paid_media_audit.json` against `references/output-schema.json`.

## Output contract

Emit `paid_media_audit.json` (`module_id: "mzm-08-paid-media-detection"`, `schema_version: "1.0"`). Summarize findings in Spanish when reporting directly to the user.

## Evaluation

Use `evals/evals.json` to test active-advertiser landing mismatch, pixel-without-ads signals, and no-paid-ads opportunity detection.
