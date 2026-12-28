#!/usr/bin/env node
/**
 * Rebuild examples/fictional-town-sample from the real pipeline, offline:
 *
 *   node tests/demo/generate.mjs
 *
 * Only the outside world is replaced: DNS, HTTP answers and the clock. Planning,
 * parsing, deduplication, audits, scoring, reports and CSV are the shipped code,
 * and the SSRF guard stays on. The same code always writes the same files.
 */
import { execFileSync, spawnSync } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import { ARCHIVED, HOLIDAYS, NICHE, NOW, OSM_ELEMENTS, PLACE, SITES, TOWN, ZONE_QUERY } from "./fictional-town.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const EXAMPLE = path.join(ROOT, "examples", "fictional-town-sample");
const FILES = [
  "report.html",
  "mzm_report.md",
  "prospects.csv",
  "opportunities.json",
  "businesses_base.json",
  "web_audit.json",
  "benchmark_zone_insights.json",
  "extraction_log.json",
  "discarded.json",
];

// Always use the current source, never a stale build
const built = spawnSync("npm", ["run", "build"], { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });
if (built.status !== 0) process.exit(1);

// Ignore the user's keys and settings: this is the zero-key mode
for (const name of Object.keys(process.env)) {
  if (/^(MZM_(?!PYTHON$)|GOOGLE_|META_|SERPAPI_|APIFY_|DATAFORSEO_)/.test(name)) delete process.env[name];
}
const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-demo-"));
process.env.MZM_OUTPUT_DIR = outputDir;
process.env.MZM_CONCURRENCY = "1"; // one page at a time, so response times add up the same way on each run

mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });

mock.method(dns, "lookup", async (host) => {
  if (!SITES[host]) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
  return [{ address: "93.184.215.14", family: 4 }]; // any public address: the fetch below never connects
});

// Same answers as a public DNS server: unknown hosts are NXDOMAIN, and the top-level domain exists
mock.method(dns.Resolver.prototype, "resolve4", async (host) => {
  if (!SITES[host]) throw Object.assign(new Error(`queryA ENOTFOUND ${host}`), { code: "ENOTFOUND" });
  return ["93.184.215.14"];
});
mock.method(dns.Resolver.prototype, "resolveNs", async () => ["ns.example"]);

const json = (value) => Response.json(value);

mock.method(globalThis, "fetch", async (input, init) => {
  const url = new URL(String(input));
  if (url.hostname === "nominatim.openstreetmap.org") return json([PLACE]);
  if (url.pathname === "/api/interpreter") {
    const query = new URLSearchParams(init.body).get("data");
    const wanted = [...query.matchAll(/\["([^"]+)"="([^"]+)"\]/g)];
    return json({ elements: OSM_ELEMENTS.filter((el) => wanted.some(([, key, value]) => el.tags[key] === value)) });
  }
  if (url.hostname === "date.nager.at") {
    return json(url.pathname.endsWith("/2026/GB") ? HOLIDAYS : []);
  }
  if (url.hostname === "archive.org") {
    const timestamp = ARCHIVED[url.searchParams.get("url")];
    const closest = { status: "200", available: true, url: `http://web.archive.org/web/${timestamp}/https://${url.searchParams.get("url")}`, timestamp };
    return json({ archived_snapshots: timestamp ? { closest } : {} });
  }
  const site = SITES[url.hostname];
  if (!site) throw new Error(`The offline demo has no answer for ${url.hostname}`);
  mock.timers.tick(site.ttfbMs);
  return new Response(site.body, { status: site.status, headers: { "content-type": "text/html; charset=utf-8" } });
});

const { loadConfig } = await import("../../dist/src/config.js");
const { executeMzmPipeline } = await import("../../dist/src/pipeline.js");
const { classifyNiche } = await import("../../dist/src/niche.js");
// The invented town only has these; a normal deep run searches six more
const categories = classifyNiche(NICHE).localized_categories.en;

try {
  const run = await executeMzmPipeline({ zone_query: ZONE_QUERY, niche: NICHE, categories }, loadConfig());
  if (!run.validation_ok || !run.csv_export.ok) throw new Error(run.validation.detail || run.csv_export.detail);

  await fs.rm(EXAMPLE, { recursive: true, force: true });
  await fs.mkdir(EXAMPLE, { recursive: true });
  for (const file of FILES) {
    let text = await fs.readFile(path.join(run.run_dir, file), "utf-8");
    // The Python step uses the real clock: give its files the demo date too
    if (file === "businesses_base.json" || file === "discarded.json") {
      text = text.replace(/("captured_at": ")[^"]+/, `$1${NOW}`);
    }
    await fs.writeFile(path.join(EXAMPLE, file), text);
  }
  await fs.cp(path.join(run.run_dir, "gifts"), path.join(EXAMPLE, "gifts"), { recursive: true });
  await fs.writeFile(path.join(EXAMPLE, "README.md"), readme(run));

  const validator = path.join(ROOT, "skills/mzm-orchestrator/scripts/validate_run.py");
  const python = process.env.MZM_PYTHON || (process.platform === "win32" ? "python" : "python3");
  execFileSync(python, [validator, "--run-dir", EXAMPLE], { stdio: "inherit" });
  console.log(`Wrote ${path.relative(process.cwd(), EXAMPLE) || EXAMPLE}`);
} finally {
  await fs.rm(outputDir, { recursive: true, force: true });
}

function readme({ counts, opportunities_summary: s }) {
  return `# Sample run: ${TOWN}, a town that does not exist

**Everything in this folder is fictional.** The town, businesses, websites and addresses are invented. Domains end in \`.example\`, phone numbers come from ranges [Ofcom reserves for drama](https://www.ofcom.org.uk/phones-and-broadband/phone-numbers/numbers-for-drama), and the coordinates are in the North Sea. Any resemblance to a real business is a coincidence. The "Check" links open a Google Maps search for an invented name, so they find nothing useful.

The files are real MZM output. The normal pipeline ran on invented map data and web pages, with no API keys, as if someone had typed:

\`\`\`bash
node dist/src/index.js "${NICHE}" "${ZONE_QUERY}"
\`\`\`

## What came out

| | |
|---|---:|
| Map entries found | ${counts.raw} |
| After removing duplicates and closed places | ${counts.deduped} |
| Scored: tier A / B / C | ${s.tier_a} / ${s.tier_b} / ${s.tier_c} |
| Not scored: too little public data | ${s.unscorable} |
| ...of which "Verify first" (website missing or not working) | ${s.verify_first} |

Most businesses have no score, and that is typical without API keys: OpenStreetMap often lists only a name and an address. MZM leaves the score empty instead of guessing.

This sample shows how each case is reported. It is not a benchmark and says nothing about results in a real town.

## Files

- [\`report.html\`](report.html): interactive tracker. Download it and open it in a browser.
- [\`gifts/\`](gifts): pages to show the owners of the best leads.
- [\`mzm_report.md\`](mzm_report.md): the same results as a written report, with outreach diagrams.
- [\`prospects.csv\`](prospects.csv): one row per business, for a spreadsheet or CRM.
- [\`opportunities.json\`](opportunities.json): scores, reasons and suggested service.
- [\`web_audit.json\`](web_audit.json): what was found on each website, with evidence.
- [\`businesses_base.json\`](businesses_base.json), [\`discarded.json\`](discarded.json): businesses kept and removed.
- [\`benchmark_zone_insights.json\`](benchmark_zone_insights.json), [\`extraction_log.json\`](extraction_log.json): comparison by category and discovery log.

This folder is generated, so do not edit it by hand. From a clone, rebuild it with \`node tests/demo/generate.mjs\`.
`;
}
