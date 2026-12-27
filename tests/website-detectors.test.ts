import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { auditSingleWebsite } from "../src/auditors/website-auditor.js";
import type { AuditRecord } from "../src/types.js";
import { business, PUBLIC_ORIGIN, stubFetch, testConfig } from "./support.js";

afterEach(() => mock.restoreAll());

const FILLER = "<p>Family restaurant serving seasonal food since 1980.</p>".repeat(60);
const page = (body: string, head = "<title>Restaurante El Puerto</title>") =>
  `<!DOCTYPE html><html lang="es"><head>${head}</head><body>${body}${FILLER}</body></html>`;

async function audit(
  body: string,
  init: ResponseInit = {},
  url = `${PUBLIC_ORIGIN}/`
): Promise<AuditRecord> {
  stubFetch(() => new Response(body, { headers: { "content-type": "text/html" }, ...init }));
  return auditSingleWebsite(business({ website_url: url }), testConfig(), false);
}

const gapIds = (r: AuditRecord) => r.gaps.map((g) => g.gap_id);

describe("booking detection", () => {
  const platforms: Array<[string, string]> = [
    ["https://calendly.com/elpuerto/30min", "Calendly"],
    ["https://www.treatwell.es/establecimiento/x/", "Treatwell"],
    ["https://www.thefork.es/restaurante/x", "TheFork"],
    ["https://module.covermanager.com/reserve/x", "CoverManager"],
    ["https://cal.com/elpuerto", "Cal.com"],
  ];
  for (const [url, label] of platforms) {
    it(`finds ${label}`, async () => {
      const rec = await audit(page(`<a href="${url}">Reservar</a>`));
      assert.deepEqual(rec.signals.booking_tools_detected, [label]);
      assert.ok(!gapIds(rec).includes("missing_booking_cta"));
    });
  }

  it("is not fooled by lookalike domains or plain mentions", async () => {
    const rec = await audit(
      page('<a href="https://notcalendly.com/x">a</a><a href="https://medical.com/x">b</a><p>We do not use Calendly.</p>')
    );
    assert.deepEqual(rec.signals.booking_tools_detected, []);
    assert.ok(gapIds(rec).includes("missing_booking_cta"));
  });
});

describe("contact detection", () => {
  it("finds WhatsApp links and widgets", async () => {
    const link = await audit(page('<a href="https://wa.me/34600111222">WhatsApp</a>'));
    assert.equal(link.signals.whatsapp_url_detected, "https://wa.me/34600111222");
    const widget = await audit(page('<div class="joinchat"></div>'));
    assert.equal(widget.signals.has_whatsapp, true);
    assert.equal(widget.signals.whatsapp_url_detected, null);
  });

  for (const href of [
    "https://api.whatsapp.com/send?phone=34600111222&text=Hola",
    "whatsapp://send?phone=+34600111222",
    "https://web.whatsapp.com/send?phone=34600111222",
    "https://wa.me/message/ABCDEF1234",
    "//wa.me/34600111222",
  ]) {
    it(`counts ${href} as a WhatsApp contact`, async () => {
      const rec = await audit(page(`<a href="https://wa.me/?text=share">Share</a><a href="${href}">WhatsApp</a>`));
      assert.equal(rec.signals.has_whatsapp, true);
      assert.ok(String(rec.signals.whatsapp_url_detected).endsWith(href));
    });
  }

  it("does not count share buttons, channels or lookalikes as a WhatsApp contact", async () => {
    const rec = await audit(
      page(`
        <a href="https://api.whatsapp.com/send?text=https://elpuerto.es">Share</a>
        <a href="whatsapp://send?text=hi">Share</a>
        <a href="https://wa.me/?text=hi">Share</a>
        <a href="https://whatsapp.com/channel/0029Va">News</a>
        <a href="https://agua.me/34600111222">Water</a>`)
    );
    assert.equal(rec.signals.has_whatsapp, false);
    assert.equal(rec.signals.whatsapp_url_detected, null);
    assert.ok(gapIds(rec).includes("missing_whatsapp_cta"));
  });

  it("reports missing WhatsApp when the page only talks about it", async () => {
    const rec = await audit(page("<p>Follow our WhatsApp news soon</p>"));
    assert.equal(rec.signals.has_whatsapp, false);
    assert.ok(gapIds(rec).includes("missing_whatsapp_cta"));
  });

  it("counts lead forms but not search, login, cart or newsletter forms", async () => {
    const rec = await audit(
      page(`
        <form role="search"><input name="q"></form>
        <form class="wp-login"><input name="u"></form>
        <form class="woocommerce-cart-form"><input name="qty"></form>
        <form id="newsletter"><input type="email"></form>
        <form action="/x"><input type="hidden" name="t"><input type="submit"></form>
        <form action="/contacto"><input type="hidden" name="t"><input name="name"><textarea name="msg"></textarea></form>`)
    );
    assert.equal(rec.signals.form_count, 1);
    assert.equal(rec.signals.first_form_fields, 2);
  });

  it("collects business profiles and ignores share buttons", async () => {
    const rec = await audit(
      page(`
        <a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a>
        <a href="https://twitter.com/intent/tweet?text=x">tweet</a>
        <a href="https://instagram.com/">generic</a>
        <a href="https://www.facebook.com/elpuerto">fb</a>
        <a href="https://notinstagram.com/elpuerto">fake</a>`)
    );
    assert.deepEqual(rec.signals.social_links_detected, { facebook: "https://www.facebook.com/elpuerto" });
  });

  it("picks the business email over assets and platform addresses", async () => {
    const rec = await audit(
      page('<img src="logo@2x.png"><script>"abc@sentry.io"</script><a href="mailto:Reservas@ElPuerto.es">mail</a>')
    );
    assert.equal(rec.signals.public_email_detected, "reservas@elpuerto.es");
  });
});

