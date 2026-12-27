# MZM Usage & Installation Guide

**MZM (Money Zone Maker)** (`@bobbydelhi/mzm`) bundles:
1. **Claude Code Plugin** (`.claude-plugin/plugin.json`, `marketplace.json`, 4 slash commands, `scripts/start-mcp.mjs` auto-build launcher)
2. **TypeScript MCP Server & Niche CLI** (**20 tools**, **8 resources** [5 static + 3 templates / 18 listable / 42 resolvable URIs], **3 prompts**, `stdio` + `Streamable HTTP`)
3. **13 Agent Skills** (`mzm-orchestrator` + `mzm-01`..`mzm-12`: 12 coordinators + 36 sub-subagents = 48 roles) + stdlib **Python 3** scripts

---

## 1. Modes & Invocation

| Mode | Provides | Best For |
|---|---|---|
| **Claude Code Plugin** | MCP + 13 Skills + `/mzm`, `/mzm-quick`, `/mzm-doctor`, `/mzm-outreach` | Claude Code (2-command setup) |
| **MCP Server (`mzm-mcp` / `mzm`)** | 20 executable tools + 8 `mzm://` resources + 3 prompts | Cursor, Claude Desktop, HTTP clients |
| **Direct Niche CLI (`mzm "<niche>" <zone>`)** | End-to-end run emitting `report.html`, `mzm_report.md`, `opportunities.json`, `prospects.csv` | Fast terminal runs without an MCP host |
| **Agent Skills (`skills/`)** | 13 `SKILL.md` specs + 48-role prompt hierarchy | Agents without MCP process support |

### Quoted Niche Selector & Language Rule
- Syntax: `mzm "<niche>" <zone> [--quick] [--country CC] [--lang en|es] [--categories a,b] [--no-pagespeed]` or `/mzm "<niche>" <zone>`.
- `<niche>` is classified automatically:
  - **`tech`:** web, landing pages, apps, SaaS, AI/agents, automation, chatbots, WhatsApp bots, CRM, ecommerce.
  - **`non_tech`:** NFC review cards, QR stands, local marketing, ads, photo/video, branding, print/signage, consulting, in-person services.
- **Language rule:** All docs, code, schemas, file names, JSON keys, and internal prompts are **English**. Runtime reports, summaries, outreach drafts, and Mermaid diagrams default to **English** and switch to **Spanish** only when the user explicitly writes in Spanish (or sets `--lang es` / `report_language: "es"` / `MZM_REPORT_LANGUAGE=es`). City names alone (e.g., `Madrid`, `Pamplona`) keep English default.

---

## 2. Installation

### Prerequisites
- **Node.js >= 20.18.1**
- **Python 3.10+** (stdlib only; override binary with `MZM_PYTHON`)

### A. Claude Code Plugin
```bash
/plugin marketplace add Bobbydelhi/MZM
/plugin install mzm@bobbydelhi-mzm

# Or local clone:
claude --plugin-dir ./MZM
```
Slash commands:
- `/mzm "<niche>" <zone>` (exhaustive `deep` mode; `<niche>` optional)
- `/mzm-quick "<niche>" <zone>` (`quick` sampling, ~25 businesses)
- `/mzm-doctor` (runtime, Python 3, 13 skills, plugin manifests, active connectors)
- `/mzm-outreach <zone_id> <YYYY-MM-DD> [A|B|C]` (evidence-grounded outreach drafts)

### B. `npx` / Local MCP Server & Niche CLI
> `@bobbydelhi/mzm` is ready for publishing (`bin`, `exports`, `prepare`, `prepublishOnly`, `publishConfig.access: "public"`, `LICENSE` MIT). If not yet published on npm, run via GitHub or local clone.

