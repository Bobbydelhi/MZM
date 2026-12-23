# MZM Report (Money Zone Maker) — Soho, Málaga, Spain

- **Zone:** Soho, Málaga, Spain (`es-soho-malaga-espana`)
- **Niche / offer:** `general`
- **Country / search locale:** ES / es-ES
- **Run date:** 2026-12-23
- **Run mode:** Exhaustive (`deep`)
- **Businesses (raw → unique → discarded):** 40 → 39 → 1
- **Sources / connectors:** OpenStreetMap Overpass multi-mirror (Tier 3)

## 1. Executive Summary

Audited **39 unique businesses** in **Soho, Málaga, Spain**: **0 Tier A**, **5 Tier B**, **7 Tier C**, and **27 unscorable**. Dominant bottleneck: **Google Maps & Local SEO Optimization**.

## 2. Digital Health Overview

| Dimension | Evaluated | Avg maturity (0–100) | Top gap |
|---|---:|---:|---|
| Google Business Profile (02) | 35 | 35 | Missing GBP secondary categories (34) |
| Website & Conversion (03) | 38 | 22 | No own website (24) |
| Local SEO & NAP (04) | 0 | — | No verified data in this run |
| Reputation & Reviews (05) | 0 | — | No verified data in this run |
| Social Presence (06) | 0 | — | No verified data in this run |
| Visual Content (07) | 0 | — | No verified data in this run |
| Paid Media (08) | 12 | 2 | No active paid ads detected (12) |
| Lead Capture & Journey (09) | 39 | 15 | No online booking system (33) |
| Ops Leverage & Automation (10) | 39 | 3 | No automated WhatsApp/FAQ assistant (38) |

## 3. Opportunity Distribution & Offer Demand

- **Tier A:** 0 · **Tier B:** 5 · **Tier C:** 7 · **Unscorable:** 27

| Priority offer / service | #1 bottleneck count | % of scorable |
|---|---:|---:|
| Google Maps & Local SEO Optimization | 9 | 75.0% |
| Lead-Capture Website Build or Upgrade | 2 | 16.7% |
| Reputation & Review Generation | 0 | 0.0% |
| Paid Media Campaigns (Google Ads / Meta Ads) | 0 | 0.0% |
| Visual Content & Social Media Management | 0 | 0.0% |
| Workflow Automation, AI Agents & WhatsApp | 1 | 8.3% |

## 4. Top Priority Prospects (Tier A)

| # | Business | Category | Score | Primary bottleneck | #1 Offer / Service | Quick win (<7d) | Outreach angle |
|---|---|---|---:|---|---|---|---|
| — | No prospect reached Tier A with current coverage (see Tier B in `prospects.csv`) | — | — | — | — | — | — |

### Top Tier B opportunities (initial sample)

| # | Business | Category | Score | #1 Offer / Service | Quick win (<7d) |
|---|---|---|---:|---|---|
| 1 | Élite Café | Bar | 57 | Google Maps & Local SEO Optimization | Complete secondary categories, hours, UTM link, and first Google Business Profile post |
| 2 | Antigua Casa de Guardia | Bar | 51 | Lead-Capture Website Build or Upgrade | Launch a 1-screen mobile landing page with click-to-call, WhatsApp, and booking CTA |
| 3 | Only You Hotel Málaga | Hotel | 51 | Google Maps & Local SEO Optimization | Complete secondary categories, hours, UTM link, and first Google Business Profile post |
| 4 | Bombon Boss | Cafetería | 50 | Google Maps & Local SEO Optimization | Complete secondary categories, hours, UTM link, and first Google Business Profile post |
| 5 | El Rincón del Cervecero | Bar | 50 | Lead-Capture Website Build or Upgrade | Launch a 1-screen mobile landing page with click-to-call, WhatsApp, and booking CTA |

*(Full evidence in `opportunities.json`, filterable table in `prospects.csv`, self-contained interactive report in `report.html`.)*

## 5. Commercial Attack Diagrams (Mermaid)

### Élite Café (Tier B · 57/100)

