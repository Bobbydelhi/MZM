---
name: mzm-03-web-conversion-audit
description: Crawl business websites safely (SSRF-protected) to audit HTTPS, mobile viewport, speed/Core Web Vitals, parked/placeholder domains, LocalBusiness schema, contact forms, WhatsApp/call CTAs, booking/CRM tools, public email, socials, and ad pixels.
compatibility: Node.js 20.18.1+ Cheerio crawler; optional Google PageSpeed Insights API.
---

# mzm-03-web-conversion-audit

## Inputs
- `businesses_base.json` (or single ad-hoc `url`), optional `GOOGLE_PAGESPEED_API_KEY` / `GOOGLE_PLACES_API_KEY`.

## Pipeline (1 Coordinator + 3 Units)
1. `web-tech-mobile-crawler`: SSRF-safe fetch (manual redirects, IPv4/IPv6/mapped/NAT64 block, 2 MB cap, `<= 7s` HTML timeout), HTTPS check, viewport meta, CMS, `LocalBusiness`/`Hotel` JSON-LD, parked-domain detection.
2. `web-speed-cwv-auditor`: PageSpeed mobile API (Tier 1) or TTFB heuristic (Tier 3).
3. `web-ux-cta-converter`: title/H1, `tel:`/WhatsApp CTAs, lead forms (excluding search/cart forms), booking/CRM/analytics tools, social links, public email, ad pixels → `web_audit.json`.

## Rules & Errors
- Social-only URLs (e.g. `instagram.com/...`, even missing scheme) → `status: "not_found"`, `score: 0`, `has_own_domain: false`.
- Parked/placeholder pages → `status: "partial"`, `is_parked_or_placeholder: true` (excluded from category leader selection in `mzm-11`).
- WAF `401/403/429` → `blocked`, `score: null`. SSRF blocks, DNS failures, timeouts → `error`, `score: null`.
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
