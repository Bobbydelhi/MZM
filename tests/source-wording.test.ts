import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { auditGbpBatch, auditPaidMediaBatch, auditReputationBatch } from "../src/auditors/domain-auditors.js";
import { analyzeAutomationBatch, analyzeFunnelBatch } from "../src/intelligence/cross-signal.js";
import { generateReports, scoreAndPackageOffers } from "../src/intelligence/scoring-and-report.js";
import type { AuditRecord, BusinessBase, ReportLanguage } from "../src/types.js";
import { auditRecord, business, testConfig } from "./support.js";

const OSM = "tier3_osm_overpass_public";
const GOOGLE = "tier1_google_places_api";

/** Statements about Google, reviews or ads that a run with OpenStreetMap and websites cannot support. */
const UNCHECKED_AS_FACT = new RegExp(
  [
    "Missing GBP", "Incomplete GBP", "on GBP", "Low Google Maps visibility", "strong Google reputation",
    "No active paid", "Insufficient review volume", "Inactive social channels", "latest 10 reviews",
    "secundarias en GBP", "incompletos en GBP", "enlazada en GBP", "visibilidad en Google Maps", "reputación en Google", "Sin anuncios activos",
    "Ausencia de captación pagada", "reseñas insuficiente", "Redes inactivas", "últimas 10",
  ].join("|"),
  "i"
);

/** A website that was read, with nothing on it to contact or book. */
function site(id: string, score: number, signals: Record<string, unknown> = {}): AuditRecord {
  return auditRecord({
    business_id: id,
    score,
    signals: {
      has_own_domain: true,
      has_whatsapp: false,
      form_count: 0,
      booking_tools_detected: [],
      crm_or_chat_detected: [],
      analytics_detected: [],
      ad_tags_detected: [],
      ...signals,
    },
  });
}

const HEALTHY = {
  has_whatsapp: true,
  form_count: 1,
  first_form_fields: 3,
  booking_tools_detected: ["Calendly"],
  crm_or_chat_detected: ["Tidio"],
  analytics_detected: ["GA4"],
};

/** Score businesses with the shipped auditors for every module except the website, which is given. */
async function run(
  businesses: BusinessBase[],
  web: AuditRecord[],
  opts: { niche?: string | null; lang?: ReportLanguage; gbp?: AuditRecord[]; reputation?: AuditRecord[] } = {}
) {
  const cfg = testConfig();
  const lang = opts.lang ?? "en";
  const options = { niche: opts.niche ?? null, reportLanguage: lang };
  const gbp = opts.gbp ?? (await auditGbpBatch(businesses, cfg));
  const reputation = opts.reputation ?? (await auditReputationBatch(businesses, cfg));
  const paid = await auditPaidMediaBatch(businesses, web, "GB", cfg);
  const funnel = analyzeFunnelBatch(businesses, { gbp, web, reputation, paid }, options);
  const automation = analyzeAutomationBatch(businesses, { gbp, web, reputation, funnel }, options);
  const modules = { gbp, web, reputation, paid, funnel, automation };
  const opportunities = scoreAndPackageOffers("z", "deep", businesses, modules, options);
  const report = generateReports({
    zoneQuery: "Zone",
    zoneId: "z",
    countryCode: "GB",
    locale: "en-GB",
    date: "2026-12-27",
    runMode: "deep",
    niche: options.niche,
    rawCount: businesses.length,
    dedupedCount: businesses.length,
    discardedCount: 0,
    sources: [OSM],
    businesses,
    opportunities,
    modules,
  });
  return { opportunities, modules, report, rec: opportunities.records[0] };
}

const osmBiz = (over: Partial<BusinessBase> = {}) =>
  business({ address: "1 High Street", website_url: "https://a.example", sources: [OSM], ...over });

const NICHES = [null, "web development", "NFC review cards", "local SEO", "photo and video", "Google Ads", "AI automation"];

