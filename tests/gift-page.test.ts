import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it, mock } from "node:test";
import { giftIdeas, renderGiftPage, writeGiftPages, type GiftInput } from "../src/reporting/gift-page.js";
import { auditSingleWebsite } from "../src/auditors/website-auditor.js";
import type { OpportunitiesEnvelope } from "../src/types.js";
import { PUBLIC_ORIGIN, auditRecord, business, stubFetch, testConfig } from "./support.js";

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

describe("contact advice", () => {
  const none = { form_count: 0, booking_tools_detected: [], has_whatsapp: false };
  it("appears only when the home page offers no way in", () => {
    assert.match(seen(input(none))[0], /no online booking, contact form or WhatsApp/);
    for (const one of [{ form_count: 1 }, { has_whatsapp: true }, { booking_link_seen: true }, { contact_page_link_seen: true }, { crm_or_chat_detected: ["Tawk.to"] }]) {
      assert.deepEqual(seen(input({ ...none, ...one })), []);
    }
  });

  it("recognizes booking and contact links from any provider", async () => {
    const audit = async (body: string) => {
      stubFetch(() => new Response(`<html><head><title>Bar</title></head><body><h1>Bar Central</h1><p>${"Fresh food every day. ".repeat(20)}</p>${body}</body></html>`, { headers: { "Content-Type": "text/html" } }));
      const { signals } = await auditSingleWebsite(business({ website_url: PUBLIC_ORIGIN }), testConfig(), false);
      mock.restoreAll();
      return [signals.booking_link_seen, signals.contact_page_link_seen, signals.has_tel_link];
    };
    assert.deepEqual(await audit('<a href="/book">Book online</a><a href="TEL:+34910111222">Call</a>'), [true, false, true]);
    assert.deepEqual(await audit('<a href="https://x.example/r">Pide tu cita</a><a href="/es/contacto">Dónde estamos</a>'), [true, true, false]);
    assert.deepEqual(await audit('<a href="https://facebook.com/bar">Facebook</a><a href="tel:+34910111222">Call to reserve</a>'), [false, false, true]);
  });
});

describe("gift page", () => {
  it("does not call a page builder a social page", () => {
    const social = (website_url: string) =>
      seen(input({}, { biz: business({ website_url }), web: auditRecord({ status: "not_found", signals: { has_own_domain: false, website_points_to_social: true } }) }));
    assert.equal(social("https://www.instagram.com/bar").length, 1);
    assert.deepEqual(social("https://sites.google.com/view/bar"), []);
  });

  it("shows no raw category", () => {
    const page = (biz: object, lang: "en" | "es") => renderGiftPage({ ...input({ mobile_viewport_ok: false }), biz: business(biz), ideas: giftIdeas(input({ mobile_viewport_ok: false })), date: "2026-12-28", lang });
    const google = { primary_category: "beauty_salon", sources: ["tier1_google_places_api"] };
    assert.match(page(google, "en"), /<span>Beauty salon<\/span>/);
    assert.ok(!/beauty/i.test(page(google, "es")));
    assert.ok(!/unknown/i.test(page({ primary_category: "unknown" }, "en")));
  });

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
  const lead = (business_id: string, based_on_finding = true) => ({
    business_id,
    name: business_id,
    priority_tier: "B",
    primary_service_id: "lead_web_conversion",
    call_sheet: { based_on_finding },
  });
  async function inRun(check: (write: (records: object[]) => Promise<OpportunitiesEnvelope>, runDir: string, outputDir: string) => Promise<void>) {
    const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-gift-"));
    const runDir = path.join(outputDir, "zone", "2026-12-28");
    await fs.mkdir(runDir, { recursive: true });
    const write = async (records: object[]) => {
      const opportunities = { records, summary: { warnings: [] } } as unknown as OpportunitiesEnvelope;
      const ids = opportunities.records.map((r) => r.business_id);
      const businesses = ids.map((business_id) => business({ business_id, name: "Peluquería Ñandú", website_url: "https://a.example" }));
      const web = ids.map((business_id) => auditRecord({ business_id, signals: { ...GOOD_SITE, mobile_viewport_ok: business_id === "nothing_seen" } }));
      await writeGiftPages(opportunities, businesses, { web }, { runDir, date: "2026-12-28", lang: "es" }, { ...testConfig(), outputDir });
      await fs.writeFile(path.join(runDir, "opportunities.json"), JSON.stringify(opportunities));
      return opportunities;
    };
    try {
      await check(write, runDir, outputDir);
    } finally {
      await fs.rm(outputDir, { recursive: true, force: true });
    }
  }
  const files = async (runDir: string) => (await fs.readdir(path.join(runDir, "gifts"))).sort();

  it("needs a confirmed problem and an idea", async () => {
    await inRun(async (write, runDir) => {
      const { records } = await write([lead("../../evil"), lead("unconfirmed", false), lead("nothing_seen")]);
      assert.deepEqual(records.map((r) => r.gift_page), ["gifts/evil-peluqueria-nandu.html", undefined, undefined]);
      assert.deepEqual(await files(runDir), ["evil-peluqueria-nandu.html"]);
    });
  });

  it("removes its own old pages and nothing else", async () => {
    await inRun(async (write, runDir) => {
      await write([lead("a"), lead("b")]);
      await fs.writeFile(path.join(runDir, "gifts", "my-copy.html"), "mine");
      await write([lead("b")]);
      assert.deepEqual(await files(runDir), ["b-peluqueria-nandu.html", "my-copy.html"]);
    });
  });

  it("goes on with a warning when the pages cannot be written", async () => {
    await inRun(async (write, runDir) => {
      await fs.writeFile(path.join(runDir, "gifts"), "a file");
      const result = await write([lead("a")]);
      assert.equal(result.records[0].gift_page, undefined);
      assert.match(result.summary.warnings.join(), /ENOTDIR/);
    });
  });

  it("does not follow a link into another run", { skip: process.platform === "win32" }, async () => {
    await inRun(async (write, runDir, outputDir) => {
      const other = path.join(outputDir, "other", "2026-12-28");
      await fs.mkdir(other, { recursive: true });
      await fs.writeFile(path.join(other, "report.html"), "other");
      await fs.symlink(other, path.join(runDir, "gifts"));
      assert.equal((await write([lead("a")])).summary.warnings.length, 1);
      assert.deepEqual(await fs.readdir(other), ["report.html"]);
    });
  });
});
