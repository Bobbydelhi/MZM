import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { categoryNote } from "../src/reporting/attack-and-html.js";
import { generateReports, scoreAndPackageOffers } from "../src/intelligence/scoring-and-report.js";
import type { AuditRecord, BusinessBase, ReportLanguage } from "../src/types.js";
import { auditRecord, business } from "./support.js";

const OSM = "tier3_osm_overpass_public";
const scored = (id: string, score: number) => ({
  biz: business({ business_id: id, name: id, website_url: "https://example.org", sources: [OSM] }),
  score,
});
const lead = (id: string): BusinessBase =>
  business({ business_id: id, name: id, website_url: null, sources: [OSM] });

function render(
  opts: {
    niche?: string | null;
    lang?: ReportLanguage;
    scoredList?: ReturnType<typeof scored>[];
    leads?: BusinessBase[];
    coverage?: { pct: number; done: number; planned: number };
  } = {}
) {
  const { niche = null, lang = "en", scoredList = [], leads = [], coverage } = opts;
  const businesses = [...leads, ...scoredList.map((s) => s.biz)];
  const recs = (f: (id: string, score: number) => Partial<AuditRecord>) =>
    scoredList.map((s) => auditRecord({ business_id: s.biz.business_id, score: s.score, ...f(s.biz.business_id, s.score) }));
  const modules = { gbp: recs(() => ({})), web: recs(() => ({})), reputation: recs(() => ({})), paid: recs(() => ({})) };
  const opportunities = scoreAndPackageOffers("z", "deep", businesses, modules, { niche, reportLanguage: lang });
  const { html } = generateReports({
    zoneQuery: "Zone",
    zoneId: "z",
    countryCode: "ES",
    locale: "es-ES",
    date: "2026-12-27",
    runMode: "deep",
    reportLanguage: lang,
    niche,
    rawCount: businesses.length + 2,
    dedupedCount: businesses.length,
    discardedCount: 2,
    coveragePct: coverage?.pct,
    gridCellsCompleted: coverage?.done,
    gridCellsPlanned: coverage?.planned,
    sources: [OSM],
    businesses,
    opportunities,
    modules,
  });
  const rows = [...html.matchAll(/<tr data-id="([^"]*)" data-tier="([^"]*)" data-priority="([^"]*)"/g)].map((m) => ({
    id: m[1],
    tier: m[2],
    priority: m[3],
  }));
  return { html, rows, opportunities };
}

