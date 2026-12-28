---
name: mzm-12-diagnosis-offer-scoring
description: "Score opportunity vs. buying signals, assign Tier A/B/C, package each business's #1 bottleneck offer aligned to any quoted niche (tech or non_tech), emit Mermaid commercial attack diagrams with honest contact windows, and deliver opportunities.json, mzm_report.md, self-contained report.html (Artifact in Claude), and prospects.csv. Default language: English; override to Spanish only when explicitly prompted in Spanish."
compatibility: Node.js 20.18.1+, Python 3.10+ stdlib (export_csv.py, validate_run.py).
---

# mzm-12-diagnosis-offer-scoring

## Inputs
- `businesses_base.json`, all available `mzm-02`..`mzm-11` artifacts, `niche?`, `report_language?` (`en` default | `es` override).

## Pipeline (1 Coordinator + 3 Units)
1. `opportunity-solvency-scorer`: compute `digital_maturity_score`, `buying_signal_score` (with `<niche>` storefront vitality fit), `opportunity_score`, `data_confidence`, and `priority_tier` (`A|B|C|unscorable`).
2. `bottleneck-offer-packager`: identify each business's `#1 bottleneck`, rank offers matching `<niche>` (`tech` or `non_tech`), craft `<7d` `quick_win`, secondary offers (max 2 unique), and `outreach_angle`.
3. `executive-report-writer`: attach `gold_mine` and `call_sheet`, generate `mzm_report.md`, self-contained XSS-safe `report.html`, Mermaid `flowchart LR` attack diagrams (Diagnosis → Attack Sequence → Contact Window), and run `export_csv.py` + `validate_run.py`.

## Mandatory Rules
- **Unscorable rule:** `<3` usable primary modules (`02`–`08`) → `priority_tier: "unscorable"`, `opportunity_score: null`.
- **Anti-`paid_ads` #1 rule:** NEVER select `paid_ads` as `#1 bottleneck` offer without verified healthy website (`web >= 55`) and non-critical reputation (`rep >= 45` or unverified).
- **Contact window honesty:** mark `verified: true` ONLY when `mzm-02` status is `ok` AND `opening_hours` parsed. When `mzm-02` is `partial`/`unavailable`/`error`, label explicitly as **Heuristic (unverified)**.
- **Gold Mine honesty:** `is_gold_mine` is true only when all six checks are `yes`. Report `unknown` as unknown, name the closest lead when none passes, and never call it a sure sale.
- **Holidays and saved copies:** do not suggest a call on an `upcoming_holidays` date. An `archived_copy` shows the past, not that the business is open.
- **Do not contact:** never suggest contacting a record with `do_not_contact: true`.
- **Gift pages:** `gift_page` is for the owner. Ask the user to check each point and add their name before giving it. Never send it for them.
- **Call sheet honesty:** state a problem only when `based_on_finding` is true. Never invent client results, prices or lost revenue; leave the bracketed parts for the user.
- **Language rule:** default **English**; override to **Spanish** only when the user explicitly writes in Spanish or passes `report_language="es"`.
- **HTML delivery & security:** emit `report.html` immediately as an interactive **Artifact** in Claude (Desktop/Code/Web); in Antigravity/other hosts save under `MZM_OUTPUT_DIR` (`assertInsideOutputDirReal`). Escape all scraped strings (`escapeHtml`), allow only `http:/https:/tel:/mailto:` links, sanitize Mermaid labels.
- Prompt ref: `references/subagent-prompts.md` · Schema: `references/output-schema.json`.
