import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import dns from "node:dns/promises";
import { afterEach, describe, it, mock } from "node:test";
import { promisify } from "node:util";
import { auditSingleWebsite } from "../src/auditors/website-auditor.js";
import { loadConfig } from "../src/config.js";
import { generateReports, scoreAndPackageOffers } from "../src/intelligence/scoring-and-report.js";
import { auditRecord } from "./support.js";
import type {
  AuditRecord,
  BusinessBase,
  OpportunitiesEnvelope,
  OpportunityRecord,
  ReportLanguage,
} from "../src/types.js";

afterEach(() => mock.restoreAll());

const run = promisify(execFile);
const SCRIPTS = path.resolve("skills/mzm-orchestrator/scripts");
const OSM = "tier3_osm_overpass_public";
const GOOGLE = "tier1_google_places_api";

/** Phrases that state website absence as a fact. None may reach the user for an unverified absence. */
const ABSENCE_AS_FACT =
  /\b(No own website(?! listed)|has no website|without a website|Missing, non-mobile|Sin sitio web propio|no tiene (página )?web|Web inexistente|relies exclusively)\b/i;

function biz(id: number, over: Partial<BusinessBase> = {}): BusinessBase {
  const name = over.name ?? `Business ${id}`;
  return {
    business_id: `bzm_${String(id).padStart(4, "0")}`,
    name,
    primary_category: "bar",
    address: "Calle Sol 1, Málaga",
    website_url: null,
    maps_url: `https://google.com/maps/search?api=1&query=Business+${id}`,
    maps_url_is_synthetic: true,
    business_status: "OPERATIONAL",
    is_chain_suspected: false,
    sources: [OSM],
    data_confidence: 0.6,
    ...over,
  };
}

function audit(b: BusinessBase, over: Partial<AuditRecord> = {}): AuditRecord {
  return {
    business_id: b.business_id,
    status: "partial",
    score: 40,
    confidence: 0.6,
    signals: {},
    gaps: [],
    evidence: [],
    ...over,
  };
}

const auditWeb = (b: BusinessBase) => auditSingleWebsite(b, loadConfig(), false);

async function score(
  businesses: BusinessBase[],
  opts: { niche?: string | null; lang?: ReportLanguage; enriched?: boolean } = {}
) {
  const web = await Promise.all(businesses.map(auditWeb));
  const gbp = businesses.map((b) =>
    audit(b, {
      gaps: b.website_url
        ? []
        : [{ gap_id: "missing_website_on_gbp", severity: "high", summary: "x", evidence_ref: "ev_1" }],
    })
  );
  const modules = {
    web,
    gbp,
    ...(opts.enriched
      ? { social: businesses.map((b) => audit(b)), visual: businesses.map((b) => audit(b)) }
      : {}),
  };
  const opportunities = scoreAndPackageOffers("es-test", "deep", businesses, modules, {
    niche: opts.niche ?? null,
    reportLanguage: opts.lang ?? "en",
  });
  return { opportunities, modules };
}

function render(
  businesses: BusinessBase[],
  opportunities: OpportunitiesEnvelope,
  modules: Parameters<typeof generateReports>[0]["modules"] = {}
) {
  return generateReports({
    zoneQuery: "Test zone",
    zoneId: "es-test",
    countryCode: "ES",
    locale: "es-ES",
    date: "2026-12-27",
    runMode: "deep",
    niche: opportunities.niche,
    rawCount: businesses.length,
    dedupedCount: businesses.length,
    discardedCount: 0,
    sources: [OSM],
    businesses,
    opportunities,
    modules,
  });
}

const byId = (o: OpportunitiesEnvelope, b: BusinessBase): OpportunityRecord =>
  o.records.find((r) => r.business_id === b.business_id)!;

