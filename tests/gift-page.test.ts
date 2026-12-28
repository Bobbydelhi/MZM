import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { giftIdeas, renderGiftPage, writeGiftPages, type GiftInput } from "../src/reporting/gift-page.js";
import type { OpportunitiesEnvelope } from "../src/types.js";
import { auditRecord, business, testConfig } from "./support.js";

const GOOD_SITE = {
  mobile_viewport_ok: true,
  form_count: 1,
  booking_tools_detected: ["Calendly"],
  has_whatsapp: true,
  has_tel_link: true,
  https_valid: true,
  meta_description_present: true,
};
const input = (signals = {}, over: Partial<GiftInput> = {}): GiftInput => ({
  biz: business({ website_url: "https://bar.example", phone_e164: "+34910111222", sources: ["tier3_osm_overpass_public"] }),
  web: auditRecord({ signals: { ...GOOD_SITE, ...signals } }),
  gbp: undefined,
  rep: undefined,
  service: "lead_web_conversion",
  lang: "en",
  ...over,
});
const seen = (i: GiftInput) => giftIdeas(i).map((idea) => idea.seen);

describe("gift ideas", () => {
  it("says nothing when nothing was seen", () => {
    assert.deepEqual(seen(input()), []);
    assert.deepEqual(seen(input({}, { web: undefined })), []);
    for (const status of ["blocked", "error", "partial"] as const) {
      assert.deepEqual(seen(input({}, { web: auditRecord({ status, signals: { mobile_viewport_ok: false, https_valid: false } }) })), []);
    }
  });

  it("does not take a field missing from OpenStreetMap as missing on Google", () => {
    const gbp = auditRecord({
      status: "partial",
      gaps: [{ gap_id: "missing_opening_hours", severity: "high", summary: "" }],
      evidence: [{ evidence_id: "ev_1", source: "mzm_01_baseline_partial", observed_at: "" }],
    });
    assert.deepEqual(seen(input({}, { gbp, biz: business({ sources: ["tier3_osm_overpass_public"], review_count_raw: 0 }) })), []);
    const google = business({ sources: ["tier1_google_places_api"], review_count_raw: 1 });
    assert.deepEqual(seen(input({}, { gbp, biz: google })), ["Your Google profile shows no opening hours.", "You have one Google review."]);
  });

  it("keeps three at most, starting with what the pitch is about", () => {
    const all = input({ mobile_viewport_ok: false, form_count: 0, booking_tools_detected: [], has_whatsapp: false, has_tel_link: false, https_valid: false, meta_description_present: false });
    assert.equal(seen(all).length, 3);
    assert.match(seen(all)[0], /not set up for phones/);
    assert.match(seen({ ...all, service: "gbp_local_seo" })[0], /description for search engines/);
  });
});

describe("gift page", () => {
  it("escapes outside text and never states a loss", () => {
    const i = input({ mobile_viewport_ok: false });
    i.biz = { ...i.biz, name: `Bar <script>alert(1)</script>"`, address: "<img src=x onerror=1>", website_url: "javascript:alert(1)" };
    for (const lang of ["en", "es"] as const) {
      const html = renderGiftPage({ ...i, lang, ideas: giftIdeas({ ...i, lang }), date: "2026-12-28" });
      assert.ok(!/<script|<img|javascript:/i.test(html));
      assert.ok(!/losing|perd[eé]is|perdiendo/i.test(html));
      assert.match(html, lang === "es" ? /No es vuestra web actual/ : /This is not your current website/);
      assert.ok(!/<[a-z][^>]*\ssrc=|<link/i.test(html), "no external requests");
    }
  });
});

describe("writing gift pages", () => {
  it("writes only leads with a call sheet and an idea, and leaves saved PDFs alone", async () => {
    const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-gift-"));
    try {
      const runDir = path.join(outputDir, "zone", "2026-12-28");
      await fs.mkdir(path.join(runDir, "gifts"), { recursive: true });
      await fs.writeFile(path.join(runDir, "gifts", "old.html"), "old");
      await fs.writeFile(path.join(runDir, "gifts", "mine.pdf"), "pdf");
      const ids = ["../../evil", "no_sheet", "nothing_seen"];
      const businesses = ids.map((business_id) => business({ business_id, name: "Peluquería Ñandú", website_url: "https://a.example" }));
      const records = ids.map((business_id) => ({ business_id, primary_service_id: "lead_web_conversion", ...(business_id === "no_sheet" ? {} : { call_sheet: {} }) }));
      const web = ids.map((business_id) => auditRecord({ business_id, signals: { ...GOOD_SITE, mobile_viewport_ok: business_id === "nothing_seen" } }));
      const opportunities = { records } as unknown as OpportunitiesEnvelope;
      await writeGiftPages(opportunities, businesses, { web }, { runDir, date: "2026-12-28", lang: "es" }, { ...testConfig(), outputDir });
      assert.deepEqual(opportunities.records.map((r) => r.gift_page), ["gifts/evil-peluqueria-nandu.html", undefined, undefined]);
      assert.deepEqual((await fs.readdir(path.join(runDir, "gifts"))).sort(), ["evil-peluqueria-nandu.html", "mine.pdf"]);
    } finally {
      await fs.rm(outputDir, { recursive: true, force: true });
    }
  });
});