```bash
# Once published on npm:
npx -y @bobbydelhi/mzm
npx -y @bobbydelhi/mzm "NFC review cards" Pamplona
npx -y @bobbydelhi/mzm "web development" Madrid --quick
npx -y @bobbydelhi/mzm runs   # list saved runs in MZM_OUTPUT_DIR (JSON)

# Directly from GitHub (devDependencies needed for TypeScript prepare build):
NODE_ENV=development npx -y github:Bobbydelhi/MZM

# From local clone:
git clone https://github.com/Bobbydelhi/MZM.git
npm --prefix MZM install && npm --prefix MZM run build
node MZM/dist/src/index.js                                   # stdio MCP (default)
node MZM/dist/src/index.js serve --http --port 3141          # Streamable HTTP (/mcp, /health)
node MZM/dist/src/index.js "NFC review cards" "Soho, Málaga" --quick
node MZM/dist/src/index.js runs                              # list saved runs (JSON)
```

### C. Install Agent Skills
```bash
npx -y @bobbydelhi/mzm install-skills --claude   # -> .claude/skills
npx -y @bobbydelhi/mzm install-skills --cursor   # -> .cursor/skills
npx -y @bobbydelhi/mzm install-skills --target ./custom-skills
npx -y @bobbydelhi/mzm install-skills --skill mzm-orchestrator
```

### Client Snippets
```json
{
  "mcpServers": {
    "mzm": {
      "command": "npx",
      "args": ["-y", "@bobbydelhi/mzm"],
      "env": {
        "MZM_OUTPUT_DIR": "./runs",
        "MZM_DEFAULT_MODE": "deep"
      }
    }
  }
}
```
*(Omit unused API keys rather than inserting placeholder strings.)*

---

## 3. Environment Variables

No API keys are required. Tier 3 public fallbacks run automatically.

| Variable | Default | Description |
|---|---|---|
| `MZM_OUTPUT_DIR` | `./runs` | Safe root for run artifacts (symlink/path-traversal guarded) |
| `MZM_DEFAULT_MODE` | `deep` | `deep` \| `quick` |
| `MZM_REPORT_LANGUAGE` | `en` | Default report language (`en` \| `es`) |
| `MZM_INCLUDE_CLOSED` | `false` | Retain permanently closed venues if `true` |
| `MZM_HTTP_TIMEOUT_MS` | `12000` | Request timeout (`2000..120000`; HTML crawler capped at `7000`) |
| `MZM_CONCURRENCY` | `8` | Website crawler concurrency (`1..16`) |
| `MZM_OVERPASS_URL` | 4 public mirrors | Optional HTTPS Overpass mirror (`assertSafePublicUrl` checked) |
| `MZM_MAX_CELLS_DEEP` / `MZM_MAX_CELLS_QUICK` | `16` / `3` | Grid cell caps |
| `MZM_PYTHON` | auto | Override Python 3 binary |
| `MZM_PORT` / `MZM_HOST` | `3141` / `127.0.0.1` | Streamable HTTP bind address |
| `GOOGLE_PLACES_API_KEY` | unset | Tier 1 Geocoding, Places Search, GBP details, reviews |
| `GOOGLE_PAGESPEED_API_KEY` | falls back to Places key | Tier 1 mobile Core Web Vitals |
| `META_AD_LIBRARY_TOKEN` | unset | Tier 1 Meta Ad Library active-ad checks |
| `SERPAPI_API_KEY` | unset | Tier 2 Google Maps & SERP ads |
| `APIFY_TOKEN`, `DATAFORSEO_AUTH` | unset | Reserved (reported in `doctor`, not wired at runtime) |

---

## 4. Deliverables & Mermaid Attack Diagrams

