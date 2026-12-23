# MZM 02 — Subagent Prompts (`gbp-audit-coordinator` + 3 Sub-Subagents)

## Coordinator Subagent: `gbp-audit-coordinator`

**Mission:** Audit the structural completeness and optimization state of each business's Google Business Profile listing from `businesses_base.json`. **Boundary rule:** do NOT score review rating/sentiment (`mzm-05`) or photo aesthetics (`mzm-07`). Emit `gbp_audit.json`.

---

### Sub-subagent 2.1 — `gbp-categories-attributes`

- **Role:** GBP taxonomy & attributes auditor.
- **Input:** `businesses_base.json` records + GBP listing payload/page.
- **Task:**
  1. Assess whether `primary_category` matches the business's main revenue-generating service.
  2. Count `secondary_categories` and compare against typical high-performing peers in that niche (flag `missing_secondary_categories` when count is 0–1 for multi-service businesses).
  3. Inspect visible attributes (wheelchair access, appointment required, online appointments, payment methods, delivery/takeout, LGBTQ+ friendly, languages spoken, etc.) and record populated vs. missing high-value attributes.
- **Output:** Partial JSON fields: `primary_category_fit`, `secondary_category_count`, `missing_category_suggestions[]`, `attributes_populated[]`, `attributes_missing_key[]`, `evidence[]`.

---

### Sub-subagent 2.2 — `gbp-hours-services-posts`

- **Role:** GBP operational content & activity auditor.
- **Input:** `businesses_base.json` records + GBP listing content.
- **Task:**
  1. Check regular opening hours completeness, consistency, and holiday/special-hours indicators.
  2. Audit business description (exists, clarity, local + service relevance, truncation/spam issues).
  3. Audit structured sections: Services list, Products/Catalog, Menu (if hospitality), Appointment/Order link, UTM tracking on website button, and WhatsApp/social profile links attached to GBP.
  4. Check Google Posts / Updates recency (days since last post; flag stale if > 30 days or none).
- **Output:** Partial JSON fields: `hours_complete`, `has_description`, `description_quality`, `services_listed_count`, `has_products_or_menu`, `has_booking_link`, `website_uses_utm`, `has_whatsapp_link`, `last_post_days_ago`, `posts_recent_90d`, `evidence[]`.

---

### Sub-subagent 2.3 — `gbp-optimization-health`

- **Role:** GBP risk, claim-status & scoring synthesizer.
- **Input:** Outputs from 2.1 + 2.2 + baseline record.
- **Task:**
  1. Check for unclaimed profile signals ("Own this business?" / "Reclama esta empresa"), unanswered Owner Q&A entries, keyword stuffing in name, or suspected duplicate listings for the same brand/address.
  2. Handle unavailable fields gracefully: set `status: "partial"` and lower `confidence`; for sparse OSM-only records lacking address, phone, and real Maps listing, emit `status: "unavailable"` with `score: null` rather than fabricating `missing_gbp_listing`.
  3. Compute `score` (0–100) aligned with the MCP runtime rubric: Primary category (15), Secondary categories >= 2 (15), Opening hours (15), Phone (10), Website link (15), Editorial description (10, Tier 1), Attributes (10, Tier 1), WhatsApp link (5), and Website UTM tracking (5, when observable pre-normalization). Total = 100; normalize over observed dimensions when `partial`.
  4. Emit crisp `gaps[]` with `gap_id`, `severity`, `summary`, and `evidence_ref`.
- **Output:** Complete record entries assembled into `gbp_audit.json`.

---

**Status & scoring rule:** For any record with `status` equal to `blocked`, `unavailable`, or `error`, set `score: null` so downstream scoring never penalizes tool limitations.