describe("verify_first leads", () => {
  it("flags unscorable operational records with no listed website without scoring them", async () => {
    const b = biz(1);
    const { opportunities } = await score([b], { niche: "web development" });
    const rec = byId(opportunities, b);
    assert.equal(rec.priority_tier, "unscorable");
    assert.equal(rec.opportunity_score, null);
    assert.equal(rec.primary_service_id, null);
    assert.equal(rec.verify_first?.reason, "no_website_listed");
    assert.equal(rec.verify_first?.source, "openstreetmap");
    assert.equal(rec.verify_first?.check_url, b.maps_url);
    assert.match(rec.verify_first!.next_step, /If there is none.*"web development"/);
    assert.equal(rec.quick_win, rec.verify_first?.next_step);
    assert.match(rec.primary_bottleneck, /No website listed in OpenStreetMap \(unverified\)/);
    assert.equal(opportunities.summary.verify_first, 1);
    assert.equal(opportunities.summary.unscorable, 1);
    assert.doesNotMatch(JSON.stringify(rec), ABSENCE_AS_FACT);
  });

  it("adapts the next step to the niche in English and Spanish", async () => {
    const step = async (niche: string | null, lang: ReportLanguage) => {
      const b = biz(1);
      const rec = byId((await score([b], { niche, lang })).opportunities, b);
      assert.doesNotMatch(JSON.stringify(rec), ABSENCE_AS_FACT);
      return rec.verify_first!.next_step;
    };
    assert.match(await step("desarrollo web", "es"), /Si no la hay.*"desarrollo web"/);
    assert.match(await step("web design", "en"), /official website/);
    assert.match(await step("NFC review cards", "en"), /reviews.*"NFC review cards"/);
    assert.match(await step("tarjetas de reseñas NFC", "es"), /reseñas.*"tarjetas de reseñas NFC"/);
    assert.match(await step("photo and video", "en"), /photos.*"photo and video"/);
    assert.match(await step("office cleaning", "en"), /still open.*"office cleaning"/);
    assert.match(await step("limpieza de oficinas", "es"), /sigue abierto.*"limpieza de oficinas"/);
    assert.match(await step(null, "en"), /a website could be your opening offer/);
    assert.match(await step(null, "es"), /una web puede ser tu primera oferta/);
  });

  it("does not flag chains, closed businesses, listed websites, or websites known to another module", async () => {
    const chain = biz(1, { is_chain_suspected: true });
    const closed = biz(2, { business_status: "CLOSED_PERMANENTLY" });
    const paused = biz(3, { business_status: "CLOSED_TEMPORARILY" });
    const social = biz(4, { website_url: "https://instagram.com/some_bar" });
    const { opportunities } = await score([chain, closed, paused, social]);
    for (const r of opportunities.records) {
      assert.equal(r.priority_tier, "unscorable");
      assert.equal(r.verify_first, undefined, r.business_id);
    }
    assert.equal(opportunities.summary.verify_first, 0);

    const known = biz(5);
    const viaGoogle = scoreAndPackageOffers("es-test", "deep", [known], {
      gbp: [audit(known, { signals: { has_website: true } })],
    });
    assert.equal(viaGoogle.records[0].verify_first, undefined);
    const viaWebAudit = scoreAndPackageOffers("es-test", "deep", [known], {
      web: [audit(known, { signals: { has_own_domain: true } })],
    });
    assert.equal(viaWebAudit.records[0].verify_first, undefined);
  });

  it("orders verify_first ahead of other unscorable records, whatever the input order", async () => {
    const list = [
      biz(1, { name: "Aaa Chain", is_chain_suspected: true }),
      biz(2, { name: "Same" }),
      biz(3, { name: "Same" }),
      biz(4, { name: "Bbb" }),
    ];
    const expected = ["bzm_0004", "bzm_0002", "bzm_0003", "bzm_0001"];
    for (const input of [list, [...list].reverse()]) {
      const { opportunities } = await score(input);
      assert.deepEqual(opportunities.records.map((r) => r.business_id), expected);
    }
  });

  it("puts unscored businesses you can call first, and among them the broken websites", async () => {
    const phone = { phone_e164: "+212523000001" };
    const list = [
      biz(1, { name: "Aaa nothing listed" }),
      biz(2, { name: "Bbb email", public_email: "b@b.example" }),
      biz(3, { name: "Ccc dead site", website_url: "https://ccc.example" }),
      biz(4, { name: "Ddd phone", ...phone }),
      biz(5, { name: "Eee phone and dead site", ...phone, website_url: "https://eee.example" }),
      biz(6, { name: "Fff chain with phone", ...phone, is_chain_suspected: true }),
    ];
    const web = [3, 5].map((n) =>
      auditRecord({ business_id: list[n - 1].business_id, status: "error", score: null, signals: { domain_not_found: true } })
    );
    const names = scoreAndPackageOffers("ma-x", "deep", list, { web }, { niche: "web development" }).records.map((r) => r.name.slice(0, 3));
    assert.deepEqual(names, ["Eee", "Ddd", "Bbb", "Ccc", "Aaa", "Fff"]);
  });

  it("reuses only real Google Maps links and otherwise builds an encoded Google search", async () => {
    const url = async (over: Partial<BusinessBase>) => {
      const b = biz(1, over);
      return byId((await score([b])).opportunities, b).verify_first!.check_url;
    };
    assert.equal(await url({ maps_url: "https://maps.google.com/?cid=1" }), "https://maps.google.com/?cid=1");
    for (const bad of [
      null,
      "javascript:alert(1)",
      "https://evil.example/maps/search",
      "https://google.com.evil.example/maps/x",
      "https://google.com@evil.example/maps/x",
      "https://google.com/url?q=https://evil.example",
      "https://maps.google.com/url?q=https://evil.example",
      "https://google.xyz/maps/x",
    ]) {
      const got = new URL(await url({ maps_url: bad, name: 'A&b=1 "<x>" #\ud800', address: "Calle 1" }));
      assert.equal(got.origin + got.pathname, "https://www.google.com/search");
      assert.deepEqual([...got.searchParams.keys()], ["q"]);
      assert.equal(got.hash, "");
      assert.ok(got.searchParams.get("q")!.startsWith('A&b=1 "<x>" #'));
    }
  });
});

