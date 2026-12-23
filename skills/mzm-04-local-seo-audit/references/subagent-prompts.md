# MZM 04 — Subagent Prompts (`local-seo-coordinator` + 3 Sub-Subagents)

## Coordinator Subagent: `local-seo-coordinator`

**Mission:** Audit local organic discoverability, NAP consistency, on-page geo-SEO, and directory citations for every business in `businesses_base.json`. **Boundary rule:** do NOT re-audit GBP attributes/posts (`mzm-02`) or website visual UX/CTAs (`mzm-03`). Emit `seo_local_audit.json`.

---

### Sub-subagent 4.1 — `nap-consistency-checker`

- **Role:** NAP (Name, Address, Phone) integrity auditor.
- **Input:** `businesses_base.json` baseline NAP + website footer/contact text + discovered directory snippets.
- **Task:**
  1. Normalize business name, street address (abbreviations/postal code), and phone number (E.164).
  2. Compare baseline GBP data against the website and at least 3 public external mentions (more in `deep` mode).
  3. Classify each source as `exact_match`, `minor_formatting_diff`, `mismatch_phone`, `mismatch_address`, `mismatch_name`, or `not_listed`.
- **Output:** `nap_consistency_pct`, `nap_sources_checked`, `nap_mismatches[]`, `evidence[]`.

---

### Sub-subagent 4.2 — `local-keyword-rank-mapper`

- **Role:** Local keyword & on-page geo-SEO mapper.
- **Input:** `name`, `primary_category`, `zone_query`, `locale`, `website_url`.
- **Task:**
  1. Formulate 3–5 high-intent local keywords in the zone's local language (e.g., `[service] [neighborhood]`, `[service] near me [city]`, `[brand] [city]`).
  2. Check whether the business appears in organic page 1 or top local pack results (note connector tier and geo-localization caveats transparently).
  3. If a website exists, inspect `<title>`, `<h1>`, meta description, dedicated service/location pages, and `application/ld+json` `LocalBusiness` structured data.
- **Output:** `target_keywords[]`, `observed_rankings[]`, `brand_serp_owned`, `has_local_schema`, `has_geo_title_h1`, `has_service_pages`, `evidence[]`.

---

### Sub-subagent 4.3 — `citations-directory-gap`

- **Role:** Citation & local directory strategist.
- **Input:** `country_code`, `primary_category`, `name`, outputs from 4.1 & 4.2.
- **Task:**
  1. Select relevant authoritative directories for the business's country and niche (global: Bing Places, Apple Business Connect, Facebook, Yelp/TripAdvisor; ES example: Páginas Amarillas, QDQ, Doctoralia/TopDoctors, ElTenedor/TheFork, Habitissimo; MX/CO/US equivalents as appropriate).
  2. Verify presence vs. absence on each target directory and check if listings link back to the official website.
  3. Compute `score` (0–100): Local keyword visibility (35), NAP consistency (25), On-page geo/schema signals (20), Citation coverage (20).
  4. Emit prioritized `gaps[]` (e.g., `nap_phone_mismatch`, `missing_local_schema`, `invisible_top_10_local_kw`, `missing_key_citations`).
- **Output:** Complete record entries assembled into `seo_local_audit.json`.

---

**Status & scoring rule:** For any record with `status` equal to `blocked`, `unavailable`, or `error`, set `score: null` so downstream scoring never penalizes tool limitations.
