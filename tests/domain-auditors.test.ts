import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { auditGbpBatch, auditPaidMediaBatch, auditReputationBatch } from "../src/auditors/domain-auditors.js";
import type { AuditRecord, BusinessBase } from "../src/types.js";
import { auditRecord, business, stubFetch, testConfig } from "./support.js";

afterEach(() => mock.restoreAll());

const gapIds = (r: AuditRecord) => r.gaps.map((g) => g.gap_id);

describe("paid media honesty", () => {
  const withPixel = [auditRecord({ signals: { ad_tags_detected: ["Meta Pixel"] } })];
  const paid = async (biz: BusinessBase, connectors = {}, web: AuditRecord[] = withPixel) =>
    (await auditPaidMediaBatch([biz], web, "ES", testConfig(connectors)))[0];

  it("does not say pixels are missing when one was found", async () => {
    const rec = await paid(business({ website_url: "https://barcentral.es" }));
    assert.equal(rec.signals.has_meta_pixel, true);
    assert.equal(rec.signals.has_active_ads, null, "no ad library was checked");
    assert.ok(!rec.gaps.some((g) => /no ad tracking pixels/i.test(g.summary)));
  });

  it("does not attribute another advertiser's Meta ads to the business", async () => {
    stubFetch(() => Response.json({ data: [{ id: "1", page_name: "Cervezas Del Norte" }] }));
    const rec = await paid(business({ website_url: "https://barcentral.es" }), { metaAdLibraryToken: "t" });
    assert.equal(rec.signals.has_active_ads, false);
    assert.equal(rec.signals.meta_active_ads_count, 0);
  });

  it("counts Meta ads published by the business page, ignoring accents and suffixes", async () => {
    stubFetch(() =>
      Response.json({ data: [{ id: "1", page_name: "Clinica Peñon Málaga" }, { id: "2", page_name: "Otra Clínica" }] })
    );
    const rec = await paid(business({ name: "Clínica Peñón" }), { metaAdLibraryToken: "t" });
    assert.equal(rec.signals.meta_active_ads_count, 1);
    assert.equal(rec.signals.has_active_ads, true);
  });

  it("treats a full page of unrelated Meta ads as inconclusive", async () => {
    stubFetch((url) => {
      const limit = Number(new URL(url).searchParams.get("limit"));
      return Response.json({ data: Array.from({ length: limit }, (_, i) => ({ id: String(i), page_name: "Someone Else" })) });
    });
    const rec = await paid(business(), { metaAdLibraryToken: "t" });
    assert.equal(rec.signals.meta_active_ads_count, null);
  });

  it("only counts Google ads that point to the business domain", async () => {
    const ads = [{ link: "https://rival.es/oferta" }];
    stubFetch(() => Response.json({ ads }));
    const biz = business({ website_url: "https://www.barcentral.es/menu" });
    assert.equal((await paid(biz, { serpApiKey: "k" })).signals.google_active_ads_observed, false);
    ads.push({ link: "https://reservas.barcentral.es/" });
    assert.equal((await paid(biz, { serpApiKey: "k" })).signals.google_active_ads_observed, true);
  });

  it("does not credit Facebook's own ads to a business whose website is a Facebook page", async () => {
    stubFetch(() => Response.json({ ads: [{ link: "https://www.facebook.com/business/ads" }] }));
    const rec = await paid(business({ website_url: "https://facebook.com/barcentral" }), { serpApiKey: "k" });
    assert.equal(rec.signals.has_active_ads, null);
  });

  it("does not claim zero ads when the ad library request fails", async () => {
    stubFetch(() => new Response("denied", { status: 403 }));
    const rec = await paid(business(), { metaAdLibraryToken: "t" });
    assert.equal(rec.signals.has_active_ads, null);
    assert.equal(rec.signals.transparency_checked, false);
  });
});

