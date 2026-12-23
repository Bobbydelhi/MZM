# MZM — Money Zone Maker

[![CI](https://github.com/Bobbydelhi/MZM/actions/workflows/ci.yml/badge.svg)](https://github.com/Bobbydelhi/MZM/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@bobbydelhi/mzm?label=%40bobbydelhi%2Fmzm)](https://www.npmjs.com/package/@bobbydelhi/mzm)
[![License: MIT](https://img.shields.io/badge/License-MIT-0f172a.svg)](LICENSE)
[![MCP Server](https://img.shields.io/badge/MCP-20%20Tools%20%7C%208%20Resources%20%7C%203%20Prompts-1d4ed8.svg)](USAGE.md)

![MZM Client Tracker Preview](docs/tracker-preview.png)

Multi-niche local-business prospecting and digital-audit suite shipping in one repository:
- **Claude Code Plugin** (`.claude-plugin/plugin.json`, `marketplace.json`, 4 slash commands, auto-building `scripts/start-mcp.mjs`)
- **MCP Server (`@bobbydelhi/mzm`)**: **20 tools**, **8 resources** (`mzm://...`, 5 static + 3 templates / 18 listable / 42 resolvable URIs), **3 prompts** (`stdio` + `Streamable HTTP`)
- **13 Agent Skills** (`mzm-orchestrator` + `mzm-01`..`mzm-12`: **12 coordinators + 36 sub-subagents = 48 roles**) + stdlib **Python 3** utilities

See [USAGE.md](USAGE.md) for installation (Plugin, `npx` MCP, `npx` Skill), env vars, troubleshooting, and MCP reference.

## Quick Start

### Claude Code Plugin
```bash
/plugin marketplace add Bobbydelhi/MZM
/plugin install mzm@bobbydelhi-mzm
```
*(Local clone: `claude --plugin-dir ./MZM`.)*

### Quoted Niche Invocation (CLI / Slash Command)
```bash
# Non-tech commercial niche (default English output)
mzm "NFC review cards" Pamplona
/mzm "NFC review cards" Pamplona

# Tech niche (English default; pass --lang es or write the prompt in Spanish for Spanish output)
mzm "web development" Madrid
mzm "WhatsApp booking bot" "Soho, Málaga" --quick
```

## Key Design Decisions

| Setting | Behavior |
|---|---|
| Niche routing | Auto-classifies quoted `<niche>` as `tech` (web, apps, SaaS, AI/automation, CRM) or `non_tech` (NFC review cards, local marketing, photo/video, consulting, in-person services); injects synonyms/categories into `mzm-01` and aligns offers/playbooks in `mzm-09`..`mzm-12` |
| Language rule | The entire repository (code, comments, `SKILL.md`, docs, schemas, file names, JSON keys, tests, samples) is **English**. Final runtime output defaults to **English** and switches to **Spanish** only when the user explicitly writes in Spanish (or passes `--lang es` / `report_language: "es"`) |
| Connectors | Tier 1 (`GOOGLE_PLACES_API_KEY`, `GOOGLE_PAGESPEED_API_KEY`, `META_AD_LIBRARY_TOKEN`) → Tier 2 (`SERPAPI_API_KEY`) → Tier 3 zero-key public stack (OSM Nominatim + 4-mirror Overpass + Nominatim POI fallback + SSRF-safe HTML/pixel crawler) |
| Default mode | Exhaustive `deep` (full grid coverage). Use `--quick` / `/quick` / `run_mode: "quick"` for sampling |
| Outputs | `runs/<zone_id>/<YYYY-MM-DD>/`: `mzm_report.md`, self-contained XSS-safe `report.html` (emitted as an interactive **Artifact** in Claude; file path elsewhere), Mermaid `flowchart LR` attack diagrams (contact window marked `Heuristic (unverified)` when `mzm-02` is `partial`/`unavailable`), `opportunities.json`, `prospects.csv` (`utf-8-sig`, CWE-1236 safe) |
| Integrity & security | `score: null` on `blocked`/`unavailable`/`error`; `<3` usable primary modules → `unscorable`; anti-`paid_ads` #1 rule without healthy website & reputation; SSRF & symlink path-traversal guards |

## Real Sample (Málaga)
See [`examples/malaga-soho-sample/`](examples/malaga-soho-sample/) for an anonymized real Tier 3 execution on Soho, Málaga.

## Validation
```bash
npm install
npm run build
npm run doctor
npm run test:all
npx mzm runs   # list saved runs in MZM_OUTPUT_DIR
```

## Security & Contributing
- Threat model, SSRF/path-traversal/XSS/CWE-1236 guards: [SECURITY.md](SECURITY.md)
- Architecture, invariants, and PR checks: [CONTRIBUTING.md](CONTRIBUTING.md)

## Keywords / GitHub Topics
`mcp`, `mcp-server`, `model-context-protocol`, `agent-skills`, `claude-code`, `claude-plugin`, `cursor`, `ai-agents`, `multi-agent`, `local-seo`, `google-maps`, `google-business-profile`, `openstreetmap`, `overpass-api`, `lead-generation`, `digital-audit`, `business-intelligence`, `typescript`, `python`, `mzm`
