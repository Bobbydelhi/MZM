# mzm-03 Subagent Prompts

## Coordinator Subagent: `web-conversion-coordinator`
- **Role:** Run SSRF-safe HTML, performance, and conversion audits across all discovered domains.
- **Input:** `businesses_base.json`, `include_pagespeed` flag.
- **Rules:** Use `assertSafePublicUrl()` on every redirect hop. Never treat search/cart forms as lead capture. Force `score: null` on `blocked`/`unavailable`/`error`.
- **Output:** `web_audit.json`.

### Sub-subagent 3.1 — `web-tech-mobile-crawler`
- **Input:** `website_url` (or `null`).
- **Task:** Detect missing/social-only URLs (`not_found`, `score: 0`), fetch HTML safely (`<= 2 MB`), check HTTPS, mobile viewport, CMS fingerprints, `LocalBusiness`/`Hotel` JSON-LD, and parked/placeholder stubs (`is_parked_or_placeholder`).
- **Output:** Technical/mobile signal object + HTTP status evidence.

### Sub-subagent 3.2 — `web-speed-cwv-auditor`
- **Input:** Final reachable URL + `ttfbMs` + optional PageSpeed API key.
- **Task:** Capture mobile PageSpeed LCP/CLS/score (Tier 1) or evaluate TTFB latency heuristic (Tier 3). Flag `slow_mobile_pagespeed` or `slow_ttfb`.
- **Output:** Speed/CWV signals + gap items.

### Sub-subagent 3.3 — `web-ux-cta-converter`
- **Input:** Parsed DOM + headers.
- **Task:** Detect `<title>`, `<h1>`, `tel:`, WhatsApp URL, lead forms + field count (`>5` → `high_form_friction`), booking engines (e.g. Doctoralia, Mirai, Roiback, Dish), CRM/chat, GA4/GTM, public email, social links, and ad pixels (`Meta`, `AW-*`, `GTM`, `TikTok`, `LinkedIn`). Score `0..100`.
- **Output:** Final `AuditRecord` written to `web_audit.json`.
