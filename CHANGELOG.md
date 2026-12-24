# Changelog

All notable changes to `@bobbydelhi/mzm` are documented in this file.

## [1.0.0] - 2026-12-23

### Added
- **MCP Server (`mzm-mcp`):** 20 tools, 8 resources (`mzm://...`, 5 static + 3 templates / 18 listable / 42 resolvable URIs), and 3 prompts (`mzm_full_audit`, `mzm_quick_scan`, `mzm_outreach_batch`) over `stdio` and `Streamable HTTP` (`/mcp`, `/health`).
- **Agent Skills Suite:** 1 master orchestrator (`mzm-orchestrator`) + 12 sub-skills (`mzm-01`..`mzm-12`), 12 coordinators + 36 sub-subagents (48 roles), schemas, evals, and stdlib-only Python 3 utilities (`dedupe_businesses.py`, `export_csv.py`, `validate_run.py`, `validate_skills.py`).
- **Claude Code Plugin:** `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `.mcp.json`, 4 slash commands (`/mzm`, `/mzm-quick`, `/mzm-outreach`, `/mzm-doctor`), and zero-dependency `scripts/start-mcp.mjs` bootstrap launcher.
- **Multi-Niche CLI (`mzm`):** Quoted niche invocation (`mzm "<niche>" <zone>`) auto-classifying `tech` vs `non_tech` vs `general`, `--flag=value` parsing, `mzm runs` JSON listing, `mzm install-skills`, and `mzm doctor`.
- **Self-Contained Spreadsheet Client Tracker (`report.html`):** Zero-CDN interactive tracker with sortable columns (`aria-sort`), interactive KPI tier quick-filters, Priority/Status pill dropdowns + Notes persisted in `localStorage`, `/` and `Escape` keyboard shortcuts, `@media print` styling, copyable Mermaid `flowchart LR` outreach playbooks, and CWE-1236-safe CSV export.
- **Tool-Agnostic Connectors:** Tier 1 (Google Places, PageSpeed, Meta Ad Library) → Tier 2 (SerpAPI) → Tier 3 zero-key OpenStreetMap (Nominatim + 4-mirror Overpass + Nominatim POI fallback) + SSRF-safe public HTML/UX/pixel crawler.
- **Honest Degradation & Security:** `score: null` on `blocked`/`unavailable`/`error` (including HTTP 200 WAF/bot-check interstitials), `<3` primary modules → `unscorable`, airtight anti-`paid_ads` #1 guard without verified website and reputation, SSRF IPv4/IPv6/metadata blocking, symlink-safe `MZM_OUTPUT_DIR` containment, atomic file writes, XSS/Mermaid sanitization, and CWE-1236 CSV neutralization.
- **Real Sample & CI:** Anonymized real Tier 3 Málaga sample (`examples/malaga-soho-sample/`), verified tracker screenshot (`docs/tracker-preview.png`), GitHub Actions CI (`.github/workflows/ci.yml`), `SECURITY.md`, and `CONTRIBUTING.md`.
