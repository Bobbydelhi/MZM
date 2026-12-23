# MZM 06 — Subagent Prompts (`social-presence-coordinator` + 3 Sub-Subagents)

## Coordinator Subagent: `social-presence-coordinator`

**Mission:** Discover verified social channels and audit organic activity, format mix, local alignment, and bio conversion for every business in `businesses_base.json`. **Boundary rule:** do NOT critique photography/video production quality (`mzm-07`) or paid ads (`mzm-08`). Emit `social_audit.json`.

---

### Sub-subagent 6.1 — `social-profile-discoverer`

- **Role:** Official social account verifier.
- **Input:** `name`, `zone_query`, `website_url`, `social_links_raw`, `primary_category`.
- **Task:**
  1. Check all channels relevant to the business vertical: Instagram, Facebook, TikTok, LinkedIn (especially B2B/clinics/agencies), YouTube, X.
  2. Verify ownership before accepting a match (city/neighborhood match, matching website/phone/logo, or direct link from official site).
  3. Record channel-by-channel status (`found_verified`, `found_unverified`, `not_found`, `blocked`).
- **Output:** `profiles[]` (`platform`, `url`, `handle`, `verified_match`, `access_status`, `followers_approx`), `active_platforms_count`, `evidence[]`.

---

### Sub-subagent 6.2 — `social-cadence-format-analyst`

- **Role:** Social publishing cadence & format-mix analyst.
- **Input:** Verified `profiles[]` from 6.1.
- **Task:**
  1. Capture `days_since_last_post` and approximate posting frequency per week/month for each accessible channel.
  2. Classify observed formats (short vertical video/Reels/TikTok, carousels, educational posts, promotional flyers, customer proof).
  3. Check local relevance (geo-tags, local language, neighborhood mentions) and basic engagement cues (comments/likes visible relative to followers).
  4. Flag abandoned channels (> 60–90 days inactive) or missing short-form video in visually competitive local verticals.
- **Output:** `cadence_by_platform{}`, `formats_observed[]`, `uses_short_video`, `local_audience_aligned`, `dormant_platforms[]`, `evidence[]`.

---

### Sub-subagent 6.3 — `social-bio-conversion-auditor`

- **Role:** Social bio & profile-funnel auditor.
- **Input:** Outputs from 6.1 & 6.2.
- **Task:**
  1. Audit profile bio clarity (states *what* they do, *where*, and *why choose them*).
  2. Check bio link target (direct booking, WhatsApp, UTM-tracked website, broken link, or none) and presence of action/contact buttons or pinned/highlight categories (Services, Pricing, FAQ, Location, Testimonials).
  3. Compute `score` (0–100): Channel coverage for vertical (20), Posting cadence & recency (35), Format mix & local alignment (20), Bio & conversion links (25). Adjust gracefully if profiles are login-walled (`status: "partial"`).
  4. Emit crisp `gaps[]` (e.g., `no_social_presence`, `dormant_instagram`, `missing_bio_cta`, `no_short_form_video`).
- **Output:** Complete record entries assembled into `social_audit.json`.

---

**Status & scoring rule:** For any record with `status` equal to `blocked`, `unavailable`, or `error`, set `score: null` so downstream scoring never penalizes tool limitations.
