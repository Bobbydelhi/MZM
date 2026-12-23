# MZM Practical Digital Service Catalog

Use this catalog in `mzm-12-diagnosis-offer-scoring` to map verified audit gaps to concrete local-business digital services. **Always prioritize the service that removes the business's biggest bottleneck** rather than selling a generic bundle.

## Service Pillars

| `service_id` | Service (ES name) | Primary Trigger Gaps (from modules) | Typical Bottleneck Solved | Expected Priority Rule |
|---|---|---|---|---|
| `gbp_local_seo` | Optimización de Google Maps y SEO Local | `mzm-02` (incomplete GBP, missing categories/hours/services/posts), `mzm-04` (weak local pack visibility, NAP inconsistencies, missing citations) | Business is invisible when nearby customers search on Maps/Google | Promote first when business has physical location and weak discovery |
| `lead_web_conversion` | Creación o Mejora de Web con Captura de Leads | `mzm-03` (no website, broken mobile UX, slow speed, no clear offer/CTA), `mzm-09` (high contact friction, no form/booking) | Interested visitors leave without calling, booking, or messaging | Promote first when traffic/reputation exists but site leaks leads |
| `reputation_reviews` | Gestión de Reseñas y Reputación | `mzm-05` (low review count vs. zone leaders, rating < 4.2, stale reviews, unanswered negative/positive reviews) | Low trust hurts both Map Pack rankings and conversion rate | Promote first when rating or trust deficit blocks conversions |
| `paid_ads` | Campañas de Publicidad Digital (Google Ads / Meta Ads) | `mzm-08` (no active paid acquisition, weak landing alignment, competitor ad dominance in `mzm-11`) | Business has decent offer/conversion basics but lacks predictable demand volume | Only recommend as #1 when `mzm-03` + `mzm-05` are strong enough not to waste ad spend |
| `social_content` | Contenido Visual y Gestión de Redes Sociales | `mzm-06` (inactive or misaligned social channels, low frequency), `mzm-07` (poor photo/video quality, weak visual identity) | Brand looks outdated or inactive compared with local competitors | Promote first for visually driven verticals (clinics, restaurants, beauty, fitness, retail) |
| `ai_whatsapp_automation` | Automatización, Agentes IA y WhatsApp | `mzm-09` (slow/manual follow-up, no CRM, lost leads after hours), `mzm-10` (repetitive FAQs, manual quotes/appointments/reminders) | Leads arrive but owner/staff cannot answer, qualify, book, or follow up quickly | Promote first when demand & reputation exist and operational friction leaks revenue |

## Bottleneck Selection Hierarchy

Apply this diagnostic order before selecting `primary_service_id`:

1. **No trust / broken reputation** (`mzm-05` critical gap) → fix `reputation_reviews` (or pair with `gbp_local_seo`).
2. **No discoverability** (invisible on Maps/local search in `mzm-02` + `mzm-04`) → fix `gbp_local_seo`.
3. **Leaky bucket** (no website, dead links, poor mobile UX, missing CTAs in `mzm-03` + `mzm-09`) → fix `lead_web_conversion`.
4. **Manual response bottleneck** (good demand/visibility but repetitive bookings/quotes/FAQs or no WhatsApp/CRM in `mzm-09` + `mzm-10`) → fix `ai_whatsapp_automation`.
5. **Weak visual differentiation** (competitive category where peers outperform in content/assets in `mzm-06` + `mzm-07` + `mzm-11`) → fix `social_content`.
6. **Ready to scale** (solid foundations across `02–05` and `09`, competitors winning via paid traffic in `mzm-08` + `mzm-11`) → deploy `paid_ads`.

## Packaging Rule

- Emit **1 primary service** (the #1 bottleneck remover).
- Emit **up to 2 secondary services** (natural phase-2 upsells after bottleneck #1 is solved).
- Emit **1 concrete quick win** that proves value in < 7 days (useful as the outreach hook).
- Do not recommend `paid_ads` as `primary_service_id` to a business with `status: "not_found"` website or critical `mzm-05` reputation risk unless paired with a mandatory landing/conversion prerequisite.
