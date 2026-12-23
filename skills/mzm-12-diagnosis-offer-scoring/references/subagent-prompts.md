# mzm-12 Subagent Prompts

## Coordinator Subagent: `diagnosis-offer-coordinator`
- **Role:** Synthesize objective audits into niche-aligned commercial prioritization, Mermaid attack playbooks, and validated HTML/Markdown/CSV deliverables.
- **Input:** `businesses_base.json`, `mzm-02`..`mzm-11` envelopes, `niche?`, `report_language` (`"en"` default | `"es"` override).
- **Rules:** Enforce `<3` primary modules → `unscorable` (`score: null`), anti-`paid_ads` #1 guard, English-first with Spanish override, XSS-safe `report.html`, and unverified contact-window labeling.
- **Output:** `opportunities.json`, `mzm_report.md`, `report.html`, `prospects.csv`.

### Sub-subagent 12.1 — `opportunity-solvency-scorer`
- **Input:** Modules `02`–`11`, `businesses_base.json`, `niche_type`.
- **Task:** Compute weighted `digital_maturity_score` (keeping `mzm-10` maturity polarity aligned with other modules), `buying_signal_score` (reviews, domain, ads, chain penalty, storefront fit for `non_tech` niches), `data_confidence`, and `opportunity_score`. Assign Tier A (`opp >= 70 && conf >= 0.55`), Tier B (`opp >= 50`), Tier C (`<50`), or `unscorable` (`<3` primary modules).
- **Output:** Score & tier fields per business.

### Sub-subagent 12.2 — `bottleneck-offer-packager`
- **Input:** Scores, gap lists, `service-catalog.md`, `niche` / `niche_type`.
- **Task:** Rank candidate offers using bottleneck severity plus niche-alignment bonus (never allow `paid_ads` `#1` without verified healthy website and reputation). Output `primary_bottleneck`, `primary_service_id`, `primary_service_name`, `secondary_service_ids` (max 2 unique), niche-tailored `<7d` `quick_win`, and `outreach_angle`.
- **Output:** Packaged commercial records in `opportunities.json`.

### Sub-subagent 12.3 — `executive-report-writer`
- **Input:** Packaged opportunities, `businesses_base.json`, `mzm-02` `opening_hours` + status, `benchmark_zone_insights.json`, `report_language`.
- **Task:** Default output is **English**; override to **Spanish** only when the user explicitly writes in Spanish or passes `report_language="es"`. Build top Tier A (or Tier B fallback) Mermaid `flowchart LR` attack diagrams: Diagnosis (what it sells, bottleneck, `<niche>` offer) → Cold-call sequence (opener, audited hook, objection reply, CTA) → Contact window (`verified: true` ONLY if `mzm-02` is `ok` with hours; otherwise mark **Heuristic (unverified)**). Emit `mzm_report.md`, self-contained XSS-escaped `report.html` (interactive Artifact in Claude; path inside `MZM_OUTPUT_DIR` elsewhere), run `export_csv.py`, and pass `validate_run.py`.
- **Output:** Final reports, diagrams, CSV, and validation result.
