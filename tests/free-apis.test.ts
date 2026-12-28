import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { geocodeZone, roundRobinCap } from "../src/discovery.js";
import { addFreeApiData, fetchUpcomingHolidays, geocodeWithPhoton } from "../src/free-apis.js";
import { holidayNote } from "../src/reporting/attack-and-html.js";
import type { OpportunitiesEnvelope } from "../src/types.js";
import { business, stubFetch, testConfig } from "./support.js";

afterEach(() => mock.restoreAll());

const on = () => ({ ...testConfig(), freeApis: true });
const PAMPLONA = {
  features: [
    {
      properties: { countrycode: "ES", extent: [-1.695, 42.842, -1.604, 42.788] },
      geometry: { coordinates: [-1.652, 42.815] },
    },
  ],
};

describe("Photon fallback", () => {
  it("finds the place when Nominatim is down, and says so", async () => {
    stubFetch((url) => (url.includes("photon") ? Response.json(PAMPLONA) : new Response("busy", { status: 503 })));
    const geo = await geocodeZone("Pamplona", undefined, on());
    assert.equal(geo.source, "tier3_osm_photon");
    assert.equal(geo.countryCode, "ES");
    assert.deepEqual(geo.boundingBox, { ne: [42.842, -1.604], sw: [42.788, -1.695] });
    assert.match(geo.warnings.join(), /HTTP 503.*Photon/);
  });

  it("does not guess when Nominatim says the place does not exist", async () => {
    const calls = stubFetch(() => Response.json([]));
    await assert.rejects(geocodeZone("Nowhereville", undefined, on()), /No place found/);
    assert.ok(!calls.some((u) => u.includes("photon")));
  });

  it("keeps the original error when both fail or the answer has no area", async () => {
    stubFetch(() => new Response("busy", { status: 503 }));
    await assert.rejects(geocodeZone("Pamplona", undefined, on()), /Nominatim .*answered HTTP 503/);
    mock.restoreAll();
    stubFetch(() => Response.json({ features: [{ properties: {}, geometry: { coordinates: [1, 2] } }] }));
    assert.equal(await geocodeWithPhoton("x", undefined, on()), null);
  });
});

describe("public holidays", () => {
  const holiday = (date: string, extra = {}) => ({ date, name: "Epiphany", localName: "Día de Reyes", global: true, types: ["Public"], ...extra });

  it("covers 30 days across the end of the year", async () => {
    const calls = stubFetch((url) =>
      Response.json(url.includes("/2027/") ? [holiday("2027-01-06"), holiday("2027-03-19")] : [holiday("2026-01-06")])
    );
    const list = await fetchUpcomingHolidays("ES", "2026-12-28", on());
    assert.equal(calls.length, 2);
    assert.deepEqual(list!.map((h) => h.date), ["2027-01-06"]);
    assert.match(holidayNote(list!, "es")!, /Día de Reyes/);
    assert.match(holidayNote([{ ...list![0], nationwide: false }], "en")!, /Epiphany\), depends on the region/);
  });

  it("returns nothing for a country that is not covered, an outage or a bad answer", async () => {
    for (const answer of [() => new Response(null, { status: 204 }), () => new Response("x", { status: 500 }), () => new Response("<html>")]) {
      stubFetch(answer);
      assert.equal(await fetchUpcomingHolidays("AE", "2026-12-01", on()), null);
      mock.restoreAll();
    }
    assert.equal(holidayNote(undefined, "en"), null);
  });
});

describe("saved copies of broken websites", () => {
  const envelope = () =>
    ({
      records: [
        { business_id: "a", verify_first: { reason: "domain_not_found" } },
        { business_id: "b", verify_first: { reason: "no_website_listed" } },
        { business_id: "c" },
      ],
    }) as unknown as OpportunitiesEnvelope;
  const list = ["a", "b", "c"].map((id) => business({ business_id: id, website_url: `https://${id}.example/x?email=me` }));
  const copy = (over = {}) => ({
    archived_snapshots: { closest: { available: true, status: "200", timestamp: "20240611090000", url: "http://web.archive.org/web/20240611090000/https://a.example/", ...over } },
  });
  const add = async (answer: unknown, config = on()) => {
    const calls = stubFetch(() => Response.json(answer));
    const opp = envelope();
    await addFreeApiData(opp, list, { countryCode: "XX", date: "2026-12-28" }, config);
    mock.restoreAll();
    return { calls, copy: opp.records[0].verify_first!.archived_copy };
  };

  it("asks only about broken websites and leaves out the query string", async () => {
    const { calls, copy: found } = await add(copy());
    assert.equal(calls.length, 1);
    assert.ok(!calls[0].includes("email"));
    assert.deepEqual(found, { date: "2024-06-11", url: "https://web.archive.org/web/20240611090000/https://a.example/" });
  });

  it("ignores missing, failed or foreign copies", async () => {
    for (const answer of [{ archived_snapshots: {} }, copy({ status: "404" }), copy({ url: "https://evil.example/" }), copy({ timestamp: "x" }), []]) {
      assert.equal((await add(answer)).copy, undefined);
    }
  });

  it("makes no request when turned off", async () => {
    assert.equal((await add(copy(), testConfig())).calls.length, 0);
  });
});

describe("choosing which listings to keep", () => {
  it("prefers the ones with contact details, in every category", () => {
    const row = (name: string, primary_category: string, extra = {}) => ({ name, primary_category, ...extra });
    const kept = roundRobinCap(
      [row("a", "bar"), row("b", "bar", { website_url: "https://b.example" }), row("c", "spa"), row("d", "spa", { phone_e164: "+34910111222" })],
      2
    );
    assert.deepEqual(kept.map((r) => r.name), ["b", "d"]);
  });
});
