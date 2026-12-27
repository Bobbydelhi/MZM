import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { benchmarkZone } from "../src/intelligence/cross-signal.js";
import { generateReports, scoreAndPackageOffers } from "../src/intelligence/scoring-and-report.js";
import type { AuditRecord, BusinessBase } from "../src/types.js";
import { auditRecord, business } from "./support.js";

const ids = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `bzm_${from + i}`);
const bizList = (list: string[], over: Partial<BusinessBase> = {}) =>
  list.map((business_id) => business({ business_id, name: business_id, ...over }));
const site = (business_id: string, over: Record<string, unknown> = {}): AuditRecord =>
  auditRecord({
    business_id,
    status: "ok",
    score: 60,
    signals: { has_own_domain: true, booking_tools_detected: [], has_whatsapp: false, ...over },
  });
const unlisted = (business_id: string): AuditRecord =>
  auditRecord({
    business_id,
    status: "not_found",
    score: 0,
    signals: { has_own_domain: false, missing_from_osm_only: true },
  });
const levers = (businesses: BusinessBase[], modules: Parameters<typeof benchmarkZone>[1], opts = {}) =>
  benchmarkZone(businesses, modules, opts).zoneInsights.whitespace_levers;

describe("zone claims and their sample", () => {
  it("counts only websites that were actually read", () => {
    const read = ids(12);
    const other = ids(24, 100);
    const web = [
      ...read.map((id, i) => site(id, { booking_tools_detected: i < 2 ? ["Calendly"] : [], has_whatsapp: i === 0 })),
      ...other.slice(0, 20).map(unlisted),
      auditRecord({ business_id: other[20], status: "blocked", score: null }),
      auditRecord({ business_id: other[21], status: "partial", score: 10, signals: { has_own_domain: true } }),
      auditRecord({ business_id: other[22], status: "not_found", score: 0, signals: { website_points_to_social: true } }),
    ];
    const all = bizList([...read, ...other]);
    const [booking, whatsapp] = levers(all, { web });
    assert.match(booking, /^Only 17% \(2 of 12 websites read; 36 businesses in the zone\) show online booking/);
    assert.match(whatsapp, /^Only 8% \(1 of 12 websites read; 36 businesses in the zone\)/);
    const es = levers(all, { web }, { reportLanguage: "es" });
    assert.match(es[0], /^Solo el 17% \(2 de 12 webs leídas; 36 negocios en la zona\) tiene reserva online/);
  });

  it("does not turn a listed WhatsApp number of an unread website into a website finding", () => {
    const read = ids(10);
    const web = [...read.map((id) => site(id)), unlisted("bzm_x")];
    const all = [...bizList(read), ...bizList(["bzm_x"], { whatsapp_url: "https://wa.me/34600000000" })];
    assert.match(levers(all, { web })[1], /^None of the 10 websites read \(11 businesses in the zone\)/);
  });

  it("makes no claim from a small sample", () => {
    const read = ids(9);
    const extra = ids(30, 100);
    const web = [...read.map((id) => site(id)), ...extra.map(unlisted)];
    assert.deepEqual(levers(bizList([...read, ...extra]), { web }), []);

    const paid = read.map((id) =>
      auditRecord({ business_id: id, signals: { transparency_checked: true, has_active_ads: false } })
    );
    const res = benchmarkZone(bizList(read), { paid }, {});
    assert.deepEqual(res.zoneInsights.whitespace_levers, []);
    assert.equal(res.zoneInsights.paid_saturation_pct, null);

    const reviews = (n: number, count: number) =>
      levers(bizList(ids(n), { review_count_raw: count }), {}, { niche: "NFC review cards" });
    assert.deepEqual(reviews(9, 5), []);
    assert.match(reviews(10, 5)[0], /^10 of 10 businesses with a known review count/);
    assert.deepEqual(reviews(10, 400), []);
  });

  it("keeps unlisted websites out of web medians and comparisons", () => {
    const read = ids(3);
    const extra = ids(5, 100);
    const web = [...read.map((id) => site(id)), ...extra.map(unlisted)];
    const gbp = [...read, ...extra].map((id) => auditRecord({ business_id: id, status: "partial", score: 50 }));
    const { records, zoneInsights } = benchmarkZone(bizList([...read, ...extra]), { web, gbp });
    assert.equal(zoneInsights.peer_groups[0].medians.web, 60);
    for (const id of extra) {
      const rec = records.find((r) => r.business_id === id)!;
      assert.equal((rec.signals.deltas_vs_median as Record<string, unknown>).web, null);
      assert.ok(!rec.gaps.some((g) => g.gap_id === "below_median_web_conversion"));
    }
  });

  it("reports unlisted websites as not evaluated in the dimension summary", () => {
    const read = ids(2);
    const extra = ids(3, 100);
    const businesses = bizList([...read, ...extra]);
    const modules = { web: [...read.map((id) => site(id)), ...extra.map(unlisted)] };
    const { markdown, html } = generateReports({
      zoneQuery: "Zone",
      zoneId: "es-zone",
      countryCode: "ES",
      locale: "es-ES",
      date: "2026-12-27",
      runMode: "quick",
      rawCount: 5,
      dedupedCount: 5,
      discardedCount: 0,
      sources: [],
      businesses,
      opportunities: scoreAndPackageOffers("es-zone", "quick", businesses, modules),
      modules,
    });
    assert.match(markdown, /\| Website & Conversion \(03\) \| 2 \| 60 \|/);
    assert.match(html, /Website &amp; Conversion \(03\)<\/td>\s*<td class="num">2 <span class="muted">\(3 n\/a\)/);
  });
});
