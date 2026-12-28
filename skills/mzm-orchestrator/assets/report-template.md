# MZM Report (Money Zone Maker) — {{ZONE_QUERY}}

- **Zone:** {{ZONE_QUERY}} (`{{ZONE_ID}}`)
- **Niche / offer:** `{{NICHE}}` (`{{NICHE_TYPE}}`)
- **Country / locale:** {{COUNTRY_CODE}} / {{LOCALE}}
- **Date / mode:** {{DATE}} / {{RUN_MODE}}
- **Businesses (raw → unique → discarded):** {{RAW_COUNT}} → {{DEDUPED_COUNT}} → {{DISCARDED_COUNT}}
- **Sources:** {{SOURCES}}

## 1. Executive Summary
Audited **{{DEDUPED_COUNT}}** businesses: **{{TIER_A}} Tier A**, **{{TIER_B}} Tier B**, **{{TIER_C}} Tier C**, **{{UNSCORABLE}} unscorable**. Top bottleneck/offer: **{{TOP_SERVICE}}**.

## Gold Mine
{{GOLD_MINE_OR_CLOSEST}}

## 2. Digital Health Overview
| Dimension | Evaluated | Avg (0–100) | Top gap |
|---|---:|---:|---|
{{DIMENSION_ROWS}}

## 3. Opportunity Distribution & Offer Demand
| Offer / Service | #1 Count | % Scorable |
|---|---:|---:|
{{SERVICE_ROWS}}

## 4. Top Prospects (Tier A; Tier B fallback when Tier A = 0)
| # | Business | Category | Score | Bottleneck | #1 Offer | Quick win (<7d) | Outreach angle |
|---|---|---|---:|---|---|---|---|
{{PROSPECT_ROWS}}

## 5. Call sheets and diagrams
{{CALL_SHEETS}}

```mermaid
flowchart LR
  subgraph D["1. Diagnosis"]
    D1["{{NAME}} ({{CATEGORY}})"] --> D2["{{BOTTLENECK}}"] --> D3["Offer: {{OFFER}}"]
  end
  subgraph A["2. Attack sequence"]
    A1["Opener"] --> A2["Audited hook"] --> A3["Objection reply"] --> A4["CTA"]
  end
  subgraph W["3. Contact window"]
    W1["{{VERIFIED_OR_HEURISTIC_WINDOW}}"]
  end
  D3 --> A1
  A4 --> W1
```

## 6. Competitive Benchmark (`mzm-11`)
- **Leaders:** {{LEADERS}}
- **Ad saturation:** {{PAID_SATURATION}}
{{WHITESPACE_LEVERS}}

## 7. Data Quality & Limitations
- **Coverage (`mzm-01`):** {{COVERAGE}}
- **Blocked/unavailable/error (02–11):** {{UNAVAILABLE_BREAKDOWN}} (`score: null`, no penalty)
- **Pending modules:** {{PENDING_MODULES}}
- **Contact windows:** mark `Heuristic (unverified)` whenever `mzm-02` is `partial`/`unavailable`/`error` or lacks opening hours.

## 8. Outputs
- `mzm_report.md` (English by default; Spanish only on explicit Spanish user prompt)
- `report.html` (self-contained interactive Artifact in Claude; file inside `MZM_OUTPUT_DIR` elsewhere)
- `opportunities.json` · `prospects.csv`
