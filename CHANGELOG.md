# Changelog

All notable changes to `@bobbydelhi/mzm` are documented in this file.

## [1.1.1] - 2026-12-30

- The README and the npm package say who makes MZM. Nothing else changes.

## [1.1.0] - 2026-12-30

The first version on npm: `npx @bobbydelhi/mzm "web development" "Pamplona, Spain" --quick`.

### Changed
- **A run now fails when no discovery source answers.** Before, it ended normally with an empty report, as if the area had no businesses. The command exits with code 1 and says what failed and what to do next.
- Node.js 20.18.1 or later is required. The HTML parser already needed it, and the command did not start on Node 18.
- **Google profile work is no longer the first suggestion when Google was not checked.** What the website shows goes first, and the Google profile stays as a secondary suggestion to verify.
- OpenStreetMap listings no longer lose points for missing secondary categories, a field OpenStreetMap does not have. Scores without API keys can change by a few points.
- The sample run is now a fictional town. It replaces a sample with data from real businesses.

### Added
- **More businesses without API keys.** A `deep` run searches twelve types of business instead of six, and many more trades are recognized in English, French, Spanish, Portuguese, German and Italian.
- **Unscored businesses you can call come first.** They are ordered by how you can reach them, not by name. If you sell websites, those whose listed website does not work go ahead.
- **Repeating a zone on the same day no longer erases the earlier results.** They stay in `previous/<time>/`, with a warning if the new run found fewer businesses.
- **All listed phone numbers are kept**, in `other_phones` and a new last column in `prospects.csv`.
- **Clearer command line.** It shows progress, a summary and a link to the report, and explains what to do when something is missing. In a terminal it no longer prints the JSON result; piped or saved to a file, it still does.
- **Report on phones.** Each business is a card, and notes stay with the right business when you repeat a search.
- **Jarvis mode, `/mzm:mzm-jarvis`.** Plans your sales day and prepares calls, emails and meetings with your own mail and calendar connectors. Claude asks for your approval before each one goes out.
- **Contact log.** `contact-log.jsonl` keeps who you contacted across runs. Businesses that said no get no call sheet in later runs, and `mzm_query_prospects` leaves them out. New last column in `prospects.csv`: `do_not_contact`.
- **Gift pages.** The best leads with a confirmed problem get a page to show the owner, with up to three things to improve. If one is about the website, there is also a sample phone page. Only what the audit saw is listed.
- **`/mzm:mzm-rehearse`.** Claude plays the owner so you can practise the call, then tells you what to improve.
- **Three free APIs, no keys needed.** Photon stands in when the main place search is down, Nager.Date lists public holidays in the next 30 days, and the Internet Archive links the last saved copy of a "Verify first" website that is parked, not found or on a domain that no longer exists. `MZM_FREE_APIS=off` turns them off.
- A logo, also used in `report.html`.
- **Gold Mine.** Marks scored businesses that pass six checks backed by evidence. If none does, the report says so and shows which came closest. Scores and tiers do not change. See `gold_mine` in `opportunities.json`, the panel at the top of `report.html`, and the `gold_mine` filter in `mzm_query_prospects`.
- **Call sheets** for the best leads: opener, questions, answers to objections, an email draft and what to avoid. The opener only cites what the audit saw.
- Two new columns at the end of `prospects.csv`: `gold_mine` and `call_opener`.
- **"Verify first" leads.** Businesses with no website listed in the source, a parked or unfinished website, or a domain that does not exist used to be a dead end. They now come with a reason, a next step and a link to check them. They still have no score. See `verify_first` in `opportunities.json`, the filter in `report.html`, the section in `mzm_report.md`, and three new columns in `prospects.csv`: `verify_first_reason`, `verify_first_source` and `verify_first_check_url`.
- Tests on Linux, macOS and Windows, and a check of the npm package contents.
- A script that rebuilds the sample run offline (`tests/demo/generate.mjs`).

