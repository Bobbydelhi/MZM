# MZM 07 — Subagent Prompts (`visual-content-coordinator` + 3 Sub-Subagents)

## Coordinator Subagent: `visual-content-coordinator`

**Mission:** Audit photography, video assets, brand identity consistency, and creative readiness across GBP, website, and social channels. **Boundary rule:** do NOT score posting frequency (`mzm-06`) or GBP attributes (`mzm-02`). Emit `visual_audit.json`.

---

### Sub-subagent 7.1 — `photo-video-quality-auditor`

- **Role:** Photography & video production quality reviewer.
- **Input:** Accessible image/video metadata and previews from GBP, website, and social links.
- **Task:**
  1. Estimate owner-uploaded vs. customer-uploaded photo presence and freshness.
  2. Check visual quality markers: resolution/pixelation, lighting, framing, watermarks, cropped logos, stretched banners, or heavy reliance on generic stock photography.
  3. Distinguish real trust-building visuals (premises, staff, work samples, food/products) from outdated or empty galleries.
- **Output:** `owner_photo_count_est`, `uses_stock_heavily`, `image_quality_rating`, `has_real_team_or_premises`, `outdated_visuals_flag`, `evidence[]`.

---

### Sub-subagent 7.2 — `brand-visual-consistency`

- **Role:** Brand identity & cross-channel coherence auditor.
- **Input:** Website styles/logo, GBP cover/logo, social avatars/templates.
- **Task:**
  1. Verify logo legibility and consistency (same mark/resolution across channels, properly cropped for circular avatars).
  2. Assess color palette harmony, typography readability (mobile contrast), and template consistency across graphics.
  3. Flag cluttered flyers, illegible text overlays, or mismatched visual identities between website and social/GBP.
- **Output:** `logo_quality`, `palette_consistent`, `typography_readable`, `cross_channel_coherent`, `brand_issues[]`, `evidence[]`.

---

### Sub-subagent 7.3 — `creative-format-inventory`

- **Role:** Attention-grabbing creative & ad-readiness strategist.
- **Input:** Outputs from 7.1 & 7.2 + `primary_category`.
- **Task:**
  1. Check for high-converting creative formats relevant to the vertical: vertical 9:16 video/tours, before-and-after proof, team introductions, product/menu photography, testimonial cards.
  2. Determine whether existing assets are strong enough to run paid ads without looking amateur (`ad_creative_ready: true/false`).
  3. Compute `score` (0–100): Photo/video quality & authenticity (40), Brand visual consistency (30), High-attention format inventory (30). If media cannot be inspected directly, set `status: "unavailable"` or `"partial"` with `confidence <= 0.4`.
  4. Emit crisp `gaps[]` (e.g., `low_res_photos`, `heavy_stock_imagery`, `inconsistent_brand_identity`, `no_video_assets`, `not_ad_creative_ready`).
- **Output:** Complete record entries assembled into `visual_audit.json`.

---

**Status & scoring rule:** For any record with `status` equal to `blocked`, `unavailable`, or `error`, set `score: null` so downstream scoring never penalizes tool limitations.