describe("claims match the source that was checked", () => {
  const OSM = "tier3_osm_overpass_public";
  const GOOGLE = "tier1_google_places_api";
  /** Anything stated about Google by a run that only read OpenStreetMap or an import. */
  const GOOGLE_AS_FACT = /(on|from) (Google Business Profile|GBP)|Google rating|\bno website\)/i;
  const bare = (sources: string[], over: Partial<BusinessBase> = {}) => business({ address: "Calle Sol 1", sources, ...over });
  const texts = (r: AuditRecord) => [...r.gaps.map((g) => g.summary), ...r.evidence.map((e) => e.note ?? "")].join("\n");

  it("names OpenStreetMap, not Google, for OSM-only gaps", async () => {
    const [rec] = await auditGbpBatch([bare([OSM])], testConfig());
    assert.deepEqual(gapIds(rec), [
      "missing_opening_hours",
      "missing_phone",
      "missing_website_on_gbp",
    ]);
    for (const gap of rec.gaps) assert.match(gap.summary, /OpenStreetMap.*unverified/, gap.gap_id);
    assert.match(rec.evidence[0].note ?? "", /Google Business Profile was not checked/);
    assert.doesNotMatch(texts(rec), GOOGLE_AS_FACT);
    assert.equal(rec.signals.has_maps_listing, null, "nobody looked for a Maps listing");
  });

  it("does not count secondary categories for OpenStreetMap, which has no such field", async () => {
    const full = { phone_e164: "+441632960101", website_url: "https://a.example", opening_hours: { raw: "Mo-Fr 09:00-18:00" } };
    const one = async (source: string, over: Partial<BusinessBase> = {}) =>
      (await auditGbpBatch([bare([source], { ...full, ...over })], testConfig()))[0];
    const osm = await one(OSM, { secondary_categories: ["dentist"] });
    assert.deepEqual(osm.gaps, []);
    assert.equal(osm.signals.secondary_category_count, null);
    assert.equal(osm.score, 92, "55 of 60 points: only WhatsApp is not listed");
    assert.equal((await one(OSM, { secondary_categories: ["a", "b"] })).score, 92, "extra tags earn nothing either");
    const google = await one(GOOGLE);
    assert.deepEqual(gapIds(google), ["missing_secondary_categories"]);
    assert.equal(google.score, 73, "55 of 75 points");
  });

  it("names the source data for imported records", async () => {
    const [rec, empty] = await auditGbpBatch([bare(["manual_import"]), business({ sources: ["manual_import"] })], testConfig());
    for (const gap of [...rec.gaps, ...empty.gaps]) assert.match(gap.summary, /source data.*unverified/, gap.gap_id);
  });

  it("keeps Google wording when Google data was read", async () => {
    const [rec] = await auditGbpBatch([bare([GOOGLE], { place_id: "p1" })], testConfig());
    assert.equal(rec.signals.has_maps_listing, true);
    assert.ok(rec.gaps.some((g) => g.summary === "No website listed on the Google profile"));
    stubFetch(() => Response.json({ id: "p1" }));
    const [checked] = await auditGbpBatch([bare([OSM], { place_id: "p1" })], testConfig({ googlePlacesKey: "k" }));
    assert.doesNotMatch(texts(checked), /OpenStreetMap|unverified/);
  });

  it("does not report a missing UTM on a Google link nobody saw", async () => {
    const utm = async (source: string) =>
      gapIds((await auditGbpBatch([bare([source], { website_url: "https://a.es", website_has_utm_raw: false })], testConfig()))[0])
        .includes("gbp_website_missing_utm");
    assert.equal(await utm(OSM), false);
    assert.equal(await utm(GOOGLE), true);
  });

  it("explains why ad tags were not scanned", async () => {
    const paid = async (biz: BusinessBase, web: AuditRecord, connectors = {}) =>
      (await auditPaidMediaBatch([biz], [web], "ES", testConfig(connectors)))[0];
    const notFound = auditRecord({ status: "not_found", score: 0, signals: { has_own_domain: false, missing_from_osm_only: true } });
    const osm = await paid(bare([OSM]), notFound);
    assert.match(texts(osm), /Ad tags: not scanned \(No website listed in OpenStreetMap \(unverified\)\)/);
    assert.doesNotMatch(texts(osm), GOOGLE_AS_FACT);

    const google = await paid(bare([GOOGLE]), auditRecord({ status: "not_found", score: 0, signals: { has_own_domain: false } }));
    assert.doesNotMatch(texts(google), /No ad tracking pixels detected/);
    assert.equal(google.signals.has_meta_pixel, null);

    stubFetch(() => Response.json({ data: [] }));
    const blocked = await paid(
      bare([OSM], { website_url: "https://a.es" }),
      auditRecord({ status: "blocked", score: null }),
      { metaAdLibraryToken: "t" }
    );
    assert.match(texts(blocked), /Ad tags: not scanned \(website audit: blocked\)/);
    assert.equal(blocked.signals.has_meta_pixel, null);
    assert.equal(blocked.signals.has_google_ads_tag, null);
  });

  it("only calls a rating a Google rating when it came from Google", async () => {
    const rating = async (source: string) =>
      (await auditReputationBatch([bare([source], { rating_raw: 3.5, review_count_raw: 50 })], testConfig()))[0].gaps[0].summary;
    assert.match(await rating(GOOGLE), /^Average Google rating is 3\.5/);
    assert.match(await rating("manual_import"), /^Average rating in the source data is 3\.5/);
  });
});

