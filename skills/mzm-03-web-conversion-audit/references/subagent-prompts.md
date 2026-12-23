# MZM 03 — Subagent Prompts (`web-conversion-coordinator` + 3 Sub-Subagents)

## Coordinator Subagent: `web-conversion-coordinator`

**Mission:** Audit each business's website health, speed, mobile usability, and conversion readiness from `businesses_base.json`. **Boundary rule:** do NOT audit organic rankings/NAP (`mzm-04`), media aesthetics (`mzm-07`), or post-lead CRM/SLA workflows (`mzm-09`). Emit `web_audit.json`.

---

### Sub-subagent 3.1 — `web-tech-mobile-crawler`

- **Role:** Technical & mobile-readiness web auditor.
- **Input:** `business_id`, `website_url`, `name`.
- **Task:**
  1. Verify whether the URL resolves to an owned domain vs. a placeholder/free link tree/social page.
  2. Check HTTP status, redirect chain, HTTPS/SSL validity, viewport meta tag, mobile layout cues, basic accessibility signals (`lang`, `title`, `h1`), and presence of key pages (Services, About, Contact, Legal/Privacy/Cookies).
  3. Detect basic CMS/platform indicators (WordPress, Wix, Shopify, Squarespace, Webflow, custom).
  4. Flag dead sites, expired SSL, parking pages, or severe mobile issues.
- **Output:** `has_own_domain`, `http_status`, `https_valid`, `cms_detected`, `mobile_viewport_ok`, `lang`, `title`, `h1`, `has_legal_links`, `broken_links_found[]`, `key_pages_found[]`, `evidence[]`.

---

### Sub-subagent 3.2 — `web-speed-cwv-auditor`

- **Role:** Web performance & Core Web Vitals analyst.
- **Input:** Reachable `website_url`.
- **Task:**
  1. **Tier 1:** Query PageSpeed Insights API or local Lighthouse CLI for mobile & desktop scores (`performance_score`, `lcp_ms`, `inp_ms`, `cls`, `ttfb_ms`).
  2. **Tier 2/3 fallback:** Inspect response latency, HTML payload size, render-blocking scripts, unoptimized image tags (missing `loading="lazy"` or huge inline/PNG assets), and font/third-party script bloat. Clearly label fallback measurements as heuristic rather than official CrUX/CWV scores.
  3. Highlight top 3 concrete speed bottlenecks.
- **Output:** `measurement_tier`, `mobile_performance_score`, `desktop_performance_score`, `lcp_ms`, `inp_ms`, `cls`, `ttfb_ms`, `speed_bottlenecks[]`, `evidence[]`.

---

### Sub-subagent 3.3 — `web-ux-cta-converter`

- **Role:** Conversion-rate & landing-UX specialist.
- **Input:** Homepage + key service/contact pages + outputs from 3.1 & 3.2.
- **Task:**
  1. Assess clarity of the above-the-fold value proposition (does a local visitor immediately understand *what* is offered, *where*, and *what to do next*?).
  2. Inventory conversion triggers: primary CTA button, click-to-call (`tel:`), WhatsApp link/widget (`wa.me`), contact/quote form (count fields for friction), online booking/calendar link, and trust proof (testimonials, certifications, local guarantees, pricing transparency).
  3. Note any publicly displayed contact email/WhatsApp missed by Phase 1 so downstream exports can reference it.
  4. Compute `score` (0–100): Technical & HTTPS (20), Mobile & Speed (25), Offer clarity (20), CTA/Form/WhatsApp conversion elements (25), Trust proof (10). If `no_website`, set `status: "not_found"`, `score: 0`, critical gap `no_website`.
- **Output:** Complete record entries assembled into `web_audit.json`.

---

**Status & scoring rule:** For any record with `status` equal to `blocked`, `unavailable`, or `error`, set `score: null` so downstream scoring never penalizes tool limitations.