Every completed run writes inside `MZM_OUTPUT_DIR/<zone_id>/<YYYY-MM-DD>/`:
- **`report.html`**: self-contained spreadsheet-grade **Client / Task Tracker** (zero CDN, sortable columns with `aria-sort`, interactive Priority/Status pill dropdowns + inline Notes persisted in `localStorage`, live search/filter + `/` & `Escape` shortcuts, `@media print` stylesheet, copyable Mermaid outreach diagrams, and CWE-1236-safe Export CSV). **In Claude (Desktop/Code/Web), emit immediately as an interactive Artifact; in Antigravity/other hosts, open from the returned path.**
- **`mzm_report.md`**: executive report (English by default; Spanish only on explicit Spanish user prompt) containing valid Mermaid `flowchart LR` attack diagrams per Tier A prospect (Tier B fallback when Tier A = 0): Diagnosis → Attack Sequence → Contact Window.
- **`opportunities.json`**, **`prospects.csv`** (`utf-8-sig`, CWE-1236 formula-safe, includes `niche`, `niche_type`, `outreach_angle`, `contact_window`, `contact_window_verified`), plus module JSONs (`businesses_base.json`, `gbp_audit.json`, `web_audit.json`, etc.).
- **Contact-window honesty:** `verified: true` ONLY when `mzm-02` status is `ok` with parsed GBP `opening_hours`. Any `partial`/`unavailable`/`error` status labels the window explicitly as **Heuristic (unverified)**.

---

## 5. MCP Surface (20 Tools, 8 Resources, 3 Prompts)

- **Tools (20):** `mzm_doctor`, `mzm_init_run`, `mzm_list_runs`, `mzm_plan_zone_grid`, `mzm_discover_businesses`, `mzm_ingest_raw_places`, `mzm_dedupe_businesses`, `mzm_audit_website`, `mzm_audit_gbp`, `mzm_audit_reputation`, `mzm_audit_paid_signals`, `mzm_save_module_audit`, `mzm_analyze_funnel_and_automation`, `mzm_benchmark_zone`, `mzm_score_and_export`, `mzm_run_pipeline`, `mzm_validate_run`, `mzm_export_csv`, `mzm_get_subskill_brief`, `mzm_query_prospects`.
- **Resources (8 definitions: 5 static + 3 templates / 18 listable / 42 URIs):** `mzm://architecture`, `mzm://data-contracts`, `mzm://service-catalog`, `mzm://subagents-index`, `mzm://report-template`, `mzm://skills/{skillId}`, `mzm://skills/{skillId}/prompts`, `mzm://skills/{skillId}/schema`.
- **Prompts (3):** `mzm_full_audit`, `mzm_quick_scan`, `mzm_outreach_batch` (all accept optional `niche` and `report_language`, defaulting to English with Spanish override).

### Example MCP Call (`non_tech` vs `tech`)
```json
{
  "tool": "mzm_run_pipeline",
  "arguments": {
    "zone_query": "Pamplona, Spain",
    "niche": "NFC review cards",
    "run_mode": "quick"
  }
}
```
```json
{
  "tool": "mzm_run_pipeline",
  "arguments": {
    "zone_query": "Madrid, Spain",
    "niche": "web development",
    "run_mode": "deep"
  }
}
```

---

## 6. Troubleshooting

```bash
npm run doctor
npm run test:all
```

| Issue | Fix |
|---|---|
| `npm ERR! 404` on `npx @bobbydelhi/mzm` | Package not yet published on npm; use Claude Plugin, `NODE_ENV=development npx -y github:Bobbydelhi/MZM`, or local build |
| Overpass `ECONNREFUSED` / `504` | Automatic 4-mirror rotation + Nominatim POI fallback runs; optionally set `MZM_OVERPASS_URL` |
| `Blocked private IP target` | Expected SSRF protection (`status: "error"`, `score: null`) |
| `score: null` / `unscorable` | Expected integrity rule for `blocked`/`unavailable`/`error` or `<3` usable primary modules |
| `Access denied: path must point to a run subfolder...` | Pass `zone_id` + `date` or a real subfolder inside `MZM_OUTPUT_DIR` |
| Contact window labeled `Heuristic (unverified)` | Expected when `mzm-02` is `partial` (OSM) or `unavailable`; enable `GOOGLE_PLACES_API_KEY` for verified GBP hours |
