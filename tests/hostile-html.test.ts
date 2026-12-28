import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { auditWebsitesBatch } from "../src/auditors/website-auditor.js";
import { loadConfig } from "../src/config.js";
import type { BusinessBase } from "../src/types.js";

const realFetch = globalThis.fetch;

function business(id: string, host: string): BusinessBase {
  // A public IP literal keeps the SSRF guard offline: nothing to resolve.
  return { business_id: id, name: id, website_url: `https://${host}/` } as unknown as BusinessBase;
}

async function audit(pages: Record<string, string>) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const host = new URL(String(input)).hostname;
    return new Response(pages[host], { status: 200, headers: { "Content-Type": "text/html" } });
  }) as typeof fetch;
  const list = Object.keys(pages).map((host, i) => business(`b${i}`, host));
  return auditWebsitesBatch(list, loadConfig(), false);
}

const GOOD = `<html><head><title>Clinic</title></head><body>${"<div>".repeat(60)}<h1>Book a visit</h1>${"</div>".repeat(60)}</body></html>`;

describe("hostile website HTML", () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const attacks: Array<[string, string]> = [
    ["unclosed nested tags", "<div>".repeat(60_000)],
    ["nesting hidden behind ignored closing tags", "<div><table></div></table>".repeat(20_000)],
  ];
  for (const [name, html] of attacks) {
    it(`gives up quickly on ${name} without losing the other businesses`, async () => {
      const startedAt = Date.now();
      const [bad, good] = await audit({ "93.184.215.14": html, "93.184.215.15": GOOD });
      assert.equal(bad.status, "error");
      assert.equal(bad.score, null);
      assert.match(bad.evidence[0].note ?? "", /nested/i);
      assert.equal(typeof good.score, "number");
      assert.ok(Date.now() - startedAt < 5_000);
    });
  }

  const slowPatterns: Array<[string, string]> = [
    ["spaces in the title", `<title>a${" ".repeat(400_000)}b</title><body>hi</body>`],
    ["broken JSON-LD types", `<body>hi<script type="application/ld+json">{${'"@type":['.repeat(50_000)}</script></body>`],
    ["an endless word", `<body>${"a".repeat(400_000)}</body>`],
    ["nested app containers", `<body>${"<div data-reactroot>".repeat(500)}${"x".repeat(56)}${"<i></i>".repeat(100_000)}<script></script></body>`],
    ["slashes in a WhatsApp link", `<body><a href="https://wa.me/${"/".repeat(400_000)}x">a</a></body>`],
    ["slashes in a social link", `<body><a href="https://instagram.com/${"/".repeat(400_000)}x">a</a></body>`],
    ["slashes in many links", `<body>${`<a href="https://instagram.com/${"/".repeat(2_000)}x">a</a>`.repeat(400)}</body>`],
    ["repeated booking hosts", `<body><!--${".doctoralia.treatwell.thefork".repeat(30_000)}--></body>`],
    ["repeated pixel hosts", `<body><!--${"connect.facebook.net/".repeat(40_000)}--></body>`],
    ["digits and brackets", `<body>${"1(((((((((".repeat(80_000)}</body>`],
    ["an endless domain", `<body>a@${"a.".repeat(200_000)}</body>`],
  ];
  for (const [name, html] of slowPatterns) {
    it(`reads ${name} in linear time`, async () => {
      const startedAt = Date.now();
      await audit({ "93.184.215.14": html });
      assert.ok(Date.now() - startedAt < 3_000, `took ${Date.now() - startedAt} ms`);
    });
  }

  it("still scores long legacy pages with unclosed list items and paragraphs", async () => {
    const [rec] = await audit({
      "93.184.215.14": `<html><body><ul>${"<li>Item<p>Text".repeat(3_000)}</ul></body></html>`,
    });
    assert.equal(typeof rec.score, "number");
  });
});
