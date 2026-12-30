# MZM Usage Guide

New here? Start with the [README](README.md). This guide covers every way to install and run MZM, its settings, its files and common problems.

1. [Ways to use MZM](#1-ways-to-use-mzm)
2. [Installation](#2-installation)
3. [Settings](#3-settings)
4. [Output files](#4-output-files)
5. [MCP reference](#5-mcp-reference)
6. [Troubleshooting](#6-troubleshooting)

---

## 1. Ways to use MZM

| Way | What you get | Best for |
|---|---|---|
| **Claude Code plugin** | MCP server, 13 skills and 6 slash commands | Claude Code |
| **Command line** | A complete run from the terminal | Quick runs without an AI assistant |
| **MCP server** | 20 tools, 8 resources and 3 prompts | Cursor, Claude Desktop and other MCP clients |
| **Agent Skills** | 13 `SKILL.md` files with instructions | Agents that cannot start an MCP server |

In this guide, `mzm` stands for the command line. To get it, run `npm install -g @bobbydelhi/mzm`. Without installing, type `npx @bobbydelhi/mzm` instead of `mzm`, or `node dist/src/index.js` from a clone.

### Command line

```text
mzm "<service>" <place> [options]
```

| Option | Effect |
|---|---|
| `--quick` | Fast sample: up to 25 businesses. The default (`deep`) returns up to 150 |
| `--max-results <N>` | Change that limit (1 to 300) |
| `--country <CC>` | Two-letter country code, such as `ES` or `US` |
| `--locale <loc>` | Search language, such as `en-US` or `es-ES` |
| `--lang en\|es` | Report language |
| `--categories a,b` | Choose the types of business yourself |
| `--no-pagespeed` | Skip Google PageSpeed |

Examples:

```bash
mzm "web development" "Pamplona, Spain" --quick
mzm "NFC review cards" "Soho, Málaga" --country ES
mzm "local SEO" "Austin, Texas" --categories "dental clinic,lawyer"
```

MZM picks suitable types of business for your service, for example restaurants, salons and clinics for review cards.

Reports are in English unless you pass `--lang es`, set `MZM_REPORT_LANGUAGE=es` or describe the service in Spanish. A Spanish city name alone does not change the language.

At the end, MZM shows a summary and a link to the report. To get the result as JSON, save the output to a file: add `> run.json`.

Other commands: `mzm runs` lists saved runs as JSON, `mzm doctor` checks your setup, `mzm --help` shows everything.

---

## 2. Installation

You need:

- **Node.js 20.18.1 or later**
- **Python 3.10 or later**, with no extra packages. Set `MZM_PYTHON` if MZM does not find it

### A. Claude Code plugin

Type these in Claude Code, one at a time:

```text
/plugin marketplace add Bobbydelhi/MZM
/plugin install mzm@bobbydelhi-mzm
```

The first start installs dependencies and builds the server, which can take a minute. If the commands do not appear, run `/reload-plugins` or restart Claude Code.

| Command | What it does |
|---|---|
| `/mzm:mzm "<service>" <place>` | Full run |
| `/mzm:mzm-quick "<service>" <place>` | Fast sample of up to 25 businesses |
| `/mzm:mzm-outreach <zone_id> <YYYY-MM-DD> [A\|B\|C]` | Drafts messages for the best leads of a saved run |
| `/mzm:mzm-rehearse <zone_id> <YYYY-MM-DD> [business]` | Practises the sales call: Claude plays the owner, then tells you what to improve |
| `/mzm:mzm-jarvis [zone_id] [YYYY-MM-DD]` | [Sales assistant](#jarvis-mode): plans your day and prepares calls, emails and meetings for you to approve |
| `/mzm:mzm-doctor` | Checks your setup |

You can also ask in your own words, for example "find businesses in Pamplona that need a website".

### B. From a clone

`npm install` also builds the project:

```bash
git clone https://github.com/Bobbydelhi/MZM.git
cd MZM
npm install
node dist/src/index.js doctor
node dist/src/index.js "web development" "Pamplona, Spain" --quick
```

After `git pull`, run `npm install` again.

**Opening the clone in Claude Code.** Open the repository root, not a subfolder, and approve the `mzm` server when Claude Code asks. This adds the MCP tools. For the slash commands and skills too, load the clone as a plugin from its parent folder:

```bash
claude --plugin-dir ./MZM
```

### C. Other MCP clients

Add this to the settings of your client (Cursor, Claude Desktop and others), with the full path of the folder for your results:

```json
{
  "mcpServers": {
    "mzm": {
      "command": "npx",
      "args": ["-y", "@bobbydelhi/mzm"],
      "env": {
        "MZM_OUTPUT_DIR": "/full/path/to/mzm-runs"
      }
    }
  }
}
```

If the client cannot start `npx` on Windows, use `"command": "cmd"` and `"args": ["/c", "npx", "-y", "@bobbydelhi/mzm"]`. From a clone, use `"command": "node"` and `"args": ["/full/path/to/MZM/dist/src/index.js"]`.

Leave out API keys you do not have. Do not add placeholder values.

For clients that use HTTP:

```bash
mzm serve --http --port 3141   # endpoint: /mcp, status: /health
```

It listens only on your computer. Do not expose it to the internet without authentication.

### D. Agent Skills only

Run this in the project that should get the skills:

```bash
npx @bobbydelhi/mzm install-skills --claude    # .claude/skills
npx @bobbydelhi/mzm install-skills --cursor    # .cursor/skills
npx @bobbydelhi/mzm install-skills --target ./custom-skills
```

Add `--skill mzm-orchestrator` to install a single skill.

### E. npx

Run it once, without installing anything:

```bash
npx @bobbydelhi/mzm "web development" "Pamplona, Spain" --quick
```

Or install the `mzm` command:

```bash
npm install -g @bobbydelhi/mzm
```

---

## 3. Settings

All settings are environment variables, and all are optional.

| Variable | Default | Description |
|---|---|---|
| `MZM_OUTPUT_DIR` | `./runs` | Where runs are saved |
| `MZM_DEFAULT_MODE` | `deep` | `deep` or `quick` |
| `MZM_REPORT_LANGUAGE` | `en` | `es` makes every report Spanish. With `en`, a service described in Spanish still gives a Spanish report; use `--lang en` to avoid it |
| `MZM_INCLUDE_CLOSED` | `false` | `true` keeps permanently closed businesses |
| `MZM_HTTP_TIMEOUT_MS` | `12000` | Request timeout, from 2000 to 120000. Websites get at most 7000 |
| `MZM_CONCURRENCY` | `8` | Websites checked at once, from 1 to 16 |
| `MZM_OVERPASS_URL` | 4 public servers | Overpass server to try first (business search only) |
| `MZM_FREE_APIS` | on | `off` stops requests to the [free APIs](#free-apis) |
| `MZM_USER_AGENT` | MZM name and link | How MZM identifies itself in web requests |
| `MZM_MAX_CELLS_DEEP`, `MZM_MAX_CELLS_QUICK` | `16`, `3` | Limits for the search grid used with API keys |
| `MZM_PYTHON` | automatic | Path to Python 3 |
| `MZM_PORT`, `MZM_HOST` | `3141`, `127.0.0.1` | HTTP server address |

### API keys

| Variable | Adds |
|---|---|
| `GOOGLE_PLACES_API_KEY` | Google Maps search, business details, hours, ratings and recent reviews |
| `GOOGLE_PAGESPEED_API_KEY` | Measured mobile speed. Uses the Places key if not set |
| `SERPAPI_API_KEY` | Google Maps results and search ads |
| `META_AD_LIBRARY_TOKEN` | Active Meta ads |
| `APIFY_TOKEN`, `DATAFORSEO_AUTH` | Nothing yet: reserved for later |

If a paid source fails, MZM falls back to public data and records it in `extraction_log.json`.

### Proxy

Node ignores `HTTPS_PROXY` by default. Behind a proxy, set `NODE_USE_ENV_PROXY=1` too. This needs Node.js 22.21 or later, or 24.5 or later:

```bash
export HTTPS_PROXY=http://proxy.example:8080
export NODE_USE_ENV_PROXY=1
```

---

## 4. Output files

Runs are saved in `MZM_OUTPUT_DIR/<zone_id>/<YYYY-MM-DD>/`. If you run the same place again on the same day, the earlier results are copied to `previous/<time>/` in that folder, and MZM warns you if the new run found fewer businesses. For examples, see the [sample run](examples/fictional-town-sample/).

- **`report.html`**: interactive tracker in one file, with no external requests. Priority, status and notes are saved in your browser, not in the file. Use **Export CSV** to keep a copy.
- **`gifts/`**: pages to [show the owner](#gift-page) of a lead. Only when the audit confirmed a problem.
- **`mzm_report.md`**: written report with [call sheets](#call-sheet) and outreach diagrams for the best leads.
- **`prospects.csv`**: one row per business. It opens in Excel with accents intact, and risky cells are neutralized.
- **`opportunities.json`**: scores, reasons and suggested offers.
- **Other JSON files**: businesses found (`businesses_base.json`), the result of each check (`web_audit.json`, `gbp_audit.json` and others), what was removed (`discarded.json`) and the search log (`extraction_log.json`).

### Scores

MZM looks at up to seven areas: the map listing, the website, local SEO, reviews, social media, photos and ads. A normal run covers the listing, website, reviews and ads. An assistant with web access [can add the other three](#5-mcp-reference). The score, from 0 to 100, goes up when a business has more to improve, shows signs of being active and fits what you sell.

| Tier | Meaning |
|---|---|
| **A** | Score of 70 or more, with enough evidence |
| **B** | Score of 50 or more: worth a look |
| **C** | Less to improve, or a weaker fit |
| **Unscorable** | Fewer than three areas had data, so there is no score |

Without API keys, a normal run cannot collect enough evidence for tier A, so start with tier B. A blocked or failed check leaves that area without a score. It never counts against the business.

### Verify first

A business with no website listed, a parked or missing web page, or a domain that no longer exists, often has too little data for a score. If it looks open and is not part of a chain, MZM marks it "Verify first" and adds a `verify_first` object to its record in `opportunities.json`:

| Field | Meaning |
|---|---|
| `reason` | `no_website_listed`, `placeholder_website` (parked or under construction), `website_error` (page not found) or `domain_not_found` |
| `source` | Where MZM saw it: `openstreetmap`, `google_profile`, `source_listing`, `website_audit` or `dns_lookup` |
| `next_step` | What to check, adapted to your service |
| `check_url` | Google link for the check |

`prospects.csv` has the same data in three columns: `verify_first_reason`, `verify_first_source` and `verify_first_check_url`. Older runs without this field still work.

The ones with a phone or WhatsApp come first, then those with an email or social page. If you sell websites, a listed website that does not work goes ahead of none listed.

### Gold Mine

A Gold Mine is a scored business that passes six checks. Call it first.

| Check | Passes when |
|---|---|
| `strong_score` | It is in tier A or B |
| `confirmed_problem` | The audit saw one specific problem. A low score, or no website listed in OpenStreetMap, is not enough |
| `fits_offer` | What you sell solves that problem. It is `unknown` for services MZM does not recognize |
| `invests` | It has active ads, an ad tag, a booking, CRM or chat tool, or 100 Google reviews or more |
| `reachable` | A phone number, WhatsApp or email is public |
| `independent` | It does not look like part of a chain |

Each check is `yes`, `no` or `unknown`, with its evidence. `unknown` never counts as a yes, so without API keys many runs have no Gold Mine. The report then shows the business that came closest and what is missing. If no business has a score, there is no Gold Mine section. A Gold Mine is a good place to start, not a promise of a sale, and it does not change the score or the tier.

The data is in `gold_mine` in `opportunities.json` and in the `gold_mine` column of `prospects.csv`. The MCP tool `mzm_query_prospects` accepts `gold_mine: true`.

### Gift page

The best leads with a problem confirmed by the audit, up to six, also get a page in `gifts/`. It has up to three things the owner can improve, each one seen by the audit. If any of them is about the website, it also shows a sample of how a home page could look on a phone. The path is in `gift_page` in `opportunities.json`.

Open the page and check that each point is still true. MZM reads only the listed page, normally the home page, and does not run its scripts. It recognizes the most common booking services and link texts, so it can miss a form or button. Then fill in the yellow text and save it as a PDF. MZM never sends it.

### Rehearse the call

In Claude Code, run `/mzm:mzm-rehearse`. In any other client connected to MZM, ask: "Use my last MZM run. Play the owner of the best lead so I can practise the call, then tell me what to improve."

### Jarvis mode

In Claude Code, `/mzm:mzm-jarvis` works through the leads of a saved run with you: who to call today, who to follow up, and which emails and meetings to prepare. It uses the mail and calendar connectors of your own Claude account. MZM does not see your password or your mailbox.

1. Connect Gmail, Google Calendar or Microsoft 365 in the [connector settings](https://claude.ai/customize/connectors) of claude.ai. This step is optional: without them you get text to copy.
2. In Claude Code, log in with that same claude.ai account and check with `/mcp` that they appear. They do not load if you use Claude Code with an API key.
3. Run `/mzm:mzm-jarvis`.

Claude is told to show you each email and meeting and to wait for your yes. These are instructions, not a lock. As a second safeguard, use Claude Code's default permission mode, which asks before a connector acts. Auto and bypass modes can skip that question.

What it does not do: make calls, send in bulk, or work while you are away. Some connectors cannot attach files or add a Teams or Meet link, so you may have to add those yourself.

**Contact log.** `contact-log.jsonl`, in your output folder, keeps who you contacted, across all runs. Claude adds the lines in Jarvis mode, and MZM only reads them. A business marked `do_not_contact` stays in later reports with that mark, but gets no Gold Mine, call sheet or gift page, and `mzm_query_prospects` leaves it out. MZM recognizes it by phone, website, email, or name in the same zone. Log as many of them as you can: with only a name, it is not recognized in another zone. Branches that share a website count as one business. If the file cannot be read, the report says so and has no call sheets. To undo a mark, delete its line. Reports you already have do not change. The file has personal data: do not share it, and delete what you no longer need.

### Call sheet

The best scored leads, up to eight, come with a call sheet: how to open, what to ask, how to present yourself, answers to four common objections, an email draft and what to avoid. The first six are in `report.html` and `mzm_report.md`; all of them are in `call_sheet` in `opportunities.json`.

The opener only cites something the audit saw. If it saw no problem, the opener asks a question instead. Fill in the parts in brackets, such as (your name). MZM does not send anything by itself.

### Free APIs

These need no key. If one fails, the run continues without it. Set `MZM_FREE_APIS=off` to turn them all off.

| API | What it adds | What it receives |
|---|---|---|
| [Photon](https://photon.komoot.io) | Finds the place when OpenStreetMap Nominatim does not answer | The place you typed |
| [Nager.Date](https://date.nager.at) | Public holidays in the next 30 days, so you do not call on one | The country and year |
| [Internet Archive](https://archive.org/help/wayback_api.php) | A link to the last saved copy, for up to 10 "Verify first" businesses whose website is parked, not found or on a domain that no longer exists | The address of that website, without its parameters |

The holidays are in `upcoming_holidays`, and the saved copy is in `verify_first.archived_copy`, both in `opportunities.json`. A saved copy shows what the page looked like that day. It does not prove that the business is still open.

### Contact times

A contact time is verified only when it is based on opening hours read with a Google Places key. Otherwise it is marked "Heuristic": it comes from the hours on the map, if there are any, or is general advice.

---

## 5. MCP reference

- **Tools (20):** `mzm_doctor`, `mzm_init_run`, `mzm_list_runs`, `mzm_plan_zone_grid`, `mzm_discover_businesses`, `mzm_ingest_raw_places`, `mzm_dedupe_businesses`, `mzm_audit_website`, `mzm_audit_gbp`, `mzm_audit_reputation`, `mzm_audit_paid_signals`, `mzm_save_module_audit`, `mzm_analyze_funnel_and_automation`, `mzm_benchmark_zone`, `mzm_score_and_export`, `mzm_run_pipeline`, `mzm_validate_run`, `mzm_export_csv`, `mzm_get_subskill_brief`, `mzm_query_prospects`.
- **Resources (8: 5 fixed and 3 templates):** `mzm://architecture`, `mzm://data-contracts`, `mzm://service-catalog`, `mzm://subagents-index`, `mzm://report-template`, `mzm://skills/{skillId}`, `mzm://skills/{skillId}/prompts`, `mzm://skills/{skillId}/schema`.
- **Prompts (3):** `mzm_full_audit`, `mzm_quick_scan`, `mzm_outreach_batch`.

Most clients only need `mzm_run_pipeline`:

```json
{
  "tool": "mzm_run_pipeline",
  "arguments": {
    "zone_query": "Pamplona, Spain",
    "niche": "web development",
    "run_mode": "quick"
  }
}
```

An assistant with web access can go further than the normal run: it can check local SEO, social profiles and photos, save the results with `mzm_save_module_audit`, and score again with `mzm_score_and_export`.

---

## 6. Troubleshooting

Start with `mzm doctor` (or `/mzm:mzm-doctor`). It checks Node, Python, the skills and the output folder. Error messages name the service that failed and suggest a next step.

| Message or problem | What to do |
|---|---|
| `Could not look up '...' in OpenStreetMap Nominatim` | The place search did not answer, and Photon could not replace it. Check your connection and [proxy](#proxy), then retry. `MZM_OVERPASS_URL` does not help here: it only affects the later business search. MCP clients can pass `bounding_box` to skip this step |
| `No place found for '...'` | Check the spelling, or add the city and country |
| `HTTP 429` or `HTTP 5xx` | The public service is busy. Wait a minute and retry |
| `No discovery source answered for '...'` | The place was found, but every business source failed, so MZM stops instead of saving an empty report. Check your connection and retry. If only Overpass is blocked, set `MZM_OVERPASS_URL` to another public HTTPS server |
| `HTTPS_PROXY is set, but...` | Follow [Proxy](#proxy) |
| `Python 3 was not found` | Install Python 3 or set `MZM_PYTHON` to its path |
| The command does not start on an old Node.js | Update to 20.18.1 or later |
| The MCP server does not start from a clone | Open the repository root, approve the server, and run `npm install` there. Then reconnect from `/mcp` |
| Many businesses have no score | Normal without API keys: they need data in at least three areas. Look at "Verify first", or add a key |
| A website shows `blocked` or `error` | The site refused or failed the check. It does not count against the business |
| `Blocked private IP target` | Protection against websites that point to private networks. No action needed |
| `Access denied: path must point to a run subfolder...` | Pass `zone_id` and `date`, or a folder inside `MZM_OUTPUT_DIR` |