describe("tracker first impression", () => {
  it("tells apart a category nobody could search from one with no businesses", () => {
    assert.equal(categoryNote([], [], "en"), null);
    assert.match(categoryNote(["lawyer"], ["dentist"], "en")!, /Could not search for lawyer.*not mean there are none.*missing for dentist.*again later/);
    assert.match(categoryNote(["abogado"], undefined, "es")!, /No se pudo buscar abogado/);
  });

  it("gives verify_first leads Medium priority only when a website or app is for sale", () => {
    const leads = [lead("v1")];
    for (const niche of ["web development", "mobile app", "desarrollo web"]) {
      const { rows, html, opportunities } = render({ niche, leads });
      assert.deepEqual(rows, [{ id: "v1", tier: "unscorable", priority: "Medium" }], niche);
      assert.match(html, /<option value="Medium" selected>/);
      assert.equal(opportunities.records[0].opportunity_score, null);
    }
    for (const niche of [null, "NFC review cards", "office cleaning"]) {
      assert.equal(render({ niche, leads }).rows[0].priority, "Low", String(niche));
    }
  });

  it("keeps other unscorable records Low and lists rows by priority", () => {
    const chain = business({ business_id: "chain", name: "chain", website_url: null, is_chain_suspected: true });
    const { rows } = render({
      niche: "web development",
      leads: [chain, lead("v1")],
      scoredList: [scored("weak", 95), scored("strong", 5)],
    });
    assert.equal(rows.find((r) => r.id === "chain")!.priority, "Low");
    const rank = { High: 0, Medium: 1, Low: 2 } as Record<string, number>;
    const order = rows.map((r) => rank[r.priority]);
    assert.deepEqual(order, [...order].sort());
    assert.equal(rows[0].id, "strong");
    assert.equal(rows[rows.length - 1].id, "chain");
  });

  it("explains the counts, including that verify_first is part of unscorable", () => {
    const chain = business({ business_id: "chain", name: "chain", website_url: null, is_chain_suspected: true });
    const { html } = render({ leads: [lead("v1"), chain] });
    assert.match(html, /4 found, 2 discarded/);
    assert.match(html, /data-kpi-tier="unscorable".*Includes 1 to verify first/);
    assert.ok(html.indexOf('data-kpi-tier="verify_first"') < html.indexOf('data-kpi-tier="unscorable"'));
    // Without any A or B lead, the next step for these leads is visible from the start.
    assert.match(html, /id="vf-note" data-always="1"/);
    assert.match(render({ leads: [lead("v1")], scoredList: [scored("s", 5)] }).html, /id="vf-note" data-always=""/);
  });

  it("shows measured coverage and hides the tile when discovery did not measure it", () => {
    const { html } = render({ coverage: { pct: 80, done: 4, planned: 5 } });
    assert.match(html, /80%<\/div><div class="k">Search coverage<\/div><div class="s">4 of 5 searches answered/);
    assert.match(render({ coverage: { pct: 0, done: 0, planned: 5 } }).html, />0%<\/div>/);
    const none = render().html;
    assert.doesNotMatch(none, /Search coverage|N\/A/);
  });

  it("says there are no businesses instead of blaming the filters on an empty run", () => {
    assert.match(render().html, /No businesses found for this search/);
    assert.match(render({ lang: "es" }).html, /No se encontraron negocios en esta búsqueda/);
    assert.match(render({ leads: [lead("v1")] }).html, /No matching leads/);
  });

  it("labels controls in the report language and writes each playbook label once", () => {
    const { html } = render({ lang: "es", scoredList: [scored("s", 5)] });
    assert.match(html, /aria-label="Prioridad de s"/);
    assert.match(html, /aria-label="Estado de s"/);
    assert.match(html, /aria-label="Notas de s"/);
    assert.doesNotMatch(html, /Objeción:<\/strong> Objeción:/);
    assert.doesNotMatch(render({ scoredList: [scored("s", 5)] }).html, /Objection:<\/strong> Objection:/);
  });

  it("saves notes under the business, not under its position in the run", () => {
    const keyOf = (html: string, id: string) => new RegExp(`data-id="${id}"[^>]* data-key="([^"]*)"`).exec(html)?.[1];
    const biz = (business_id: string, name: string, lat: number) =>
      business({ business_id, name, lat, lng: -3.7, website_url: null, sources: [OSM] });
    const first = render({ leads: [biz("bzm_0001", "Uno", 40.1), biz("bzm_0002", "Dos", 40.2)] }).html;
    const second = render({ leads: [biz("bzm_0001", "Dos", 40.2), biz("bzm_0002", 'X"><script>', 40.3)] }).html;
    assert.ok(keyOf(first, "bzm_0002"));
    assert.equal(keyOf(second, "bzm_0001"), keyOf(first, "bzm_0002"));
    assert.notEqual(keyOf(second, "bzm_0001"), keyOf(first, "bzm_0001"));
    assert.doesNotMatch(second, /X"><script>/);
    // Practices with the same name in one building
    const same = [1, 2, 3, 4].map((n) => ({ ...biz(`bzm_000${n}`, "Dentiste", 40.1), phone_e164: n < 3 ? `+21252300000${n}` : null }));
    const { html } = render({ leads: same });
    assert.equal(new Set(same.map((b) => keyOf(html, b.business_id))).size, 4);
    // Without a phone, the street tells them apart, whatever else the next run finds
    const at = (id: string, address: string) => ({ ...biz(id, "Dentiste", 40.1), phone_e164: null, address });
    const one = render({ leads: [at("bzm_0001", "Calle Dos 4")] }).html;
    const two = render({ leads: [at("bzm_0001", "Calle Cero 9"), at("bzm_0002", "Calle Dos 4")] }).html;
    assert.equal(keyOf(two, "bzm_0002"), keyOf(one, "bzm_0001"));
    assert.notEqual(keyOf(two, "bzm_0001"), keyOf(one, "bzm_0001"));
  });

  it("labels each field for the phone layout and warns when changes cannot be saved", () => {
    const { html } = render({ lang: "es", leads: [lead("v1")] });
    assert.match(html, /class="col-status" data-label="Estado"/);
    assert.match(html, /id="save-warn" role="alert" hidden>Este navegador no guarda tus cambios/);
  });
});
