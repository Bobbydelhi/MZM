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
