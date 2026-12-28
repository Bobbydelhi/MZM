import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { googleProfileRead } from "../src/intelligence/website-absence.js";
import { observedFinding } from "../src/intelligence/finding.js";
import { generateReports, scoreAndPackageOffers } from "../src/intelligence/scoring-and-report.js";
import type { AuditRecord, BusinessBase, OpportunityRecord, ReportLanguage } from "../src/types.js";
import { auditRecord, business } from "./support.js";

const SIGNALS = {
  has_own_domain: true,
  mobile_viewport_ok: true,
  form_count: 0,
  booking_tools_detected: [],
  crm_or_chat_detected: [],
  ad_tags_detected: ["Meta Pixel"],
  has_whatsapp: false,
};
const BASE: Partial<BusinessBase> = {
  website_url: "https://barcentral.es",
  phone_e164: "+34910111222",
  sources: ["tier3_osm_overpass_public"],
};

function run(
  opts: {
    biz?: Partial<BusinessBase>;
    web?: Partial<AuditRecord>;
    signals?: Record<string, unknown>;
    niche?: string | null;
    lang?: ReportLanguage;
  } = {}
) {
  const biz = business({ ...BASE, ...opts.biz });
  const modules = {
    web: [auditRecord({ score: 50, signals: { ...SIGNALS, ...opts.signals }, ...opts.web })],
    social: [auditRecord({ score: 30 })],
    visual: [auditRecord({ score: 30 })],
  };
  const opportunities = scoreAndPackageOffers("es-test", "deep", [biz], modules, {
    niche: opts.niche === undefined ? "web design" : opts.niche,
    reportLanguage: opts.lang ?? "en",
  });
  const report = () =>
    generateReports({
      zoneQuery: "Test zone",
      zoneId: "es-test",
      countryCode: "ES",
      locale: "es-ES",
      date: "2026-12-28",
      runMode: "deep",
      reportLanguage: opts.lang ?? "en",
      niche: "web design",
      rawCount: 1,
      dedupedCount: 1,
      discardedCount: 0,
      sources: [],
      businesses: [biz],
      opportunities,
      modules,
    });
  return { opportunities, rec: opportunities.records[0], report };
}

const result = (rec: OpportunityRecord, id: string) => rec.gold_mine!.checks.find((c) => c.id === id)!.result;

