---
name: mzm-03-web-conversion-audit
description: Audits local business websites for technical availability, SSL, mobile responsiveness, loading speed/Core Web Vitals, value proposition clarity, CTAs, forms, and WhatsApp/booking conversion elements. Trigger during MZM Phase 2 or whenever the user asks to evaluate website quality or conversion readiness for businesses in a geographic zone, even without naming MZM.
compatibility: Tool-agnostic (Tier 1 PageSpeed Insights API / Lighthouse CLI, Tier 2 headless browser/scraper, Tier 3 public HTTP fetch and browser inspection). Powered by mzm-mcp tool mzm_audit_website when connected.
---

# MZM 03 — Website & Conversion Audit

Determine whether each business owns a working, fast, mobile-ready website that turns visitors into calls, messages, or bookings. Leave organic rankings/NAP/citations to `mzm-04-local-seo-audit`, visual photography aesthetics to `mzm-07-visual-content-audit`, and end-to-end CRM/follow-up diagnosis to `mzm-09-lead-funnel-followup`.

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` before delegating.

- **Coordinator subagent:** `web-conversion-coordinator`
  - **Input:** `businesses_base.json` (`business_id`, `website_url`, `name`, `primary_category`, `locale`).
  - **Output:** `web_audit.json` conforming to `references/output-schema.json`.

### Sub-subagent units

1. **`web-tech-mobile-crawler` (3.1)** — Checks HTTP status, SSL/HTTPS, domain health (social-only vs. own domain, parked/placeholder stubs via `is_parked_or_placeholder` / `parked_or_placeholder_site`), CMS/stack hints, broken nav links, viewport/mobile responsiveness, and legal/privacy page basics.
2. **`web-speed-cwv-auditor` (3.2)** — Measures mobile/desktop performance via PageSpeed Insights API / Lighthouse when available, or infers weight/render blockers via HTML/asset fallback inspection.
3. **`web-ux-cta-converter` (3.3)** — Evaluates headline/value-proposition clarity, above-the-fold CTA, click-to-call, WhatsApp button, lead forms (excluding search/cart/checkout/login/comment/newsletter forms; flags friction when `firstFormFields > 5`), booking engines (incl. Calendly, Doctoralia, Treatwell, TheFork, CoverManager, Mirai, Roiback, ParatyTech, SynXis, Cloudbeds, SiteMinder, Availpro, Makro.rest, Dish.co, Zenchef, Reservatio, Booking.com), trust elements, and computes the 0–100 web conversion score.

## Workflow

1. Read `businesses_base.json`. If `website_url` is missing (or only points to a social link), actively double-check via web search once; if truly absent, emit `status: "not_found"`, `score: 0`, and gap `no_website` (`critical` when verified; `high` with `confidence: 0.6` and `missing_from_osm_only: true` for OSM-only records).
2. Run 3.1 and 3.2 in parallel on every accessible site, then pass findings to 3.3 for conversion evaluation and final scoring.
3. Do not treat WAF/bot blocks (`403`/CAPTCHA) as broken websites — mark `status: "blocked"` (or `"unavailable"`/`"error"`) and `score: null`.
4. Validate `web_audit.json` against `references/output-schema.json`.

## Output contract

Emit `web_audit.json` (`module_id: "mzm-03-web-conversion-audit"`, `schema_version: "1.0"`). Summarize findings in Spanish when reporting directly to the user.

## Evaluation

Use `evals/evals.json` to test no-website businesses, slow mobile pages, and WAF-blocked edge cases.
