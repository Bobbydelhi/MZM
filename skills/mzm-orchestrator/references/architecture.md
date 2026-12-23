# MZM Architecture — 12 Sub-Skills × 3 Sub-Subagents (36 Operational Units)

## Execution Phases

MZM executes in four structured phases over any user-specified geographic zone (`neighborhood`, `city`, `region`, or `country`).

```text
Phase 1 (Sequential Gate)
  └── mzm-01-maps-zone-discovery  ──► businesses_base.json (+ raw_places.jsonl, discarded.json)

Phase 2 (Parallel Fan-Out)
  ├── mzm-02-gbp-audit            ──► gbp_audit.json
  ├── mzm-03-web-conversion-audit ──► web_audit.json
  ├── mzm-04-local-seo-audit      ──► seo_local_audit.json
  ├── mzm-05-reputation-reviews   ──► reputation_audit.json
  ├── mzm-06-social-presence      ──► social_audit.json
  ├── mzm-07-visual-content-audit ──► visual_audit.json
  └── mzm-08-paid-media-detection ──► paid_media_audit.json

Phase 3 (Cross-Signal Analysis — Parallelizable after Phase 2)
  ├── mzm-09-lead-funnel-followup        ──► funnel_audit.json
  ├── mzm-10-ai-automation-opportunities ──► automation_audit.json
  └── mzm-11-zone-competitive-benchmark  ──► competitor_benchmark.json

Phase 4 (Synthesis & Prioritization)
  └── mzm-12-diagnosis-offer-scoring ──► opportunities.json
                                     ──► mzm_report_es.md (via report-template.md)
                                     ──► prospects.csv    (via scripts/export_csv.py)
```

## Non-Overlap Boundary Rules

Assign exactly one owner to each signal to prevent conflicting scores or duplicated tool calls:

- **Discovery vs. Audit:** `mzm-01` captures baseline identity, location, categories, status, and initial metadata only. It does **not** score GBP completeness, review sentiment, or website quality.
- **GBP vs. Reviews vs. Visual:** `mzm-02` audits the Google Business Profile listing (categories, attributes, hours, services, posts, Q&A). `mzm-05` audits reviews, ratings, recency, sentiment, and owner responses. `mzm-07` audits photo/video quality and visual branding across GBP, website, and social profiles.
- **Web vs. Local SEO vs. Funnel:** `mzm-03` evaluates website availability, technical performance, mobile UX, and conversion elements. `mzm-04` evaluates organic local rankings, target keywords, NAP consistency, and directory citations. `mzm-09` evaluates the end-to-end contact/lead journey, booking tools, CRM/tracking signals, and follow-up friction.
- **Social vs. Paid:** `mzm-06` evaluates organic social presence and cadence. `mzm-08` detects active/historical paid advertising in Google Ads, Local Services Ads, Meta Ad Library, and other paid networks.
- **Operations vs. Automation:** `mzm-09` diagnoses lead capture and follow-up gaps. `mzm-10` identifies repetitive business workflows suitable for AI agents, WhatsApp automation, booking flows, and reminders.
- **Facts vs. Benchmark vs. Commercial Priority:** `mzm-01` through `mzm-10` report factual findings per business. `mzm-11` compares each business against real local leaders in the same zone and category. `mzm-12` is the sole module responsible for opportunity scoring, bottleneck ranking, and digital service recommendations.

## Exhaustive (`deep`) vs. `/quick` Execution Modes

- **Default (`deep`):** Always run exhaustive mode unless the user explicitly passes `/quick`. Subdivide large zones into overlapping grid cells, paginate every available result source, extract all publicly available business fields (secondary categories, attributes, social links, WhatsApp, emails published on business sites, booking links, review samples, ad checks, competitor benchmarks), and audit every deduplicated operational business.
- **`/quick` override:** Triggered only when the user explicitly requests `/quick`. Uses coarse grid sampling (typically top 15–25 businesses per main query) and abbreviated evidence depth while preserving the exact same JSON schemas and `business_id` integrity.

## Tool-Agnostic Connector Priority Matrix

Every sub-skill probes available capabilities at runtime and picks the highest-fidelity available tier, logging the exact `source` used per field:

| Tier | Connector Examples | When to Use |
|---|---|---|
| 1 — Direct API / MCP | Google Places API, PageSpeed Insights API, Meta Ad Library API, `@bobbydelhi/mzm` MCP (`mzm-mcp`, 20 tools) | Available in environment with valid config/credentials |
| 2 — Specialized Scraper / Search Connector | SerpAPI (wired in `mzm-mcp`); Apify/DataForSEO reserved for future connectors | Available via MCP, CLI, or configured API |
| 3 — Public Fallback | OpenStreetMap Nominatim + Overpass API + SSRF-safe HTTP/HTML/ad-pixel crawler, or built-in web search/browser | Always available fallback when Tier 1 & Tier 2 are absent |

*(Note: `mzm-08-paid-media-detection` can run after `mzm-03` to reuse `ad_tags_detected` without double-fetching each website.)*

If a source is unavailable, blocked, or rate-limited, record `status: "unavailable"` or `status: "blocked"` with `score: null` and the reason, then fall back to the next tier. Do not fabricate or guess missing values. Note explicitly in the Spanish executive report whenever a finding relied on fallback coverage.
