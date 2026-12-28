# Sample run: Quillmouth, a town that does not exist

**Everything in this folder is fictional.** The town, businesses, websites and addresses are invented. Domains end in `.example`, phone numbers come from ranges [Ofcom reserves for drama](https://www.ofcom.org.uk/phones-and-broadband/phone-numbers/numbers-for-drama), and the coordinates are in the North Sea. Any resemblance to a real business is a coincidence. The "Check" links open a Google Maps search for an invented name, so they find nothing useful.

The files are real MZM output. The normal pipeline ran on invented map data and web pages, with no API keys, as if someone had typed:

```bash
node dist/src/index.js "web development" "Quillmouth (fictional town)"
```

## What came out

| | |
|---|---:|
| Map entries found | 38 |
| After removing duplicates and closed places | 36 |
| Scored: tier A / B / C | 0 / 6 / 5 |
| Not scored: too little public data | 25 |
| ...of which "Verify first" (website missing or not working) | 21 |

Most businesses have no score, and that is typical without API keys: OpenStreetMap often lists only a name and an address. MZM leaves the score empty instead of guessing.

This sample shows how each case is reported. It is not a benchmark and says nothing about results in a real town.

## Files

- [`report.html`](report.html): interactive tracker. Download it and open it in a browser.
- [`gifts/`](gifts): pages to show the owners of the best leads.
- [`mzm_report.md`](mzm_report.md): the same results as a written report, with outreach diagrams.
- [`prospects.csv`](prospects.csv): one row per business, for a spreadsheet or CRM.
- [`opportunities.json`](opportunities.json): scores, reasons and suggested service.
- [`web_audit.json`](web_audit.json): what was found on each website, with evidence.
- [`businesses_base.json`](businesses_base.json), [`discarded.json`](discarded.json): businesses kept and removed.
- [`benchmark_zone_insights.json`](benchmark_zone_insights.json), [`extraction_log.json`](extraction_log.json): comparison by category and discovery log.

This folder is generated, so do not edit it by hand. From a clone, rebuild it with `node tests/demo/generate.mjs`.