- **Contact window:** Tue-Thu 10:30-12:00 or 16:30-18:00 — *General heuristic (unverified — mzm-02 partial without opening hours)*

```mermaid
flowchart LR
  subgraph D["1. Diagnosis"]
    D1["Élite Café (bar)"]
    D2["Low Google Maps visibility or incomplete profile vs. local peers"]
    D3["Offer: Google Maps & Local SEO Optimization"]
    D1 --> D2 --> D3
  end
  subgraph A["2. Attack sequence"]
    A1["Opener: Hi, this is (Your name). I saw Élite Café while reviewing local bar businesses — got 30 seconds?"]
    A2["Real hook: Website is live (score 54), yet shows no direct WhatsApp contact button."]
    A3["Objection: No time or budget right now - Reply: Start with a 7-day quick win without disrupting daily operations."]
    A4["CTA: Can I send a 2-minute sample of Google Maps & Local SEO Optimization tailored to Élite Café?"]
    A1 --> A2 --> A3 --> A4
  end
  subgraph W["3. Contact window"]
    W1["HEURISTIC UNVERIFIED: Tue-Thu 10:30-12:00 or 16:30-18:00"]
  end
  D3 --> A1
  A4 --> W1
```

### Antigua Casa de Guardia (Tier B · 51/100)

- **Contact window:** Tue-Thu 10:30-11:45 or 16:30-18:00 (off-peak) — *General heuristic (unverified in GBP — mzm-02 partial; OSM hours: Mo-Th 10:00-22:00; Fr,Sa 10:00-22:45; Su 11:00-15:00)*

```mermaid
flowchart LR
  subgraph D["1. Diagnosis"]
    D1["Antigua Casa de Guardia (bar)"]
    D2["Missing, non-mobile, or low-converting website without clear lead capture"]
    D3["Offer: Lead-Capture Website Build or Upgrade"]
    D1 --> D2 --> D3
  end
  subgraph A["2. Attack sequence"]
    A1["Opener: Hi, this is (Your name). I saw Antigua Casa de Guardia while reviewing local bar businesses — got 30 seconds?"]
    A2["Real hook: Website is live (score 53), yet shows no direct WhatsApp contact button."]
    A3["Objection: No time or budget right now - Reply: Start with a 7-day quick win without disrupting daily operations."]
    A4["CTA: Can I send a 2-minute sample of Lead-Capture Website Build or Upgrade tailored to Antigua Casa de Guardia?"]
    A1 --> A2 --> A3 --> A4
  end
  subgraph W["3. Contact window"]
    W1["HEURISTIC UNVERIFIED: Tue-Thu 10:30-11:45 or 16:30-18:00 (off-peak)"]
  end
  D3 --> A1
  A4 --> W1
```

### Only You Hotel Málaga (Tier B · 51/100)

- **Contact window:** Tue-Thu 10:30-12:00 or 16:30-18:00 — *General heuristic (unverified — mzm-02 partial without opening hours)*

```mermaid
flowchart LR
  subgraph D["1. Diagnosis"]
    D1["Only You Hotel Málaga (hotel)"]
    D2["Low Google Maps visibility or incomplete profile vs. local peers"]
    D3["Offer: Google Maps & Local SEO Optimization"]
    D1 --> D2 --> D3
  end
  subgraph A["2. Attack sequence"]
    A1["Opener: Hi, this is (Your name). I saw Only You Hotel Málaga while reviewing local hotel businesses — got 30 seconds?"]
    A2["Real hook: Website is live (score 75), yet shows no direct WhatsApp contact button."]
    A3["Objection: No time or budget right now - Reply: Start with a 7-day quick win without disrupting daily operations."]
    A4["CTA: Can I send a 2-minute sample of Google Maps & Local SEO Optimization tailored to Only You Hotel Málaga?"]
    A1 --> A2 --> A3 --> A4
  end
  subgraph W["3. Contact window"]
    W1["HEURISTIC UNVERIFIED: Tue-Thu 10:30-12:00 or 16:30-18:00"]
  end
  D3 --> A1
  A4 --> W1
```

### Bombon Boss (Tier B · 50/100)