describe("visible text names the source that was read", () => {
  for (const lang of ["en", "es"] as const) {
    it(`never states Google, review or ad findings from an OpenStreetMap run (${lang})`, async () => {
      for (const niche of NICHES) {
        for (const [score, signals] of [[20, {}], [60, {}], [90, HEALTHY]] as const) {
          const { opportunities, report } = await run([osmBiz()], [site("bzm_0001", score, signals)], { niche, lang });
          assert.notEqual(opportunities.records[0].priority_tier, "unscorable");
          for (const text of [JSON.stringify(opportunities), report.markdown, report.html]) {
            assert.doesNotMatch(text, UNCHECKED_AS_FACT, `${niche} ${score}`);
          }
        }
      }
    });
  }

  it("says where each listing field was missing, in English and Spanish", async () => {
    const top = async (biz: BusinessBase, lang: ReportLanguage, gbp?: AuditRecord[]) =>
      (await run([biz], [site("bzm_0001", 40)], { lang, gbp })).rec.evidence_gaps_summary[0];
    const gap = (gap_id: string) => [auditRecord({ status: "partial", score: 40, gaps: [{ gap_id, severity: "high", summary: "x" }] })];
    assert.equal(await top(osmBiz(), "en", gap("missing_opening_hours")), "mzm-02: No opening hours listed in OpenStreetMap (unverified on Google)");
    assert.equal(await top(osmBiz(), "es", gap("missing_opening_hours")), "mzm-02: Sin horario indicado en OpenStreetMap (sin verificar en Google)");
    assert.equal(await top(osmBiz({ sources: ["manual_import"] }), "en", gap("missing_phone")), "mzm-02: No phone number listed in the source data (unverified on Google)");
    assert.equal(await top(osmBiz({ sources: [GOOGLE] }), "en", gap("missing_opening_hours")), "mzm-02: Incomplete GBP opening hours");
  });

  it("uses Google wording when the audit read Google, whatever the discovery source", async () => {
    const gaps = [{ gap_id: "missing_opening_hours", severity: "high" as const, summary: "x", evidence_ref: "ev_1" }];
    const read = (source: string, url?: string) =>
      auditRecord({ status: "partial", score: 40, gaps, evidence: [{ evidence_id: "ev_1", source, url, observed_at: "" }] });
    const label = async (gbp: AuditRecord) =>
      (await run([osmBiz()], [site("bzm_0001", 40)], { gbp: [gbp] })).rec.evidence_gaps_summary[0];
    assert.match(await label(read("tier1_google_places_details")), /GBP/);
    assert.match(await label(read("browser", "https://www.google.com/maps/place/A")), /GBP/);
    // The baseline links to a Google Maps search that nobody opened.
    assert.match(await label(read("mzm_01_baseline_partial", "https://google.com/maps/search?q=a")), /OpenStreetMap/);
  });

  it("names the listing in the summary table and says when sources are mixed", async () => {
    const other = osmBiz({ business_id: "bzm_0002", sources: [GOOGLE] });
    const row = (md: string) => md.split("\n").find((l) => l.includes("(02)"))!;
    const web = [site("bzm_0001", 40), site("bzm_0002", 40)];
    assert.match(row((await run([osmBiz()], web)).report.markdown), /^\| OpenStreetMap listing \(02\)/);
    assert.match(row((await run([osmBiz()], web, { lang: "es" })).report.markdown), /^\| Ficha en OpenStreetMap \(02\)/);
    assert.match(row((await run([other], web)).report.markdown), /^\| Google Business Profile \(02\)/);
    const mixed = row((await run([osmBiz(), other], web)).report.markdown);
    assert.match(mixed, /^\| Business listing, partly unverified on Google \(02\)/);
    assert.match(mixed, /partly unverified on Google \(2\) \|$/);
  });

  it("does not report missing ads unless an ad library was consulted", async () => {
    const { modules, rec } = await run([osmBiz()], [site("bzm_0001", 40)]);
    assert.deepEqual(modules.paid[0].gaps.map((g) => g.gap_id), ["missing_conversion_pixel"]);
    assert.doesNotMatch(JSON.stringify(rec), /paid ads detected/);
    // Runs saved before this change still carry the old gap.
    const stored = (signals: Record<string, unknown>) =>
      scoreAndPackageOffers("z", "deep", [osmBiz()], {
        web: [site("bzm_0001", 40)],
        social: [auditRecord()],
        paid: [auditRecord({ signals, gaps: [{ gap_id: "no_active_paid_ads", severity: "low", summary: "x" }] })],
      }).records[0].evidence_gaps_summary;
    assert.deepEqual(stored({ transparency_checked: false, has_active_ads: null }), ["mzm-08: Ad activity not checked"]);
    assert.deepEqual(stored({ transparency_checked: true, has_active_ads: false }), ["mzm-08: No active paid ads detected"]);
  });

  it("credits a rating to Google only when Google supplied it", async () => {
    const angle = async (source: string, lang: ReportLanguage) =>
      (await run([osmBiz({ sources: [source], rating_raw: 4.6, review_count_raw: 60 })], [site("bzm_0001", 40)], { lang })).rec.outreach_angle;
    assert.match(await angle(GOOGLE, "en"), /strong Google reputation \(4\.6★/);
    assert.match(await angle("manual_import", "en"), /strong rating in the source data \(4\.6★/);
    assert.match(await angle("manual_import", "es"), /buena valoración en la fuente de datos \(4\.6★/);
  });

  it("asks for a check instead of stating a weakness when nothing supports one", async () => {
    const nfc = (await run([osmBiz()], [site("bzm_0001", 20)], { niche: "NFC review cards" })).rec;
    if (nfc.primary_service_id === "reputation_reviews") {
      assert.equal(nfc.primary_bottleneck, "Google reviews not checked yet");
      assert.match(nfc.quick_win, /^Check its Google reviews first/);
    }
    const complete = osmBiz({ phone_e164: "+441632960101", opening_hours: { raw: "Mo-Fr 09:00-18:00" }, secondary_categories: ["a", "b"] });
    const web = (await run([complete], [site("bzm_0001", 90, HEALTHY)], { niche: "web development" })).rec;
    assert.equal(web.primary_bottleneck, "No clear problem found in the data checked");
    assert.doesNotMatch(web.outreach_angle, /immediate upside|Direct fit/);
  });

  it("bases the automation pitch on what the website lacks", async () => {
    const pitch = async (signals: Record<string, unknown>, lang: ReportLanguage = "en") =>
      (await run([osmBiz({ phone_e164: "+441632960101", opening_hours: { raw: "Mo-Fr 09:00-18:00" } })], [site("bzm_0001", 60, signals)], { niche: "AI automation", lang })).rec;
    const rec = await pitch({});
    assert.equal(rec.primary_service_id, "ai_whatsapp_automation");
    assert.equal(rec.primary_bottleneck, "No online booking, contact form or WhatsApp found on the website");
    assert.equal((await pitch({ form_count: 1, first_form_fields: 3 })).primary_bottleneck, "No online booking or WhatsApp found on the website");
    assert.equal((await pitch({}, "es")).primary_bottleneck, "La web no muestra reserva online, formulario de contacto ni WhatsApp");
  });
});

describe("Google profile work is suggested only as far as Google was checked", () => {
  const weakGbp = (source: string, status: AuditRecord["status"] = "partial") =>
    auditRecord({ status, score: 20, confidence: 0.5, evidence: [{ evidence_id: "ev_1", source, observed_at: "" }] });
  const baseline = weakGbp("mzm_01_baseline_partial");

  it("puts what the website shows first and keeps the Google profile as a check", async () => {
    for (const niche of ["local SEO", "web development", "AI automation", null]) {
      const { rec } = await run([osmBiz()], [site("bzm_0001", 30)], { niche, gbp: [baseline] });
      assert.notEqual(rec.primary_service_id, "gbp_local_seo", String(niche));
      assert.ok(rec.secondary_service_ids.includes("gbp_local_seo"), String(niche));
      assert.ok(rec.limitations.some((l) => l.startsWith("gbp_local_seo: Google profile not checked yet")));
    }
    const { rec } = await run([osmBiz()], [site("bzm_0001", 30)], { niche: "seo local", lang: "es", gbp: [baseline] });
    assert.equal(rec.primary_service_id, "lead_web_conversion");
    assert.ok(rec.limitations.some((l) => l.startsWith("gbp_local_seo: Perfil de Google aún sin revisar")));
  });

  it("offers the check to local SEO sellers even when the other listing is complete", async () => {
    const complete = osmBiz({ phone_e164: "+441632960101", opening_hours: { raw: "Mo-Fr 09:00-18:00" } });
    const secondary = async (niche: string) =>
      (await run([complete], [site("bzm_0001", 30)], { niche })).rec.secondary_service_ids;
    assert.equal((await secondary("local SEO"))[0], "gbp_local_seo");
    assert.ok(!(await secondary("web development")).includes("gbp_local_seo"));
  });

  it("keeps it first, as a check on Google, only when nothing else is supported", async () => {
    for (const [lang, check] of [["en", /Check Google first/], ["es", /Mira Google primero/]] as const) {
      const { rec } = await run([osmBiz()], [site("bzm_0001", 90, HEALTHY)], { niche: "web development", lang, gbp: [baseline] });
      assert.equal(rec.primary_service_id, "gbp_local_seo");
      assert.match(rec.quick_win, check);
      assert.match(rec.outreach_angle, check);
      assert.doesNotMatch(rec.outreach_angle, /immediate upside|margen inmediato/);
    }
  });

  it("still puts it first when Google itself was read, or a local SEO audit found it weak", async () => {
    const google = await run([osmBiz()], [site("bzm_0001", 30)], { niche: "local SEO", gbp: [weakGbp("tier1_google_places_details")] });
    assert.equal(google.rec.primary_service_id, "gbp_local_seo");
    assert.match(google.rec.primary_bottleneck, /incomplete profile/);
    assert.ok(!google.rec.limitations.some((l) => l.startsWith("gbp_local_seo")));
    const seo = scoreAndPackageOffers("z", "deep", [osmBiz()], {
      gbp: [baseline],
      web: [site("bzm_0001", 30)],
      seo: [auditRecord({ score: 20 })],
    }, { niche: "local SEO" });
    assert.equal(seo.records[0].primary_service_id, "gbp_local_seo");
  });

  it("treats a listing missing from an import as unverified too", async () => {
    const imported = osmBiz({ sources: ["manual_import"], address: null });
    const { rec, modules } = await run([imported], [site("bzm_0001", 30)], { niche: "local SEO" });
    assert.equal(modules.gbp[0].status, "not_found");
    assert.equal(rec.primary_service_id, "lead_web_conversion");
  });

  it("does not let an unverified listing unlock paid ads as the first suggestion", async () => {
    const { rec } = await run([osmBiz()], [site("bzm_0001", 90, HEALTHY)], { niche: "Google Ads", gbp: [baseline] });
    assert.equal(rec.primary_service_id, "gbp_local_seo");
  });
});
