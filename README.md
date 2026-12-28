<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo-light.svg" alt="MZM logo" width="220">
</picture>

# MZM: find local businesses that need what you sell

[![CI](https://github.com/Bobbydelhi/MZM/actions/workflows/ci.yml/badge.svg)](https://github.com/Bobbydelhi/MZM/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-0f172a.svg)](LICENSE)

Type a service and a place. MZM finds local businesses there, checks their websites, and tells you who to contact first and why.

It is for freelancers and small agencies. It is free, runs on your computer and needs no API keys.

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

The first start builds the plugin, which can take a minute.

**In a terminal**, without Claude:

```bash
git clone https://github.com/Bobbydelhi/MZM.git
cd MZM
npm install
node dist/src/index.js "web development" "Pamplona, Spain" --quick
```

Use your own service and place, then open the link to the report that appears at the end. `--quick` checks up to 25 businesses; without it, up to 150.

The npm package is not published yet. For Cursor, Claude Desktop and other MCP clients, see [Installation](USAGE.md#2-installation).

## What you get

Each run saves these files in `runs/<zone>/<date>/`:

- **`report.html`**: the tracker above. Filter it, set a status, write notes and export a CSV. It works offline, and your notes stay in your browser.
- **`prospects.csv`**: one row per business, for a spreadsheet or CRM.
- **`mzm_report.md`** and **`opportunities.json`**: the written report, and every score with its reasons.

![Filtering the best leads, adding a note, and opening the leads to verify first](docs/tracker-demo.gif)

When there is enough data, you also get:

- **[Gold Mine](USAGE.md#gold-mine)**: the business to call first, with the evidence. Many runs have none.
- **[Call sheets](USAGE.md#call-sheet)**: what to say, what to ask, how to answer "it's too expensive" and what not to promise.
- **[Gift pages](USAGE.md#gift-page)**: a page for the owner with up to three things to improve. Check it, add your name and save it as a PDF.

And in Claude Code:

- **[Rehearsal](USAGE.md#rehearse-the-call)**: Claude plays the owner, then tells you what to improve.
- **[Jarvis mode](USAGE.md#jarvis-mode)**: plans your sales day, prepares calls, and drafts emails and meetings with your own mail and calendar. Claude asks you before it sends or books each one.

## Limits

Without API keys, MZM uses [OpenStreetMap](https://www.openstreetmap.org) and each business's website, so it cannot see everything:

- **Expect many businesses without a score.** The map often lists only a name and an address. In the sample, 11 of 36 were scored. Your area may be better or worse.
- **No Google ratings or reviews**, and contact times are not verified.
- **Only one page of each website is read**, normally the home page. MZM can miss a form or a button.
- **"Verify first" is a lead to check, not a fact.** The map lists no website for these businesses, or the listed one does not work. They may have another.

A website that blocks the check counts as "unknown", never as a fault of the business. [Optional API keys](USAGE.md#api-keys) add Google data, measured speed and ads; the provider may charge you. See also [how scores work](USAGE.md#scores).

## Use it responsibly

- Check a finding before you mention it to a business.
- Do not send bulk messages. Many countries restrict cold calls and emails, even to businesses.
- MZM itself cannot send messages. In Jarvis mode, Claude can, through your own accounts: read each message before you approve it.
- Contact details can be personal data. Follow the privacy law that applies to you, such as GDPR, and delete what you do not need.
- Map data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Credit them if you publish it, and go easy on their free servers.

## More

- [USAGE.md](USAGE.md): options, other clients, settings and troubleshooting
- [Sample run](examples/fictional-town-sample/): the output files
- [CHANGELOG.md](CHANGELOG.md): what changed
- [CONTRIBUTING.md](CONTRIBUTING.md): how to help. [Bug reports and ideas](https://github.com/Bobbydelhi/MZM/issues) are welcome
- [SECURITY.md](SECURITY.md): protections, and how to report a vulnerability

MZM (Money Zone Maker) is an MCP server with 20 tools, 8 resources and 3 prompts, plus 13 Agent Skills and a command line. Reports come in English or Spanish. [MIT license](LICENSE).