### Fixed
- **Different businesses are no longer merged.** Generic names such as "Dentist" with different phone numbers stay apart, even in the same building.
- **A type of business that could not be searched is no longer reported as empty.** MZM asks again once and, if nobody answers, says so in the report and lowers the coverage.
- Phone numbers written without a country code are read correctly in more than 240 countries. Before, Moroccan and Algerian numbers, among others, were saved wrong.
- When there are more businesses than the limit, MZM keeps the ones that list more contact details, instead of the first ones on the map. One in four places is kept for businesses without a listed website.
- Unknown categories search OpenStreetMap by type and name instead of listing every shop in the area. Common English trades such as "plumber" are recognized.
- If you sell websites, a readable site with no form and no online booking is now offered website work first.
- Listed pages that answer 404 or 410 are marked "Verify first".
- Google profile checks count as complete when a Google Places key is used, so contact times can be verified.
- Live sites that mention an unfinished page or a domain sale are less often taken for parked ones.
- Hostile links and markup, such as thousands of slashes in a WhatsApp link, no longer freeze an audit.
- Pages in windows-1252 keep their quotes and euro signs on every supported Node version.
- Long runs of spaces in a page title, broken JSON-LD or very long words no longer freeze a run.
- Business names can no longer add HTML or links to `mzm_report.md`.
- Skill examples use invented business names.
- **Reports**
  - Reports no longer state that a business has no website when the source just does not list one.
  - Listing, review and ad findings name the source that was read. Without API keys, reports no longer describe problems on a Google profile, in reviews or in ads that nobody checked.
  - Missing ad pixels are no longer reported when a pixel was found.
  - Meta ads count only when the advertiser page matches the business, and Google ads are no longer matched against shared social domains.
- **Errors**
  - Network errors name the service and the cause instead of "fetch failed", and suggest a next step. They mention `NODE_USE_ENV_PROXY=1` when a proxy is set but Node ignores it.
  - A missing Python 3 is reported before any network request.
  - One web page with thousands of nested tags could freeze or end the whole run. It is now reported as an error for that business only.
- **Setup**
  - The MCP server starts when you open a clone in Claude Code, not only as a plugin.
  - The launcher builds once instead of twice, finds dependencies in an npm install, and leaves `package-lock.json` unchanged.
  - `mzm doctor` no longer reports "degraded" in a clean npm install.
  - Run folders work when `MZM_OUTPUT_DIR` is under a symlink, as with `/var` on macOS.
- **Data**
  - Phone numbers and URLs with several values, "(0)" prefixes and extensions are read correctly.
  - Businesses that only share a booking or directory site are no longer merged.
  - Parallel audits of the same module no longer overwrite each other.
  - Web design, consulting and plural services ("websites", "chatbots") get matching suggestions, and common services written in Spanish produce Spanish reports.

## [1.0.0] - 2026-12-23

### Added
- **MCP Server (`mzm-mcp`):** 20 tools, 8 resources (`mzm://...`, 5 static + 3 templates / 18 listable / 42 resolvable URIs), and 3 prompts (`mzm_full_audit`, `mzm_quick_scan`, `mzm_outreach_batch`) over `stdio` and `Streamable HTTP` (`/mcp`, `/health`).
- **Agent Skills Suite:** 1 master orchestrator (`mzm-orchestrator`) + 12 sub-skills (`mzm-01`..`mzm-12`), 12 coordinators + 36 sub-subagents (48 roles), schemas, evals, and stdlib-only Python 3 utilities (`dedupe_businesses.py`, `export_csv.py`, `validate_run.py`, `validate_skills.py`).
- **Claude Code Plugin:** `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `.mcp.json`, 4 slash commands (`/mzm`, `/mzm-quick`, `/mzm-outreach`, `/mzm-doctor`), and zero-dependency `scripts/start-mcp.mjs` bootstrap launcher.
- **Multi-Niche CLI (`mzm`):** Quoted niche invocation (`mzm "<niche>" <zone>`) auto-classifying `tech` vs `non_tech` vs `general`, `--flag=value` parsing, `mzm runs` JSON listing, `mzm install-skills`, and `mzm doctor`.
- **Self-Contained Spreadsheet Client Tracker (`report.html`):** Zero-CDN interactive tracker with sortable columns (`aria-sort`), interactive KPI tier quick-filters, Priority/Status pill dropdowns + Notes persisted in `localStorage`, `/` and `Escape` keyboard shortcuts, `@media print` styling, copyable Mermaid `flowchart LR` outreach playbooks, and CWE-1236-safe CSV export.
- **Tool-Agnostic Connectors:** Tier 1 (Google Places, PageSpeed, Meta Ad Library) → Tier 2 (SerpAPI) → Tier 3 zero-key OpenStreetMap (Nominatim + 4-mirror Overpass + Nominatim POI fallback) + SSRF-safe public HTML/UX/pixel crawler.
- **Honest Degradation & Security:** `score: null` on `blocked`/`unavailable`/`error` (including HTTP 200 WAF/bot-check interstitials), `<3` primary modules → `unscorable`, airtight anti-`paid_ads` #1 guard without verified website and reputation, SSRF IPv4/IPv6/metadata blocking, symlink-safe `MZM_OUTPUT_DIR` containment, atomic file writes, XSS/Mermaid sanitization, and CWE-1236 CSV neutralization.
- **Sample & CI:** Sample run, verified tracker screenshot (`docs/tracker-preview.png`), GitHub Actions CI (`.github/workflows/ci.yml`), `SECURITY.md`, and `CONTRIBUTING.md`.
