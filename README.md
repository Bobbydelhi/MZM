<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo-light.svg" alt="MZM logo" width="220">
</picture>

# MZM: find local businesses that need what you sell

[![CI](https://github.com/Bobbydelhi/MZM/actions/workflows/ci.yml/badge.svg)](https://github.com/Bobbydelhi/MZM/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-0f172a.svg)](LICENSE)

Name a service and a place. MZM finds local businesses there on OpenStreetMap, checks their websites, and gives you a ranked list of who to contact first and why.

It is for freelancers and small agencies that sell websites, automation, marketing or in-person services to local businesses. It is free, runs on your computer and needs no API keys.

![MZM report: local businesses with a score, the main problem found, contact times, status and notes](docs/tracker-preview.png)

*Real output from [a sample run](examples/fictional-town-sample/) over a fictional town. None of these businesses exist.*

## Try it

You need [Node.js](https://nodejs.org) 20.18.1 or later and [Python](https://www.python.org/downloads/) 3.10 or later.

**In Claude Code**, type these one at a time:

```text
/plugin marketplace add Bobbydelhi/MZM
/plugin install mzm@bobbydelhi-mzm
/mzm:mzm-quick "web development" "Pamplona, Spain"
```

**In a terminal**, without Claude:

```bash
git clone https://github.com/Bobbydelhi/MZM.git
cd MZM
npm install
node dist/src/index.js "web development" "Pamplona, Spain" --quick
```

The plugin builds itself the first time it starts, which can take a minute. Use your own service and place. Without `--quick`, MZM returns up to 150 businesses instead of 25.

Installing with `npx` is coming soon: the npm package is not published yet. For Cursor, Claude Desktop and other MCP clients, see [USAGE.md](USAGE.md#2-installation).

## What you get

Each run saves a folder, `runs/<zone>/<date>/`, with:

- **`report.html`**: the tracker above, in one file that works offline. Filter it, set a status, write notes and export a CSV. Notes stay in your browser.
- **`prospects.csv`**: one row per business, for a spreadsheet or CRM.
- **`mzm_report.md`**: a written report, with a call sheet for the best leads.
- **`opportunities.json`**: every score and its reasons.

**Gold Mine** marks the business to call first: a problem the audit saw, a match with what you sell, signs that it spends on growing, and a way to reach it. If no business passes, the report says so and shows which came closest.

**Call sheets** tell you what to say, what to ask, how to answer "it's too expensive", and what not to promise. MZM never sends anything by itself.

**Gift pages** give you something useful to show: up to three things the owner can improve, seen by the audit, and a sample phone page. Check it, add your name and save it as a PDF. Before you call, practise with `/mzm:mzm-rehearse`: Claude plays the owner and then tells you what to improve.

**Jarvis mode** (`/mzm:mzm-jarvis`) plans your sales day, prepares each call, and drafts emails and meetings with your own Gmail, Google Calendar or Microsoft 365. You approve each one before it goes out. It also remembers who said no. See [how to set it up](USAGE.md#jarvis-mode).

![Filtering the best leads, adding a note, and opening the leads to verify first](docs/tracker-demo.gif)

## What to expect without API keys

MZM works with public data only, so it cannot see everything:

- **Most businesses will not get a score.** OpenStreetMap often lists only a name and an address. In the sample, 11 of 36 were scored. Your area may be better or worse.
- **No Google ratings, reviews or verified opening hours.** Contact times are general advice, marked "Heuristic".
- **No business reaches tier A.** That needs more evidence than a run without keys can collect, so start with tier B.
- **Only the home page is checked**, and its speed is estimated.

MZM also uses three free APIs that need no key: Photon finds the place when the main map search is down, Nager.Date tells you about public holidays, and the Internet Archive shows the last saved copy of a website that no longer works. See [what each one receives](USAGE.md#free-apis).

Optional keys fill some of these gaps. The provider may charge you.

| Key | Adds |
|---|---|
| `GOOGLE_PLACES_API_KEY` | Google Maps businesses, hours, ratings and recent reviews |
| `GOOGLE_PAGESPEED_API_KEY` | Measured mobile speed |
| `SERPAPI_API_KEY` | Google Maps results and search ads |
| `META_AD_LIBRARY_TOKEN` | Active Facebook and Instagram ads |

## How scoring works

MZM looks at several areas, such as the website, the map listing, reviews and ads. The score, from 0 to 100, goes up when a business has more to improve, shows signs of being active, and fits what you sell.

| Tier | Meaning |
|---|---|
| **A** | Score of 70 or more, with enough evidence |
| **B** | Score of 50 or more: worth a look |
| **C** | Less to improve, or a weaker fit |
| **Unscorable** | Fewer than three of those areas had data, so there is no score |

A blocked or broken check counts as "unknown", never as a fault of the business.

### "Verify first"

These businesses have no website listed, or the listed one is parked, missing or on a domain that no longer exists. That does not prove they have no website elsewhere. MZM gives you a link to check each one on Google. If you sell websites, the ones you confirm can be good leads.

## Use it responsibly

- MZM has no way to send messages. In Jarvis mode, Claude can send through your own connectors, one message at a time, after you approve it.
- Check a finding before you mention it to a business.
- Do not send bulk messages. Many countries restrict cold calls and emails, even to businesses.
- Contact details can be personal data, for example those of a sole trader. Follow the privacy law that applies to you, such as GDPR, and delete what you do not need.
- Map data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Credit them if you publish it, and go easy on their free servers.

## More

- [USAGE.md](USAGE.md): all options, other MCP clients, settings and troubleshooting
- [Sample run](examples/fictional-town-sample/): every output file
- [CHANGELOG.md](CHANGELOG.md): what changed
- [CONTRIBUTING.md](CONTRIBUTING.md): how to help. [Bug reports and ideas](https://github.com/Bobbydelhi/MZM/issues) are welcome
- [SECURITY.md](SECURITY.md): protections, and how to report a vulnerability

Under the hood, MZM (Money Zone Maker) is an MCP server with 20 tools, 8 resources and 3 prompts, plus 13 Agent Skills and a command line. Reports come in English or Spanish. [MIT license](LICENSE).
