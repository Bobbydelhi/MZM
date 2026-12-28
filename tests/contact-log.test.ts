import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { contactsWith, doNotContact, readContactLog, saidNo } from "../src/contact-log.js";
import { scoreAndPackageOffers } from "../src/intelligence/scoring-and-report.js";
import { selectPlaybookTargets } from "../src/reporting/attack-and-html.js";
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
    const matches = (entry: object, biz = BAR) =>
      withLog(no(entry), async (dir) => saidNo(contactsWith(biz, await readContactLog(dir), "es-x")));
    for (const entry of [
      { phone: "910 111 222" },
      { phone: "0034 910-111-222" },
      { website: "http://nandu.example" },
      { email: "hola@nandu.example" },
      { business: "CAFE NANDU", zone_id: "es-x" },
    ]) {
      assert.equal(await matches(entry), true, JSON.stringify(entry));
    }
    for (const entry of [{ phone: "111222" }, { phone: "+34910111223" }, { business: "Café Ñandú", zone_id: "es-y" }, { website: "" }, {}]) {
      assert.equal(await matches(entry), false, JSON.stringify(entry));
    }
    assert.equal(await matches({ phone: "01632 960151" }, business({ phone_e164: "+441632960151" })), true);
    // Two businesses with a Facebook page are not the same business
    assert.equal(await matches({ website: "https://facebook.com/a" }, business({ website_url: "https://facebook.com/b" })), false);
  });

  it("keeps a no after later entries, and reports lines it cannot read", async () => {
    const text = `${no({ phone: "+34910111222" })}\r\n\n{"broken\n{"status":"maybe","business":"x"}\n${JSON.stringify({ status: "interested", business: "x", phone: "+34910111222" })}\n`;
    await withLog(text, async (dir) => {
      const result = await doNotContact(dir, "es-x", [BAR]);
      assert.deepEqual([...result.ids], [BAR.business_id]);
      assert.match(result.warnings.join(), /\(3, 4\)/);
    });
  });

  it("works without a log, and warns when it cannot be opened", async () => {
    await withLog(null, async (dir) => {
      assert.deepEqual(await doNotContact(dir, "es-x", [BAR]), { ids: new Set(), warnings: [] });
      await fs.mkdir(path.join(dir, "contact-log.jsonl"));
      assert.match((await doNotContact(dir, "es-x", [BAR])).warnings.join(), /could not be read/);
    });
  });

  it("gives no Gold Mine, call sheet or playbook to a business that said no", () => {
    const web = [auditRecord({ score: 30, signals: { has_own_domain: true, mobile_viewport_ok: false, ad_tags_detected: ["Meta Pixel"] } })];
    const biz = business({ website_url: "https://bar.example", phone_e164: "+34910111222", sources: ["tier3_osm_overpass_public"] });
    const mods = { web, gbp: [auditRecord({ score: 60 })], reputation: [auditRecord({ score: 60 })], paid: [auditRecord({ score: 60 })] };
    const score = (doNotContact?: Set<string>) =>
      scoreAndPackageOffers("es-x", "quick", [biz], mods, { niche: "web design", doNotContact }).records[0];
    const before = score();
    const after = score(new Set([biz.business_id]));
    assert.ok(before.call_sheet);
    assert.equal(after.do_not_contact, true);
    assert.equal(after.opportunity_score, before.opportunity_score);
    assert.deepEqual([after.call_sheet, after.gold_mine], [undefined, undefined]);
    assert.deepEqual(selectPlaybookTargets([after]), []);
  });
});