- **Contact window:** Tue-Thu 10:30-12:00 or 16:30-18:00 — *General heuristic (unverified — mzm-02 partial without opening hours)*

```mermaid
flowchart LR
  subgraph D["1. Diagnosis"]
    D1["Bombon Boss (cafetería)"]
    D2["Low Google Maps visibility or incomplete profile vs. local peers"]
    D3["Offer: Google Maps & Local SEO Optimization"]
    D1 --> D2 --> D3
  end
  subgraph A["2. Attack sequence"]
    A1["Opener: Hi, this is (Your name). I saw Bombon Boss while reviewing local cafetería businesses — got 30 seconds?"]
    A2["Real hook: Website is live (score 59), yet shows no direct WhatsApp contact button."]
    A3["Objection: No time or budget right now - Reply: Start with a 7-day quick win without disrupting daily operations."]
    A4["CTA: Can I send a 2-minute sample of Google Maps & Local SEO Optimization tailored to Bombon Boss?"]
    A1 --> A2 --> A3 --> A4
  end
  subgraph W["3. Contact window"]
    W1["HEURISTIC UNVERIFIED: Tue-Thu 10:30-12:00 or 16:30-18:00"]
  end
  D3 --> A1
  A4 --> W1
```

### El Rincón del Cervecero (Tier B · 50/100)

- **Contact window:** Wed-Fri 16:30-18:15 (pre-opening) — *General heuristic (unverified in GBP — mzm-02 partial; OSM hours: Mo-Th 19:00-00:00; Fr,Sa 13:00-00:00; Su off)*

```mermaid
flowchart LR
  subgraph D["1. Diagnosis"]
    D1["El Rincón del Cervecero (bar)"]
    D2["Missing, non-mobile, or low-converting website without clear lead capture"]
    D3["Offer: Lead-Capture Website Build or Upgrade"]
    D1 --> D2 --> D3
  end
  subgraph A["2. Attack sequence"]
    A1["Opener: Hi, this is (Your name). I saw El Rincón del Cervecero while reviewing local bar businesses — got 30 seconds?"]
    A2["Real hook: Website is live (score 44), yet shows no direct WhatsApp contact button."]
    A3["Objection: No time or budget right now - Reply: Start with a 7-day quick win without disrupting daily operations."]
    A4["CTA: Can I send a 2-minute sample of Lead-Capture Website Build or Upgrade tailored to El Rincón del Cervecero?"]
    A1 --> A2 --> A3 --> A4
  end
  subgraph W["3. Contact window"]
    W1["HEURISTIC UNVERIFIED: Wed-Fri 16:30-18:15 (pre-opening)"]
  end
  D3 --> A1
  A4 --> W1
```

## 6. Competitive Benchmark (`mzm-11`)

- **Category leaders:** Restaurante: **Mesón Ibérico** (10) · Cafetería: **Bombon Boss** (10) · Hotel: **Hotel Atarazanas** (9) · Bar: **Boston** (10)
- **Ad saturation:** Unverified
- Only 8% (3/36) show online booking: fast mobile-conversion differentiator.
- Only 3% (1/36) show a direct WhatsApp CTA: low-friction quick win.

## 7. Data Quality & Limitations

- **Extraction coverage (`mzm-01`):** 100% (5/5)
- **Empty categories in this source:** `clínica dental`
- **Blocked/unavailable/error records (02–11):** 76 (mzm-02: 4, mzm-03: 1, mzm-05: 39, mzm-08: 27, mzm-11: 5); carry `score: null` and **never penalize** a business.
- **Pending enrichment modules:** `mzm-04` (local SEO/NAP), `mzm-06` (social presence), `mzm-07` (visual content)

## 8. Next Steps

1. No prospect reached Tier A: review Tier B in `prospects.csv` and verify GBP/reviews before outreach.
2. Open `report.html` locally (or render it as an Artifact in Claude) to filter prospects and copy Mermaid blocks.
3. Optional: configure `GOOGLE_PLACES_API_KEY`, `GOOGLE_PAGESPEED_API_KEY`, `META_AD_LIBRARY_TOKEN`, or `SERPAPI_API_KEY` for deeper coverage.
