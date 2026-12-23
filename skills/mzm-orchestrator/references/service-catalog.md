# MZM Multi-Niche Service Catalog

Objective audits (`mzm-02`..`mzm-08`) always collect neutral facts. Commercial framing (`mzm-09`..`mzm-12`) aligns offers, `quick_win`, and outreach to the user's `<niche>` (`tech`, `non_tech`, or `general`).

## Core Service IDs (Backward-Compatible Taxonomy)
| `service_id` | Typical `tech` Offers | Typical `non_tech` Offers |
|---|---|---|
| `reputation_reviews` | Automated post-visit review software | NFC review cards, QR countertop stands, review coaching |
| `gbp_local_seo` | Local schema / tracking integrations | Google Maps optimization, local marketing, citations |
| `lead_web_conversion` | Websites, landing pages, apps, ecommerce | Conversion copy, menu/offer redesign, booking setup |
| `ai_whatsapp_automation` | AI agents, WhatsApp bots, CRM, workflows | Ops consulting, front-desk scripts, missed-call playbooks |
| `social_content` | Automated content pipelines | Photo/video shoots, reels, venue branding, local SMM |
| `paid_ads` | Server-side conversion tracking | Meta/Google local ads, launch promos, print + QR funnels |

## Bottleneck Priority Hierarchy
1. **Broken trust / low reviews** (`reputation_reviews`, base weight 95; +10 when `<niche>` targets reviews/NFC).
2. **Invisible locally** (`gbp_local_seo`, base weight 94 missing / 84 weak).
3. **No website or leaky page** (`lead_web_conversion`, base weight 92 missing / 82 weak).
4. **Manual response / operational friction** (`ai_whatsapp_automation`, base weight 89 verified pain / 74 manual).
5. **Weak creative / dormant social** (`social_content`, base weight 64; elevated for visual/social niches).
6. **Ready to scale via paid ads** (`paid_ads`, base weight 60 when eligible, **30 otherwise**).

## Hard Rule: Anti-`paid_ads` #1
NEVER recommend `paid_ads` as `#1` unless website is verified (`web_score >= 55`, own domain live) AND reputation is healthy (`!critical_rep` and `rep_score >= 45` or unverified).

## Niche Classification (`src/niche.ts`)
- **`tech`:** web, landing, app, SaaS, software, AI/IA, agents, automation, chatbot, WhatsApp bot, CRM, ecommerce, API, dashboard.
- **`non_tech`:** NFC, review cards, QR stands, print, signage, marketing, ads, social media, photo/video, branding, consulting, training, events, cleaning, in-person services.
- **`general`:** no `<niche>` supplied; pick strictly by highest bottleneck score.