describe("verify_first for listed websites that do not work", () => {
  const fail = (code: string) => Object.assign(new Error(`query ${code}`), { code });
  /** A DNS server where only the given hosts exist; null means the resolver knows no public name at all. */
  function stubDns(hosts: string[] | null, resolveError?: string) {
    const exists = (host: string) => hosts?.includes(host) ?? false;
    mock.method(dns, "lookup", async (host: string) => {
      if (!exists(host)) throw fail(resolveError === "EAI_AGAIN" ? "EAI_AGAIN" : "ENOTFOUND");
      return [{ address: "93.184.215.14", family: 4 }];
    });
    mock.method(dns.Resolver.prototype, "resolve4", async (host: string) => {
      if (!exists(host)) throw fail(resolveError ?? "ENOTFOUND");
      return ["93.184.215.14"];
    });
    mock.method(dns.Resolver.prototype, "resolveNs", async () => {
      if (hosts === null) throw fail("ENOTFOUND");
      return ["ns.example"];
    });
  }
  const serve = (body: string, status = 200) =>
    mock.method(globalThis, "fetch", async () => new Response(body, { status, headers: { "content-type": "text/html" } }));
  const PARKED = "<title>a.example</title><h1>This domain is for sale</h1>";
  const parked = (id = 1, over: Partial<BusinessBase> = {}) => biz(id, { website_url: "https://parked.example", ...over });
  const dead = (id = 2, over: Partial<BusinessBase> = {}) => biz(id, { website_url: "https://www.dead.example/x", ...over });

  it("flags a parked page with its own reason, source and step, still without a score", async () => {
    stubDns(["parked.example"]);
    serve(PARKED);
    for (const [lang, step, label] of [
      ["en", /Open the listed website.*"web development"/, /^Listed website shows a parked or unfinished page/],
      ["es", /Abre la web indicada.*"web development"/, /^La web indicada muestra una página aparcada/],
    ] as const) {
      const { opportunities } = await score([parked()], { niche: "web development", lang });
      const [rec] = opportunities.records;
      assert.equal(rec.priority_tier, "unscorable");
      assert.equal(rec.opportunity_score, null);
      assert.equal(rec.primary_service_id, null);
      assert.equal(rec.verify_first?.reason, "placeholder_website");
      assert.equal(rec.verify_first?.source, "website_audit");
      assert.match(rec.verify_first!.next_step, step);
      assert.match(rec.primary_bottleneck, label);
      assert.equal(opportunities.summary.verify_first, 1);
    }
  });

  it("flags a domain only when DNS says it does not exist", async () => {
    stubDns(["other.example"]);
    const { opportunities, modules } = await score([dead()], { niche: "web design" });
    assert.equal(modules.web[0].status, "error");
    assert.equal(modules.web[0].score, null);
    assert.equal(modules.web[0].signals.domain_not_found, true);
    assert.match(modules.web[0].evidence[0].note ?? "", /NXDOMAIN/);
    const vf = opportunities.records[0].verify_first!;
    assert.deepEqual([vf.reason, vf.source], ["domain_not_found", "dns_lookup"]);
    assert.match(vf.next_step, /expired or be misspelled/);
  });

  it("flags a listed page that no longer exists, but not a server that is down or blocking", async () => {
    stubDns(null);
    for (const [status, expected] of [[404, "website_error"], [410, "website_error"], [400, undefined], [403, undefined], [503, undefined]] as const) {
      serve("error", status);
      const { opportunities } = await score([biz(1, { website_url: "https://93.184.215.14/" })], { niche: "web design" });
      assert.equal(opportunities.records[0].verify_first?.reason, expected, String(status));
      assert.equal(opportunities.records[0].opportunity_score, null);
    }
  });

  it("does not flag timeouts, blocks, other DNS failures, or networks where nothing resolves", async () => {
    const flagged = async () => {
      const { opportunities, modules } = await score([dead()], { niche: "web design" });
      assert.equal(modules.web[0].signals.domain_not_found, undefined);
      return opportunities.records[0].verify_first;
    };
    for (const code of ["EAI_AGAIN", "ETIMEOUT", "ESERVFAIL", "ENODATA", "ECONNREFUSED"]) {
      stubDns(["other.example"], code);
      assert.equal(await flagged(), undefined, code);
    }
    stubDns(null); // a sandbox or proxy network: even the top-level domain is unknown
    assert.equal(await flagged(), undefined);
    stubDns(["dead.example"]); // only the www name is missing: the domain itself is alive
    assert.equal(await flagged(), undefined);
    stubDns(["www.dead.example"]);
    serve("Forbidden", 403);
    assert.equal(await flagged(), undefined);
    mock.method(globalThis, "fetch", async () => {
      throw new TypeError("fetch failed", { cause: fail("ENOTFOUND") });
    });
    assert.equal(await flagged(), undefined);
  });

  it("does not flag chains or closed businesses", async () => {
    stubDns(["parked.example"]);
    serve(PARKED);
    const { opportunities } = await score([
      parked(1, { is_chain_suspected: true }),
      dead(2, { is_chain_suspected: true }),
      dead(3, { business_status: "CLOSED_PERMANENTLY" }),
    ]);
    assert.equal(opportunities.summary.verify_first, 0);
  });

  it("lists observed website problems first for website sellers, and warns other sellers", async () => {
    stubDns(["parked.example"]);
    serve(PARKED);
    const list = [biz(3, { name: "Aaa" }), parked(1, { name: "Ppp" }), dead(2, { name: "Ddd" })];
    const names = async (niche: string | null) =>
      (await score(list, { niche })).opportunities.records.map((r) => r.name);
    assert.deepEqual(await names("web development"), ["Ddd", "Ppp", "Aaa"]);
    assert.deepEqual(await names(null), ["Ddd", "Ppp", "Aaa"]);
    assert.deepEqual(await names("NFC review cards"), ["Aaa", "Ddd", "Ppp"]);
    const nfc = (await score(list, { niche: "NFC review cards" })).opportunities.records[1];
    assert.match(nfc.verify_first!.next_step, /^It may not be open\. .*Google reviews/);
  });

  it("explains each reason in the reports and keeps the order in the CSV", async () => {
    stubDns(["parked.example"]);
    serve(PARKED);
    const list = [biz(3, { name: "Aaa" }), parked(1, { name: "Ppp" }), dead(2, { name: "Ddd" })];
    const { opportunities, modules } = await score(list, { niche: "web development" });
    const { markdown, html } = render(list, opportunities, modules);
    const section = markdown.split("### Verify first")[1].split("\n## ")[0];
    for (const label of [/No website listed in the source.* \(1\)/, /parked or unfinished page \(1\)/, /address was not found in DNS \(1\)/]) {
      assert.match(section, label);
      assert.match(html, label);
    }
    assert.match(section, /\| 1 \| Ddd \| Bar \| Listed web address was not found in DNS \|/);
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-vf-site-"));
    try {
      const opp = path.join(dir, "o.json");
      const csv = path.join(dir, "p.csv");
      await fs.writeFile(opp, JSON.stringify(opportunities));
      await run("python3", [path.join(SCRIPTS, "export_csv.py"), "--opportunities", opp, "--output", csv]);
      const lines = (await fs.readFile(csv, "utf-8")).trim().split("\r\n").slice(1);
      assert.match(lines[0], /Ddd.*,domain_not_found,dns_lookup,https/);
      assert.match(lines[1], /Ppp.*,placeholder_website,website_audit,https/);
      assert.match(lines[2], /Aaa.*,no_website_listed,openstreetmap,https/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("unverified website wording", () => {
  it("names the source in the website audit instead of asserting absence", async () => {
    const osm = await auditWeb(biz(1));
    const google = await auditWeb(biz(2, { sources: [GOOGLE, OSM] }));
    const serp = await auditWeb(biz(3, { sources: ["tier2_serpapi_google_maps"] }));
    const other = await auditWeb(biz(4, { sources: ["manual_import"] }));
    for (const r of [osm, google, serp, other]) {
      assert.equal(r.gaps[0].gap_id, "no_website");
      assert.doesNotMatch(r.gaps[0].summary, ABSENCE_AS_FACT);
    }
    assert.match(osm.gaps[0].summary, /OpenStreetMap \(unverified\)/);
    assert.match(google.gaps[0].summary, /Google profile/);
    assert.match(serp.gaps[0].summary, /Google profile/);
    assert.match(other.gaps[0].summary, /source data \(unverified\)/);
  });

  for (const lang of ["en", "es"] as const) {
    it(`keeps scored leads honest in every text (${lang})`, async () => {
      const osm = biz(1, { name: "Osm Bar" });
      const google = biz(2, { name: "Google Bar", sources: [GOOGLE], place_id: "x", maps_url_is_synthetic: false });
      const social = biz(3, { name: "Social Bar", website_url: "https://instagram.com/some_bar" });
      const list = [osm, google, social];
      const { opportunities, modules } = await score(list, { niche: "web development", lang, enriched: true });
      const { markdown, html, playbooks } = render(list, opportunities, modules);
      for (const r of opportunities.records) {
        assert.notEqual(r.priority_tier, "unscorable");
        assert.equal(r.verify_first, undefined);
        assert.equal(r.primary_service_id, "lead_web_conversion");
      }
      for (const text of [JSON.stringify(opportunities), JSON.stringify(playbooks), markdown, html]) {
        assert.doesNotMatch(text, ABSENCE_AS_FACT);
      }
      const osmRec = byId(opportunities, osm);
      const osmText =
        lang === "es"
          ? "Sin web indicada en OpenStreetMap (sin verificar)"
          : "No website listed in OpenStreetMap (unverified)";
      assert.equal(osmRec.primary_bottleneck, osmText);
      assert.ok(osmRec.outreach_angle.includes(osmText));
      assert.ok(osmRec.evidence_gaps_summary.includes(`mzm-02: ${osmText}`));
      assert.ok(osmRec.evidence_gaps_summary.includes(`mzm-03: ${osmText}`));
      const hook = (b: BusinessBase) => playbooks.find((p) => p.business_id === b.business_id)!.hook;
      assert.match(hook(osm), /OpenStreetMap.*\((unverified|sin verificar)\)/);
      assert.match(hook(google), /Google/);
      assert.match(hook(social), /social/);
      assert.match(byId(opportunities, google).primary_bottleneck, /Google/);
      assert.match(byId(opportunities, social).primary_bottleneck, /social/);
      // The Mermaid copy must keep the caveat too, not lose it to label truncation.
      assert.match(osmRec.attack_diagram_mermaid!, /A2\[".*(unverified|sin verificar)/);
      assert.doesNotMatch(osmRec.attack_diagram_mermaid!, /A2\[".*…"\]/);
    });
  }
});

describe("verify_first in reports, CSV, and validation", () => {
  it("renders a capped markdown section and a filterable, linked HTML badge", async () => {
    const list = Array.from({ length: 13 }, (_, i) => biz(i + 1));
    list.push(biz(50, { name: "Chain", is_chain_suspected: true }));
    for (const lang of ["en", "es"] as const) {
      const { opportunities, modules } = await score(list, { niche: "web development", lang });
      const { markdown, html } = render(list, opportunities, modules);
      const section = markdown.split(lang === "es" ? "### Verificar primero" : "### Verify first")[1].split("\n## ")[0];
      assert.equal(section.match(/\]\(https:\/\/google\.com\/maps/g)?.length, 10);
      assert.match(section, lang === "es" ? /3 más/ : /3 more/);
      assert.ok(html.includes('data-kpi-tier="verify_first"'));
      assert.ok(html.includes('<option value="verify_first">'));
      assert.equal(html.match(/data-verify="1"/g)?.length, 13);
      assert.equal(html.match(/class="vf-link"/g)?.length, 13);
    }
    const none = [biz(1, { is_chain_suspected: true })];
    const { opportunities } = await score(none);
    const out = render(none, opportunities);
    assert.ok(!out.markdown.includes("### Verify first"));
    assert.ok(!out.html.includes('data-kpi-tier="verify_first"'));
  });

  it("escapes hostile names, niches, and stored URLs", async () => {
    const evil = biz(1, {
      name: '<img src=x onerror=alert(1)>|[x](javascript:alert(1))"',
      primary_category: "<script>bar</script>",
      maps_url: "https://google.com/maps/search?api=1&query=a)b|c<d>\"e'",
    });
    const { opportunities } = await score([evil], { niche: '"><script>alert(2)</script>' });
    const first = render([evil], opportunities);
    assert.equal(first.html.match(/<script/g)?.length, 1);
    assert.ok(!first.html.includes("<img"));
    const row = first.markdown.split("### Verify first")[1].split("\n").find((l) => l.startsWith("| 1 |"))!;
    assert.ok(!/(^|[^\\])<img/.test(row));
    assert.ok(!/(^|[^\\])\]\(javascript/.test(row));
    assert.equal(row.match(/(?<!\\)\|/g)?.length, 6);
    assert.ok(row.includes("query=a%29b%7Cc%3Cd%3E"));

    // opportunities.json may have been edited on disk before re-rendering.
    opportunities.records[0].verify_first!.check_url = "javascript:alert(1)";
    const second = render([evil], opportunities);
    assert.ok(!/href="javascript/i.test(second.html));
    assert.ok(!second.markdown.includes("(javascript:alert(1))\n"));
    assert.ok(!second.html.includes('class="vf-link"'));
  });

  it("still renders, exports, and validates old runs without the newer fields", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-vf-old-"));
    try {
      const sample = path.resolve("examples/fictional-town-sample");
      const opp = JSON.parse(await fs.readFile(path.join(sample, "opportunities.json"), "utf-8"));
      for (const r of opp.records) for (const key of ["verify_first", "gold_mine", "call_sheet"]) delete r[key];
      delete opp.summary.verify_first;
      delete opp.summary.gold_mines;
      const base = JSON.parse(await fs.readFile(path.join(sample, "businesses_base.json"), "utf-8"));
      const { html, markdown } = render(base.businesses, opp);
      assert.ok(!html.includes('data-kpi-tier="verify_first"'));
      assert.ok(!markdown.includes("### Verify first"));
      assert.ok(!markdown.includes("Gold Mine") && !html.includes("<h2>Gold Mine"));
      assert.match(html, /Opener:/);
      await fs.writeFile(path.join(dir, "opportunities.json"), JSON.stringify(opp));
      await fs.writeFile(path.join(dir, "businesses_base.json"), JSON.stringify(base));
      await fs.writeFile(path.join(dir, "report.html"), html);
      await run("python3", [path.join(SCRIPTS, "validate_run.py"), "--run-dir", dir]);
      const csv = path.join(dir, "p.csv");
      await run("python3", [path.join(SCRIPTS, "export_csv.py"), "--opportunities", path.join(dir, "opportunities.json"), "--output", csv]);
      const lines = (await fs.readFile(csv, "utf-8")).trim().split("\r\n");
      assert.ok(lines[0].endsWith(",status,limitations,verify_first_reason,verify_first_source,verify_first_check_url,gold_mine,call_opener,do_not_contact,other_phones"));
      assert.ok(lines[1].endsWith(",,,,,"));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("exports the CSV columns safely and rejects malformed verify_first data", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-vf-new-"));
    try {
      const list = [biz(1, { name: "Zed" }), biz(2, { name: "Aaa", is_chain_suspected: true })];
      const { opportunities } = await score(list);
      const oppPath = path.join(dir, "opportunities.json");
      const csvPath = path.join(dir, "p.csv");
      const base = {
        module_id: "mzm-01-maps-zone-discovery",
        schema_version: "1.0",
        zone_id: "es-test",
        run_mode: "deep",
        country_code: "ES",
        locale: "es-ES",
        captured_at: "2026-12-27T00:00:00Z",
        businesses: list,
        summary: { raw_count: 2, deduped_count: 2, discarded_count: 0 },
      };
      await fs.writeFile(path.join(dir, "businesses_base.json"), JSON.stringify(base));
      const write = (o: unknown) => fs.writeFile(oppPath, JSON.stringify(o));
      const exportCsv = async () => {
        await run("python3", [path.join(SCRIPTS, "export_csv.py"), "--opportunities", oppPath, "--output", csvPath]);
        return (await fs.readFile(csvPath, "utf-8")).trim().split("\r\n");
      };
      const validate = () => run("python3", [path.join(SCRIPTS, "validate_run.py"), "--run-dir", dir]);

      await write(opportunities);
      await validate();
      const lines = await exportCsv();
      assert.ok(lines[1].includes("Zed"), "verify_first row goes ahead of the other unscorable row");
      assert.ok(lines[1].includes(`,no_website_listed,openstreetmap,${list[0].maps_url}`));

      const mutate = async (fn: (o: OpportunitiesEnvelope) => void) => {
        const copy = structuredClone(opportunities);
        fn(copy);
        await write(copy);
      };
      const bad: Array<[RegExp, (o: OpportunitiesEnvelope) => void]> = [
        [/verify_first\.reason/, (o) => Object.assign(o.records[0].verify_first!, { reason: "nope" })],
        [/verify_first\.source/, (o) => Object.assign(o.records[0].verify_first!, { source: "" })],
        [/verify_first\.next_step/, (o) => Object.assign(o.records[0].verify_first!, { next_step: " " })],
        [/verify_first\.check_url/, (o) => Object.assign(o.records[0].verify_first!, { check_url: "javascript:x" })],
        [/verify_first must be an object/, (o) => Object.assign(o.records[0], { verify_first: "x" })],
        [/summary\.verify_first/, (o) => Object.assign(o.summary, { verify_first: 7 })],
        [
          /verify_first is only valid/,
          (o) =>
            Object.assign(o.records[0], { status: "ok", priority_tier: "C", opportunity_score: 10 }),
        ],
      ];
      for (const [pattern, fn] of bad) {
        await mutate(fn);
        await assert.rejects(validate(), (e: { stderr: string }) => pattern.test(e.stderr), String(pattern));
      }

      await mutate((o) =>
        Object.assign(o.records[0].verify_first!, { source: "=1+1", check_url: "javascript:alert(1)" })
      );
      const hostile = await exportCsv();
      assert.ok(hostile[1].endsWith(",no_website_listed,'=1+1,,,,,"), hostile[1]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("web sellers and sites without lead capture", () => {
  const site = (body: string) =>
    mock.method(globalThis, "fetch", async () => new Response(
      `<html lang="es"><head><title>Clínica</title><meta name="viewport" content="width=device-width"><meta name="description" content="x"></head><body><h1>Clínica</h1><p>${"Texto sobre la clínica. ".repeat(30)}</p><a href="tel:+34910111222">Llamar</a>${body}</body></html>`,
      { headers: { "content-type": "text/html" } }
    ));
  const pitch = async (niche: string) => {
    const { opportunities } = await score([biz(1, { website_url: "https://93.184.215.14/" })], { niche, enriched: true });
    return opportunities.records[0];
  };

  it("pitches website work citing only what the page was seen to lack", async () => {
    site("");
    const rec = await pitch("web design");
    assert.equal(rec.primary_service_id, "lead_web_conversion");
    assert.match(rec.primary_bottleneck, /^No online booking, contact form or WhatsApp found on the website$/);
  });

  it("does not cite a missing form when the page has one", async () => {
    site('<form><input name="name"><input name="email"><button>Enviar</button></form>');
    assert.doesNotMatch((await pitch("web design")).primary_bottleneck, /contact form/);
  });
});