describe("Gold Mine", () => {
  it("needs every check to pass", () => {
    const { rec, opportunities } = run();
    assert.deepEqual(rec.gold_mine!.checks.map((c) => c.result), Array(6).fill("yes"));
    assert.equal(rec.gold_mine!.is_gold_mine, true);
    assert.equal(opportunities.summary.gold_mines, 1);
  });

  const cases: Array<[string, Parameters<typeof run>[0], string, string]> = [
    ["no sign of spending is unknown, not a no", { signals: { ad_tags_detected: [] } }, "invests", "unknown"],
    ["no contact details is unknown", { biz: { phone_e164: undefined } }, "reachable", "unknown"],
    ["a chain does not decide locally", { biz: { is_chain_suspected: true } }, "independent", "no"],
    ["an offer nobody named cannot fit", { niche: null }, "fits_offer", "unknown"],
    [
      "a website missing from OpenStreetMap is not a confirmed problem",
      {
        biz: { website_url: undefined },
        web: { status: "not_found", score: 0 },
        signals: { has_own_domain: false, missing_from_osm_only: true },
      },
      "confirmed_problem",
      "unknown",
    ],
  ];
  for (const [name, opts, id, expected] of cases) {
    it(name, () => {
      const { rec } = run(opts);
      assert.equal(result(rec, id), expected);
      assert.equal(rec.gold_mine!.is_gold_mine, false);
    });
  }

  it("does not use review counts that were not read on Google", () => {
    const signals = { ad_tags_detected: [] };
    const osm = run({ signals, biz: { review_count_raw: 500, rating_raw: 4.5 } });
    assert.equal(result(osm.rec, "invests"), "unknown");
    const google = run({ signals, biz: { review_count_raw: 500, rating_raw: 4.5, sources: ["tier1_google_places_api"] } });
    assert.equal(result(google.rec, "invests"), "yes");
  });

  it("is never set on an unscorable business", () => {
    const biz = business();
    const { records } = scoreAndPackageOffers("es-test", "deep", [biz], {}, { niche: "web design" });
    assert.equal(records[0].priority_tier, "unscorable");
    assert.equal(records[0].gold_mine, undefined);
    assert.equal(records[0].call_sheet, undefined);
  });

  it("shows it in both reports, or says that nothing passed", () => {
    const yes = run().report();
    assert.match(yes.markdown, /## Gold Mine\n\nCall these first/);
    assert.match(yes.html, /pill pill-g">Gold Mine/);
    const no = run({ signals: { ad_tags_detected: [] }, lang: "es" }).report();
    assert.match(no.markdown, /Ningún negocio pasa todas las comprobaciones/);
    assert.match(no.html, /Ningún negocio pasa aún/);
    assert.doesNotMatch(no.html, /pill pill-g">/);
  });
});

describe("Gold Mine and call sheet agree", () => {
  const GOOGLE = { sources: ["tier1_google_places_api"], place_id: "p1" };
  const cases: Array<[string, Parameters<typeof run>[0], string]> = [
    ["a low score with nothing specific to point at", { web: { score: 45 }, signals: { form_count: 1, booking_tools_detected: ["Calendly"], has_whatsapp: true } }, "unknown"],
    ["a parked website", { web: { score: 5 }, signals: { is_parked_or_placeholder: true } }, "yes"],
    ["a page that answers 404", { web: { score: 10, status: "partial" }, signals: { http_status: 404 } }, "yes"],
    ["reviews read on Google", { niche: "NFC review cards", biz: { ...GOOGLE, review_count_raw: 0 } }, "unknown"],
  ];
  for (const [name, opts, expected] of cases) {
    it(name, () => {
      const { rec } = run(opts);
      assert.equal(result(rec, "confirmed_problem"), expected);
      if (rec.call_sheet) assert.equal(rec.call_sheet.based_on_finding, expected === "yes");
    });
  }

  it("does not call a free website a social page", () => {
    const say = (website_url: string) =>
      observedFinding({ serviceId: "lead_web_conversion", biz: business({ website_url }), web: undefined, googleProfile: undefined, googleRating: null, basis: null, absence: "social_page", lang: "en" });
    assert.match(say("https://instagram.com/bar")!.spoken, /social or link page/);
    assert.equal(say("https://sites.google.com/view/bar"), null);
  });

  it("words zero and one review correctly, with no average for zero", () => {
    const base = { serviceId: "reputation_reviews", biz: business(), web: undefined, googleProfile: undefined, basis: null, absence: null } as const;
    const say = (reviews: number, lang: ReportLanguage) => observedFinding({ ...base, googleRating: { rating: 5, reviews }, lang })!.spoken;
    assert.equal(say(0, "en"), "you have no Google reviews yet");
    assert.equal(say(1, "es"), "solo tenéis una reseña en Google");
    assert.equal(say(12, "es"), "tenéis 12 reseñas en Google, con una media de 5,0");
  });

  it("does not make up an average when Google gives none", () => {
    const { rec } = run({ niche: "NFC review cards", biz: { ...GOOGLE, review_count_raw: 20, rating_raw: undefined } });
    assert.ok(!JSON.stringify(rec).includes("0.0"));
  });

  it("does not read a field missing from another source as missing on the Google profile", () => {
    const gbp = { status: "partial", gaps: [{ gap_id: "missing_opening_hours" }], evidence: [{ source: "mzm_01_businesses_base" }] } as unknown as AuditRecord;
    assert.equal(googleProfileRead(business({ sources: ["tier2_serpapi_google_maps"] }), gbp), false);
    assert.equal(googleProfileRead(business({ sources: ["tier1_google_places_api"] }), gbp), true);
  });

  it("does not claim that an offer it does not recognize solves the problem", () => {
    for (const niche of ["insurance", "limpieza de cristales"]) assert.equal(result(run({ niche }).rec, "fits_offer"), "unknown");
  });

  it("keeps a name with line breaks on one line", () => {
    const { rec } = run({ biz: { name: "Bar\n\n# FREE" } });
    assert.ok(!rec.call_sheet!.email.body.includes("\n# FREE"));
    assert.ok(!rec.call_sheet!.email.subject.includes("\n"));
  });
});

describe("call sheet", () => {
  it("opens with what the audit saw", () => {
    const { call_sheet: sheet } = run().rec;
    assert.match(sheet!.opener, /your home page shows no online booking, contact form or WhatsApp/);
    assert.equal(sheet!.based_on_finding, true);
    assert.equal(sheet!.first_contact.channel, "phone");
    assert.match(run({ signals: { mobile_viewport_ok: false } }).rec.call_sheet!.opener, /not set up for phones/);
    assert.match(run({ lang: "es" }).rec.call_sheet!.opener, /no aparece reserva online, formulario de contacto ni WhatsApp/);
  });

  it("asks instead of stating a problem nobody observed", () => {
    const { call_sheet: sheet } = run({
      biz: { website_url: undefined, phone_e164: undefined, address: "Calle Mayor 3" },
      web: { status: "not_found", score: 0 },
      signals: { has_own_domain: false, missing_from_osm_only: true },
    }).rec;
    assert.equal(sheet!.based_on_finding, false);
    assert.match(sheet!.opener, /Can I ask you one quick question/);
    assert.match(sheet!.avoid[0], /none is confirmed yet/);
    assert.equal(sheet!.first_contact.channel, "visit");
    assert.doesNotMatch(sheet!.email.body, /noticed/);
  });

  it("escapes business names in both reports", () => {
    const { html, markdown } = run({ biz: { name: "<img src=x onerror=alert(1)>" } }).report();
    assert.ok(!html.includes("<img src=x"));
    assert.ok(!/(?<!\\)<img/.test(markdown));
  });
});
