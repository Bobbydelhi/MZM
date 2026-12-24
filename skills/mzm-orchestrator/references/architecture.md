# MZM Architecture

## Execution Graph
`Phase 1 (mzm-01)` → `Phase 2 parallel (mzm-02..08)` → `Phase 3 (mzm-09..11)` → `Phase 4 (mzm-12)`

| Phase | Modules | MCP / Script | Artifact |
|---|---|---|---|
| 1 | `mzm-01` | `mzm_plan_zone_grid`, `mzm_discover_businesses`, `dedupe_businesses.py` | `search_plan.json`, `raw_places.jsonl`, `businesses_base.json`, `discarded.json` |
| 2 | `mzm-02`, `03`, `05`, `08` | `mzm_audit_gbp`, `mzm_audit_website`, `mzm_audit_reputation`, `mzm_audit_paid_signals` | `gbp_audit.json`, `web_audit.json`, `reputation_audit.json`, `paid_media_audit.json` |
| 2 (enrich) | `mzm-04`, `06`, `07` | Web/browser inspection → `mzm_save_module_audit` | `seo_local_audit.json`, `social_audit.json`, `visual_audit.json` |
| 3 | `mzm-09`, `10`, `11` | `mzm_analyze_funnel_and_automation`, `mzm_benchmark_zone` | `funnel_audit.json`, `automation_audit.json`, `competitor_benchmark.json`, `benchmark_zone_insights.json` |
| 4 | `mzm-12` | `mzm_score_and_export`, `export_csv.py`, `validate_run.py` | `opportunities.json`, `mzm_report.md`, `report.html`, `prospects.csv` |

## Connector Fallback Tiers
| Capability | Tier 1 (Paid API) | Tier 2 | Tier 3 (Zero-key default) |
|---|---|---|---|
| Discovery (`01`) | `GOOGLE_PLACES_API_KEY` | `SERPAPI_API_KEY` | OSM Nominatim + 4-mirror Overpass (`MZM_OVERPASS_URL` optional) + Nominatim POI fallback |
| GBP / Reviews (`02`, `05`) | `GOOGLE_PLACES_API_KEY` | — | Honest `partial` / `unavailable` (`score: null` when sparse) |
| Web / Speed (`03`) | `GOOGLE_PAGESPEED_API_KEY` (or Places key) | — | SSRF-safe Cheerio HTML crawler + TTFB heuristic + parked-domain & WAF/bot-check (`blocked`, `score: null`) detectors |
| Paid Signals (`08`) | `META_AD_LIBRARY_TOKEN` | `SERPAPI_API_KEY` | Ad pixel detector from `web_audit.json` (`has_active_ads: null` when libraries unchecked) |

*Reserved env vars (detected by `doctor`, not wired at runtime):* `APIFY_TOKEN`, `DATAFORSEO_AUTH`.

## Mode Boundaries
- `deep` (default): full grid (up to `MZM_MAX_CELLS_DEEP=16`), `max_results=150`, all enrichment modules attempted.
- `quick` (`/quick`): 1-cell sample, `max_results=25`, fast triage.

## Security Boundaries
- Network: `assertSafePublicUrl()` rejects private/loopback/link-local/NAT64/Teredo/discard/mapped IPv6/metadata/`.home.arpa` targets on every redirect hop; 2 MB streaming cap; HTML timeout `<= 7s`.
- Filesystem: `resolveSafeRunDir()`, `assertInsideOutputDirReal()`, `lstat` in `listRuns()`, and crash-safe atomic writes (`writeTextAtomic`) prevent path traversal, symlink escapes, and partial artifacts inside `MZM_OUTPUT_DIR`.
- Exports & validation: `escapeHtml()`, strict `sanitizeHref()` (`http:`, `https:`, `tel:`, `mailto:`), and `sanitizeMermaidLabel()` in `report.html`; CWE-1236 formula & control-char quoting in `export_csv.py` + `report.html`; `validate_run.py` enforces self-contained HTML XSS checks and cross-artifact anti-`paid_ads` #1 rules.
