---
name: mzm-04-local-seo-audit
description: Audits local organic search visibility, NAP (Name, Address, Phone) consistency, local service keyword rankings, on-page local SEO signals, and directory citation gaps for businesses in any geographic area. Trigger during MZM Phase 2 or whenever the user asks to analyze local SEO, local rankings, citations, or NAP consistency, even without naming MZM.
compatibility: Tool-agnostic (Tier 1 Google Search / Maps MCP or SEO APIs, Tier 2 SerpAPI / DataForSEO / Apify, Tier 3 public web search queries).
---

# MZM 04 — Local SEO & Organic Visibility Audit

Measure how easily nearby customers find each business organically for high-intent local queries, verify Name/Address/Phone (NAP) consistency, and detect citation gaps across relevant local directories. Leave GBP listing field checks to `mzm-02-gbp-audit` and website UX/conversion to `mzm-03-web-conversion-audit`.

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` before delegating.

- **Coordinator subagent:** `local-seo-coordinator`
  - **Input:** `businesses_base.json` (`business_id`, `name`, `address`, `phone_e164`, `website_url`, `primary_category`, `country_code`, `locale`, `zone_id`).
  - **Output:** `seo_local_audit.json` conforming to `references/output-schema.json`.

### Sub-subagent units

1. **`nap-consistency-checker` (4.1)** — Compares Name, Address, and Phone across GBP, website footer/contact page, and major directories to detect mismatches that erode local ranking trust.
2. **`local-keyword-rank-mapper` (4.2)** — Tests local-intent search terms (`<service> in <neighborhood/city>`) in the zone's local language to check organic/Map Pack visibility, title/H1 geo-targeting, and LocalBusiness schema presence.
3. **`citations-directory-gap` (4.3)** — Checks presence on country- and vertical-relevant directories (e.g., Páginas Amarillas/Doctoralia in ES, Yelp/Apple Maps/Bing Places/TripAdvisor globally), computes the 0–100 local SEO score, and lists priority gaps.

## Workflow

1. Read `businesses_base.json` and build country-appropriate directory lists for `country_code` and `primary_category`.
2. Run 4.1, 4.2, and 4.3 using the highest available connector tier (always labeling search-engine sample checks accurately).
3. Record exact conflicting NAP variants as evidence whenever inconsistencies appear.
4. Validate `seo_local_audit.json` against `references/output-schema.json`.

## Output contract

Emit `seo_local_audit.json` (`module_id: "mzm-04-local-seo-audit"`, `schema_version: "1.0"`). Summarize findings in Spanish when reporting directly to the user.

## Evaluation

Use `evals/evals.json` to test NAP mismatch detection, non-Spanish local queries, and citation gap reporting.
