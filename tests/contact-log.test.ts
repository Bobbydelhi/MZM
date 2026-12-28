import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { contactsWith, doNotContact, readContactLog, saidNo } from "../src/contact-log.js";
import { scoreAndPackageOffers } from "../src/intelligence/scoring-and-report.js";
import { selectPlaybookTargets } from "../src/reporting/attack-and-html.js";
import type { AuditRecord } from "../src/types.js";
import { auditRecord, business } from "./support.js";

async function withLog<T>(text: string | null, use: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-log-"));
  try {
    if (text !== null) await fs.writeFile(path.join(dir, "contact-log.jsonl"), text);
    return await use(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
const no = (over: object) => JSON.stringify({ date: "2027-01-11", status: "do_not_contact", business: "Other name", ...over });
const BAR = business({ name: "Café Ñandú", phone_e164: "+34910111222", website_url: "https://www.nandu.example/menu", public_email: "Hola@nandu.example" });

describe("contact log", () => {
  it("recognizes a business in a later run by phone, website, email, or name in the same zone", async () => {
    const matches = (entry: object, biz = BAR, web?: AuditRecord) =>
      withLog(no(entry), async (dir) => saidNo(contactsWith(biz, web, await readContactLog(dir), "es-x")));
    for (const entry of [
      { phone: "910 111 222" },
      { phone: "0034 910-111-222" },
      { website: "http://nandu.example" },
      { email: "hola@nandu.example" },
      { business: "CAFE NANDU", zone_id: "es-x" },
    ]) {
      assert.equal(await matches(entry), true, JSON.stringify(entry));
    }
    for (const entry of [{ phone: "+34910111223" }, { business: "Café Ñandú", zone_id: "es-y" }, { website: "" }, {}]) {
      assert.equal(await matches(entry), false, JSON.stringify(entry));
    }
    assert.equal(await matches({ phone: "01632 960151" }, business({ phone_e164: "+441632960151" })), true);
    // Two businesses with a Facebook page are not the same business
    assert.equal(await matches({ website: "https://facebook.com/a" }, business({ website_url: "https://facebook.com/b" })), false);
    assert.equal(await matches({ website: "https://booksy.com/a" }, business({ website_url: "https://booksy.com/b" })), false);
    assert.equal(await matches({ website: "https://www.facebook.com/a/" }, business({ website_url: "https://facebook.com/a" })), true);
    assert.equal(await matches({ website: "https://m.facebook.com/a" }, business({ website_url: "https://facebook.com/a?ref=x" })), true);
    assert.equal(await matches({ website: "https://facebook.com/profile.php?id=1" }, business({ website_url: "https://facebook.com/profile.php?id=2" })), false);
    assert.equal(await matches({ website: "https://foo.business.site" }, business({ website_url: "https://foo.business.site/" })), true);
    // The email and WhatsApp that the audit found on the website
    const web = auditRecord({ signals: { public_email_detected: "info@bar.example", whatsapp_url_detected: "https://wa.me/34600111222" } });
    assert.equal(await matches({ email: "Info@bar.example" }, business({}), web), true);
    assert.equal(await matches({ phone: 34600111222 }, business({}), web), true);
  });

  it("keeps a no after later entries, and reports lines it cannot read", async () => {
    const text = `${no({ phone: "+34910111222" })}\r\n\n{"broken\n{"status":"maybe","business":"x"}\n${JSON.stringify({ status: "interested", business: "x", phone: "+34910111222" })}\n`;
    await withLog(text, async (dir) => {
      const result = await doNotContact(dir, dir, "es-x", [BAR], undefined);
      assert.deepEqual([...result.ids], [BAR.business_id]);
      assert.match(result.warnings.join(), /\(3, 4\)/);
    });
  });

  it("reports entries that name nobody instead of losing them", async () => {
    const lines = [no({ phone: "111222" }), no({ email: { a: 1 } }), no({ business: "" }), "null", "[]", no({ phone: "910 111 222 / 600 111 222" }), no({ website: "foo com" })];
    await withLog(lines.join("\n"), async (dir) => assert.deepEqual((await readContactLog(dir)).unreadable_lines, [1, 2, 3, 4, 5, 6, 7]));
  });

  it("keeps earlier marks and suggests nobody when the log cannot be opened", async () => {
    await withLog("x".repeat(3 * 1024 * 1024), async (dir) => {
      const records = [{ business_id: BAR.business_id, name: BAR.name, do_not_contact: true }];
      await fs.writeFile(path.join(dir, "opportunities.json"), JSON.stringify({ records }));
      const result = await doNotContact(dir, dir, "es-x", [BAR], undefined);
      assert.deepEqual([[...result.ids], result.unknown], [[BAR.business_id], true]);
    });
  });

  it("works without a log, and warns when it cannot be opened", async () => {
    await withLog(null, async (dir) => {
      assert.deepEqual(await doNotContact(dir, dir, "es-x", [BAR], undefined), { ids: new Set(), unknown: false, warnings: [] });
      await fs.mkdir(path.join(dir, "contact-log.jsonl"));
      assert.match((await doNotContact(dir, dir, "es-x", [BAR], undefined)).warnings.join(), /could not be read/);
    });
  });

  it("gives no Gold Mine, call sheet or playbook to a business that said no", () => {
    const web = [auditRecord({ score: 30, signals: { has_own_domain: true, mobile_viewport_ok: false, ad_tags_detected: ["Meta Pixel"] } })];
    const biz = business({ website_url: "https://bar.example", phone_e164: "+34910111222", sources: ["tier3_osm_overpass_public"] });
    const mods = { web, gbp: [auditRecord({ score: 60 })], reputation: [auditRecord({ score: 60 })], paid: [auditRecord({ score: 60 })] };
    const score = (optOuts?: { ids: Set<string>; unknown: boolean }, modules: object = mods) =>
      scoreAndPackageOffers("es-x", "quick", [biz], modules, { niche: "web design", optOuts });
    const [before] = score().records;
    const [after] = score({ ids: new Set([biz.business_id]), unknown: false }).records;
    assert.ok(before.call_sheet);
    assert.equal(after.do_not_contact, true);
    assert.equal(after.opportunity_score, before.opportunity_score);
    assert.deepEqual([after.call_sheet, after.gold_mine], [undefined, undefined]);
    assert.deepEqual(selectPlaybookTargets([after]), []);
    const [unknown] = score({ ids: new Set(), unknown: true }).records;
    assert.deepEqual([unknown.do_not_contact, unknown.call_sheet, unknown.gold_mine], [undefined, undefined, undefined]);
    // Leads that could not be scored are most of them without API keys
    const noSite = [auditRecord({ status: "unavailable", score: null, signals: { no_website_listed: true } })];
    const unscored = score({ ids: new Set([biz.business_id]), unknown: false }, { web: noSite });
    assert.equal(unscored.records[0].do_not_contact, true);
    assert.equal(unscored.records[0].verify_first, undefined);
    assert.equal(unscored.summary.verify_first, 0);
  });
});