describe("GBP and reputation audits", () => {
  it("detects published hours in both OSM and Google shapes, and reports them missing otherwise", async () => {
    const audit = async (opening_hours?: Record<string, unknown>) =>
      (await auditGbpBatch([business({ address: "Calle Sol 1", opening_hours })], testConfig()))[0];
    for (const hours of [{ raw: "Mo-Fr 09:00-18:00" }, { weekdayDescriptions: ["Monday: 9:00 AM – 5:00 PM"] }]) {
      const rec = await audit(hours);
      assert.equal(rec.signals.hours_complete, true);
      assert.deepEqual(rec.signals.opening_hours, hours);
      assert.ok(!gapIds(rec).includes("missing_opening_hours"));
    }
    for (const hours of [undefined, {}]) {
      const rec = await audit(hours);
      assert.equal(rec.signals.opening_hours, null);
      assert.ok(gapIds(rec).includes("missing_opening_hours"));
    }
  });

  it("is complete when Google was read, so its hours can count as verified", async () => {
    const hours = { weekdayDescriptions: ["Monday: 9:00 AM – 5:00 PM"] };
    stubFetch(() => Response.json({ id: "p1", regularOpeningHours: hours }));
    const [rec] = await auditGbpBatch([business({ place_id: "p1" })], testConfig({ googlePlacesKey: "k" }));
    assert.equal(rec.status, "ok");
    assert.deepEqual(rec.signals.opening_hours, hours);
  });

  it("falls back to baseline data without leaking the API key when Places fails", async () => {
    stubFetch(() => {
      throw new Error("connect failed https://places.googleapis.com/?key=SECRET123");
    });
    const [rec] = await auditGbpBatch(
      [business({ place_id: "p1", phone_e164: "+34910111222" })],
      testConfig({ googlePlacesKey: "SECRET123" })
    );
    assert.equal(rec.status, "partial");
    assert.ok(!JSON.stringify(rec).includes("SECRET123"));
  });

  it("returns no reputation score without rating data", async () => {
    const [rec] = await auditReputationBatch([business()], testConfig());
    assert.equal(rec.status, "unavailable");
    assert.equal(rec.score, null);
  });

  it("reads complaints only from negative reviews", async () => {
    const text = { text: "Nadie contesta el teléfono" };
    const audit = async (rating: number) => {
      stubFetch(() => Response.json({ rating: 4.5, userRatingCount: 80, reviews: [{ rating, text }] }));
      const [rec] = await auditReputationBatch([business({ place_id: "p1" })], testConfig({ googlePlacesKey: "k" }));
      mock.restoreAll();
      return rec;
    };
    assert.deepEqual((await audit(1)).signals.operational_pain_signals, ["unanswered_phone"]);
    assert.deepEqual((await audit(5)).signals.operational_pain_signals, []);
  });
});