describe("local business schema", () => {
  const schema = async (json: string) =>
    (await audit(page("", `<title>El Puerto</title><script type="application/ld+json">${json}</script>`))).signals
      .has_local_schema;

  const local: Array<[string, string]> = [
    ["a plain type", '{"@type":"Restaurant"}'],
    ["a type array", '{"@type":["Organization","LocalBusiness"]}'],
    ["a graph", '{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":"Dentist"}]}'],
    ["a top-level array", '[{"@type":"WebPage"},{"@type":"HairSalon"}]'],
    ["a full type URL", '{"@type":"https://schema.org/AutoRepair"}'],
    ["the page's main entity", '{"@type":"WebPage","mainEntity":{"@type":"Hotel"}}'],
    ["invalid JSON with a clear type", '{"@type":"Restaurant","name":"El Puerto",}'],
  ];
  for (const [name, json] of local) {
    it(`accepts ${name}`, async () => assert.equal(await schema(json), true));
  }

  const other: Array<[string, string]> = [
    ["App Store text", '{"@type":"Organization","sameAs":["https://apps.apple.com"],"description":"Get it on the App Store"}'],
    ["a hotel mentioned in a description", '{"@type":"WebSite","description":"The best hotel and restaurant guide"}'],
    ["an online shop", '{"@type":"OnlineStore"}'],
    ["another business being reviewed", '{"@type":"Review","itemReviewed":{"@type":"Restaurant"}}'],
    ["invalid JSON without a type", '{"name":"store",}'],
    ["null", "null"],
  ];
  for (const [name, json] of other) {
    it(`rejects ${name}`, async () => assert.equal(await schema(json), false));
  }
});

describe("sites that must not be scored as normal websites", () => {
  it("flags a parked domain", async () => {
    const rec = await audit("<html><title>elpuerto.es</title><body>This domain is for sale. Buy this domain.</body></html>");
    assert.equal(rec.status, "partial");
    assert.deepEqual(gapIds(rec), ["parked_or_placeholder_site"]);
  });

  it("does not flag a real site that mentions something coming soon", async () => {
    const rec = await audit(page(`<h1>El Puerto</h1><p>Summer menu coming soon</p><!--${"x".repeat(4000)}-->`));
    assert.equal(rec.status, "ok");
    assert.equal(rec.signals.is_parked_or_placeholder, false);
  });

  const challenges: Array<[string, string, ResponseInit]> = [
    ["Cloudflare page served with 200", "<html><title>Just a moment...</title><body>Checking</body></html>", {}],
    ["short human check", "<html><title>x</title><body>Please complete the security check</body></html>", {}],
    ["HTTP 403", "Forbidden", { status: 403 }],
    ["HTTP 429", "Slow down", { status: 429 }],
  ];
  for (const [name, body, init] of challenges) {
    it(`does not penalise the business for: ${name}`, async () => {
      const rec = await audit(body, { headers: { "content-type": "text/html" }, ...init });
      assert.equal(rec.status, "blocked");
      assert.equal(rec.score, null);
      assert.deepEqual(rec.gaps, []);
    });
  }

  it("does not score server errors or network failures", async () => {
    const down = await audit("oops", { status: 503 });
    assert.deepEqual([down.status, down.score], ["error", null]);
    mock.restoreAll();
    stubFetch(() => {
      throw new Error("ECONNREFUSED");
    });
    const dead = await auditSingleWebsite(business({ website_url: PUBLIC_ORIGIN }), testConfig(), false);
    assert.deepEqual([dead.status, dead.score, dead.gaps.length], ["error", null, 0]);
  });

  it("never fetches a website field that points to the internal network", async () => {
    const calls = stubFetch(() => new Response("secret"));
    const rec = await auditSingleWebsite(business({ website_url: "http://192.168.0.1/" }), testConfig(), false);
    assert.equal(rec.score, null);
    assert.deepEqual(calls, []);
  });

  it("recognises social pages without treating lookalikes as social", async () => {
    const calls = stubFetch(() => new Response(page(""), { headers: { "content-type": "text/html" } }));
    const social = await auditSingleWebsite(business({ website_url: "m.facebook.com/elpuerto" }), testConfig(), false);
    assert.equal(social.signals.website_points_to_social, true);
    assert.deepEqual(calls, []);
  });
});

describe("tracking tags", () => {
  it("separates analytics from ad pixels", async () => {
    const rec = await audit(
      page(
        "",
        `<title>El Puerto</title><script>gtag('config', 'G-ABCDEF1234'); gtag('config', 'AW-123456789'); fbq('init', '1');</script>`
      )
    );
    assert.deepEqual(rec.signals.analytics_detected, ["GA4"]);
    assert.deepEqual(rec.signals.ad_tags_detected, ["Meta Pixel", "Google Ads Tag"]);
  });

  it("finds nothing on a page without tags", async () => {
    const rec = await audit(page("<p>Model AW-12, room G-1</p>"));
    assert.deepEqual([rec.signals.analytics_detected, rec.signals.ad_tags_detected], [[], []]);
  });
});
