import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { discoverBusinesses, expandCategory, inferOsmBusinessStatus, overpassRetry, planZoneGrid } from "../src/discovery.js";
import { readJsonlIfExists } from "../src/fs-bridge.js";
import type { SearchPlan } from "../src/types.js";
import { stubFetch, testConfig } from "./support.js";

function plan(categories = ["restaurante"]): SearchPlan {
  return {
    zone_id: "es-test",
    zone_query: "Test",
    country_code: "ES",
    locale: "es-ES",
    run_mode: "quick",
    granularity: "neighborhood",
    bounding_box: { ne: [40.01, -3.0], sw: [40.0, -3.01] },
    center: [40.005, -3.005],
    categories,
    category_synonyms: {},
    grid_queries: categories.map((category, i) => ({
      cell_id: `c${i}`,
      category,
      query: category,
      lat: 40,
      lng: -3,
      radius_m: 500,
    })),
    excluded_terms: [],
    niche: null,
    niche_type: "general",
    geocode_source: "test",
    created_at: "2026-01-01T00:00:00Z",
  };
}

const osmNode = (name: string, tags: Record<string, string> = {}) => ({
  type: "node",
  id: 1,
  lat: 40.001,
  lon: -3.001,
  tags: { name, amenity: "restaurant", ...tags },
});
const overpass = (...elements: unknown[]) => Response.json({ elements });
const host = (url: string) => new URL(url).hostname;

describe("discovery failover", () => {
  overpassRetry.delayMs = 0;
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-disc-"));
  });
  afterEach(async () => {
    mock.restoreAll();
    await fs.rm(dir, { recursive: true, force: true });
  });

  const discover = async (p = plan(), config = testConfig(), max = 50) => {
    const result = await discoverBusinesses(p, dir, config, max);
    return { result, rows: await readJsonlIfExists<Record<string, unknown>>(result.raw_file) };
  };

  const failures: Array<[string, () => Response]> = [
    ["an HTTP error", () => new Response("busy", { status: 504 })],
    ["an HTML error page with status 200", () => new Response("<html>busy</html>")],
    ["a runtime error remark", () => Response.json({ elements: [], remark: "runtime error: Query timed out" })],
    ["a redirect", () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/" } })],
  ];
  for (const [name, broken] of failures) {
    it(`moves to the next mirror after ${name}`, async () => {
      const calls = stubFetch((url) => (host(url) === "overpass-api.de" ? broken() : overpass(osmNode("Casa Luz"))));
      const { result, rows } = await discover();
      assert.deepEqual(rows.map((r) => r.name), ["Casa Luz"]);
      assert.equal(result.source_tier, "tier3_osm_overpass_public");
      assert.equal(result.coverage_pct, 100);
      assert.equal(calls.length, 2);
      assert.ok(result.warnings.some((w) => w.includes("overpass-api.de")), "the failure is reported");
    });
  }

  it("keeps using the mirror that worked for later categories", async () => {
    const calls = stubFetch((url) =>
      host(url) === "overpass-api.de" ? new Response("", { status: 504 }) : overpass(osmNode("Casa Luz"))
    );
    await discover(plan(["restaurante", "hotel"]));
    assert.equal(calls.filter((u) => host(u) === "overpass-api.de").length, 1);
  });

  it("falls back to Nominatim when every mirror is down", async () => {
    stubFetch((url) =>
      host(url) === "nominatim.openstreetmap.org"
        ? Response.json([{ name: "Casa Luz", lat: "40.001", lon: "-3.001", type: "restaurant" }])
        : new Response("", { status: 503 })
    );
    const { result, rows } = await discover();
    assert.equal(result.coverage_pct, 100);
    assert.equal(rows[0].name, "Casa Luz");
    assert.equal(rows[0].source, "tier3_osm_nominatim_poi");
    assert.equal(result.source_tier, "tier3_osm_nominatim_poi");
    const log = JSON.parse(await fs.readFile(result.log_file, "utf-8")) as { source_tier: string };
    assert.equal(log.source_tier, "tier3_osm_nominatim_poi");
  });

  it("reports a category nobody could check as failed, not as empty", async () => {
    stubFetch((url, init) => {
      if (host(url) === "nominatim.openstreetmap.org") return Response.json([]);
      return String(init?.body).includes("lawyer") ? new Response("", { status: 504 }) : overpass(osmNode("Casa Luz"));
    });
    const { result } = await discover(plan(["restaurante", "abogado"]));
    assert.deepEqual(result.failed_categories, ["abogado"]);
    assert.deepEqual(result.empty_categories, []);
    assert.equal(result.coverage_pct, 50);
    assert.ok(result.warnings.some((w) => /Could not check abogado: .*does not mean there are none/.test(w)));
    const log = JSON.parse(await fs.readFile(result.log_file, "utf-8")) as { failed_categories: string[] };
    assert.deepEqual(log.failed_categories, ["abogado"]);
  });

  it("asks Overpass once more about the categories that failed", async () => {
    let busy = 4; // every mirror, once
    const calls = stubFetch((_url, init) =>
      String(init?.body).includes("hotel") && busy-- > 0 ? new Response("", { status: 429 }) : overpass(osmNode("Casa Luz"))
    );
    const { result } = await discover(plan(["restaurante", "hotel"]));
    assert.deepEqual([result.failed_categories, result.empty_categories, result.coverage_pct], [[], [], 100]);
    assert.ok(calls.every((u) => host(u) !== "nominatim.openstreetmap.org"));
  });

  it("names the categories that Google Places could not search", async () => {
    stubFetch((_url, init) =>
      String(init?.body).includes("abogado") ? new Response("", { status: 500 }) : Response.json({ places: [] })
    );
    const base = plan(["dentista", "abogado"]);
    const grid_queries = base.categories.map((category) => ({ cell_id: category, category, query: category, lat: 40, lng: -3, radius_m: 500 }));
    const { result } = await discover({ ...base, grid_queries }, testConfig({ googlePlacesKey: "k" }));
    assert.deepEqual([result.failed_categories, result.coverage_pct], [["abogado"], 50]);
  });

  it("still asks for every category when the first ones get no answer", async () => {
    stubFetch((url, init) => {
      if (host(url) === "nominatim.openstreetmap.org") return Response.json([]);
      if (/hotel|farmac|pharmacy/.test(decodeURIComponent(String(init?.body)))) throw new Error("The operation timed out");
      return overpass(osmNode("Casa Luz"));
    });
    const { result, rows } = await discover(plan(["hotel", "farmacia", "restaurante"]));
    assert.deepEqual([rows.length, result.failed_categories], [1, ["hotel", "farmacia"]]);
  });

  it("does not repeat the search when every server timed out", async () => {
    const calls = stubFetch((url) => {
      if (host(url) === "nominatim.openstreetmap.org") return Response.json([{ name: "Casa Luz", lat: "40", lon: "-3" }]);
      throw new Error("The operation timed out");
    });
    await discover(plan(["restaurante", "hotel", "farmacia"]));
    assert.equal(calls.filter((u) => host(u) !== "nominatim.openstreetmap.org").length, 4 * 2 + 1);
  });

  it("stops retrying when the servers are still down", async () => {
    const calls = stubFetch((url) =>
      host(url) === "nominatim.openstreetmap.org" ? Response.json([{ name: "Casa Luz", lat: "40", lon: "-3" }]) : new Response("", { status: 503 })
    );
    const { result } = await discover(plan(["restaurante", "hotel", "farmacia"]));
    assert.equal(calls.filter((u) => host(u) !== "nominatim.openstreetmap.org").length, 2 * (4 * 2 + 1));
    assert.deepEqual(result.fallback_categories, ["restaurante", "hotel", "farmacia"]);
    assert.ok(result.warnings.some((w) => /restaurante, hotel, farmacia: these come from the .* fallback/.test(w)));
  });

  it("asks the fallback search by type first and then by the words as typed", async () => {
    const asked: string[] = [];
    stubFetch((url) => {
      if (host(url) !== "nominatim.openstreetmap.org") return new Response("", { status: 503 });
      const q = new URL(url).searchParams.get("q")!;
      asked.push(q);
      return Response.json(q === "clínica dental" ? [{ name: "Dental Luz", category: "amenity", type: "dentist", lat: "40", lon: "-3" }] : []);
    });
    const { rows } = await discover(plan(["clínica dental"]));
    assert.deepEqual(asked, ["dentist", "clínica dental"]);
    assert.deepEqual(rows.map((r) => r.name), ["Dental Luz"]);
  });

  it("lists a place that matches two categories once", async () => {
    stubFetch(() => overpass(osmNode("Casa Luz")));
    assert.equal((await discover(plan(["estética", "peluquería"]))).rows.length, 1);
  });

  it("searches more default categories in deep runs, unless each one costs money", async () => {
    stubFetch(() =>
      Response.json([{ lat: "32.3", lon: "-6.3", boundingbox: ["32.2", "32.4", "-6.4", "-6.2"], address: { country_code: "ma" } }])
    );
    const categories = async (run_mode: "deep" | "quick", config = testConfig()) =>
      planZoneGrid({ zone_query: "Villaluz", run_mode }, config);
    const deep = await categories("deep");
    assert.equal(deep.locale, "fr-MA");
    assert.equal(deep.categories.length, 12);
    assert.ok(deep.categories.includes("pharmacie") && deep.categories.includes("café"));
    assert.equal(new Set(deep.categories.map((c) => expandCategory(c).osmTags[0])).size, 12);
    assert.equal((await categories("quick")).categories.length, 6);
    assert.equal((await planZoneGrid({ zone_query: "V", run_mode: "deep", bounding_box: { ne: [32.4, -6.2], sw: [32.2, -6.4] } }, testConfig({ serpApiKey: "k" }))).categories.length, 6);
  });

  it("keeps Overpass as the tier when Nominatim only fills in one failed category", async () => {
    stubFetch((url, init) => {
      if (host(url) === "nominatim.openstreetmap.org") return Response.json([{ name: "Hotel Sol", lat: "40", lon: "-3" }]);
      return String(init?.body).includes("hotel") ? new Response("", { status: 503 }) : overpass(osmNode("Casa Luz"));
    });
    const { result, rows } = await discover(plan(["restaurante", "hotel"]));
    assert.equal(result.source_tier, "tier3_osm_overpass_public");
    assert.equal(result.coverage_pct, 100);
    assert.deepEqual(rows.map((r) => r.name), ["Casa Luz", "Hotel Sol"]);
  });

  it("skips call shops tagged as cafes in both OSM sources, but keeps cafes that also offer calls", async () => {
    const names = ["Locutorio", "Locutorio Telecom", "Locutorio-Internet Sol", "Café Locutorio Sol", "Café Luz"];
    const kept = ["Café Locutorio Sol", "Café Luz"];
    stubFetch(() => overpass(...names.map((n) => osmNode(n, { amenity: "cafe" }))));
    assert.deepEqual((await discover(plan(["cafetería"]))).rows.map((r) => r.name), kept);
    mock.restoreAll();
    stubFetch((url) =>
      host(url) === "nominatim.openstreetmap.org"
        ? Response.json(names.map((name) => ({ name, category: "amenity", type: "cafe", lat: "40", lon: "-3" })))
        : new Response("", { status: 503 })
    );
    assert.deepEqual((await discover(plan(["cafetería"]))).rows.map((r) => r.name), kept);
  });

  const whatsapp: Array<[string, string, string | null]> = [
    ["ES", "600 111 222", "https://wa.me/34600111222"],
    ["ES", "34600111222", "https://wa.me/34600111222"],
    ["ES", "0034 600 111 222", "https://wa.me/34600111222"],
    ["ES", "600111222; 600333444", "https://wa.me/34600111222"],
    ["ES", "+44 (0)7700 900123", "https://wa.me/447700900123"],
    ["ES", "12345678", null],
    ["ES", "447700900123", null],
    ["ES", "600111222 (9-14)", null],
    ["ES", "yes", null],
    ["ES", "https://api.whatsapp.com/send?text=hola", null],
    ["ES", "https://wa.me/34600111222", "https://wa.me/34600111222"],
    ["GB", "07700 900123", "https://wa.me/447700900123"],
    ["FR", "06 12 34 56 78", "https://wa.me/33612345678"],
    ["IT", "347 123 4567", "https://wa.me/393471234567"],
    ["US", "(212) 555-0123", "https://wa.me/12125550123"],
    ["MX", "55 1234 5678", "https://wa.me/525512345678"],
    ["BR", "(11) 91234-5678", "https://wa.me/5511912345678"],
    ["JP", "090-1234-5678", "https://wa.me/819012345678"],
    ["MA", "0612 34 56 78", "https://wa.me/212612345678"],
    ["AR", "011 15 1234 5678", null],
    ["XX", "600 111 222", null],
    ["XX", "+34 600 111 222", "https://wa.me/34600111222"],
  ];
  for (const [country_code, tag, expected] of whatsapp) {
    it(`turns the ${country_code} WhatsApp tag "${tag}" into ${expected}`, async () => {
      stubFetch(() => overpass(osmNode("Casa Luz", { "contact:whatsapp": tag })));
      const { rows } = await discover({ ...plan(), country_code });
      assert.equal(rows[0].whatsapp_url, expected);
    });
  }

  it("fails with a next step, instead of reporting an empty zone, when everything is down", async () => {
    stubFetch(() => {
      throw new Error("offline");
    });
    await assert.rejects(() => discover(), /No discovery source answered[\s\S]*Next step:/);
  });

  it("does not list streets and public places that carry the name of a trade", async () => {
    const calls: string[] = [];
    const unmapped = plan(["pintor muralista"]);
    stubFetch((_url, init) => {
      calls.push(decodeURIComponent(String(init?.body)));
      return overpass(
        { type: "way", id: 1, tags: { name: "Calle Pintor Muralista", highway: "residential" } },
        { type: "node", id: 2, tags: { name: "Museo Pintor Muralista", office: "government" } },
        { type: "node", id: 3, tags: { name: "Luz, pintor muralista", craft: "painter" } }
      );
    });
    assert.deepEqual((await discover(unmapped)).rows.map((r) => r.name), ["Luz, pintor muralista"]);
    assert.match(calls[0], /"name"~"[^"]+",i\]\[~"\^\(shop\|/, "streets do not use up the result limit");
    mock.restoreAll();
    stubFetch((url) =>
      host(url) === "nominatim.openstreetmap.org"
        ? Response.json([
            { name: "Calle Pintor Muralista", category: "highway", type: "residential", lat: "40", lon: "-3" },
            { name: "Luz, pintor muralista", category: "craft", type: "painter", lat: "40", lon: "-3" },
          ])
        : new Response("", { status: 503 })
    );
    assert.deepEqual((await discover(unmapped)).rows.map((r) => r.name), ["Luz, pintor muralista"]);
  });

  it("does not call a business closed for what its premises used to be", async () => {
    const previous = { "disused:amenity": "pub", "was:shop": "books" };
    stubFetch(() =>
      overpass(
        osmNode("Casa Luz", previous),
        osmNode("Casa Sol", { disused: "yes" })
      )
    );
    const { rows } = await discover();
    assert.deepEqual(rows.map((r) => r.business_status), ["OPERATIONAL", "CLOSED_PERMANENTLY"]);
    assert.equal(inferOsmBusinessStatus(previous), "CLOSED_PERMANENTLY");
  });

  it("reads mobile numbers and addresses from the contact tags", async () => {
    stubFetch(() =>
      overpass(
        osmNode("Casa Luz", {
          "contact:mobile": "+34 600 111 222",
          "contact:street": "Calle Sol",
          "contact:housenumber": "3",
          "contact:city": "Villaluz",
        }),
        osmNode("Casa Sol", { phone: "+34 910 111 222", mobile: "+34 600 333 444", "addr:street": "Calle Luna" })
      )
    );
    const { rows } = await discover();
    assert.deepEqual(rows.map((r) => [r.phone, r.other_phones, r.address]), [
      ["+34 600 111 222", [], "Calle Sol 3, Villaluz"],
      ["+34 910 111 222", ["+34 600 333 444"], "Calle Luna"],
    ]);
  });

  it("fills a short list with businesses that can be contacted, but drops no category", async () => {
    stubFetch((_url, init) =>
      String(init?.body).includes("hotel")
        ? overpass(osmNode("Hotel Mudo 1"), osmNode("Hotel Mudo 2"), osmNode("Hotel Mudo 3"))
        : overpass(...[1, 2, 3, 4].map((n) => osmNode(`Casa ${n}`, { phone: `91011122${n}` })))
    );
    const { rows } = await discover(plan(["restaurante", "hotel"]), testConfig(), 5);
    assert.equal(rows.filter((r) => r.phone).length, 4);
    assert.equal(rows.filter((r) => r.primary_category === "hotel").length, 1);
  });

  it("reports a genuinely empty category as covered and empty", async () => {
    stubFetch(() => overpass());
    const { result } = await discover();
    assert.equal(result.coverage_pct, 100);
    assert.deepEqual(result.empty_categories, ["restaurante"]);
  });

  it("falls back from a rejected Google key to OpenStreetMap without leaking the key", async () => {
    stubFetch((url) =>
      host(url) === "places.googleapis.com" ? new Response("", { status: 403 }) : overpass(osmNode("Casa Luz"))
    );
    const { result } = await discover(plan(), testConfig({ googlePlacesKey: "SECRET123" }));
    assert.equal(result.source_tier, "tier3_osm_overpass_public");
    assert.ok(result.warnings.some((w) => w.includes("403")));
    assert.ok(!(await fs.readFile(result.log_file, "utf-8")).includes("SECRET123"));
  });

  it("ignores a custom Overpass URL that points to the internal network", async () => {
    const calls = stubFetch(() => overpass(osmNode("Casa Luz")));
    await discover(plan(), { ...testConfig(), overpassUrl: "http://127.0.0.1:8080/api" });
    assert.ok(calls.every((u) => host(u) !== "127.0.0.1"));
  });

  it("shares the result cap between categories", async () => {
    let n = 0;
    stubFetch(() => overpass(...Array.from({ length: 5 }, () => osmNode(`Biz ${n++}`))));
    const { rows } = await discover(plan(["restaurante", "hotel"]), testConfig(), 4);
    const perCategory = rows.map((r) => r.primary_category).sort();
    assert.deepEqual(perCategory, ["hotel", "hotel", "restaurante", "restaurante"]);
  });

  it("keeps only trustworthy contact links from OSM tags", async () => {
    stubFetch(() =>
      overpass(
        osmNode("Casa Luz", {
          "contact:whatsapp": "+34 600 111 222",
          "contact:instagram": "@casaluz",
          "contact:facebook": "https://evil.example/facebook.com",
          disused: "yes",
        })
      )
    );
    const { rows } = await discover();
    assert.equal(rows[0].whatsapp_url, "https://wa.me/34600111222");
    assert.deepEqual(rows[0].social_links_raw, { instagram: "https://www.instagram.com/casaluz/" });
    assert.equal(rows[0].business_status, "CLOSED_PERMANENTLY");
    assert.equal(rows[0].maps_url_is_synthetic, true);
  });
});

describe("category expansion", () => {
  const cases: Array<[string, string]> = [
    ["Clínica Dental", '["amenity"="dentist"]'],
    ["fisioterapeuta deportivo", '["healthcare"="physiotherapist"]'],
    ["coffee shop", '["amenity"="cafe"]'],
    ["bar", '["amenity"="bar"]'],
    ["taller", '["shop"="car_repair"]'],
    ["Talleres mecánicos", '["shop"="car_repair"]'],
    ["taller de chapa y pintura", '["shop"="car_repair"]'],
    ["taller de coches", '["shop"="car_repair"]'],
    ["taller de coches y motos", '["shop"="car_repair"]'],
    ["taller de costura", '["craft"="dressmaker"]'],
    ["taller de bicicletas", '["shop"="bicycle"]'],
    ["taller mecánico de motos", '["shop"="motorcycle_repair"]'],
  ];
  for (const [category, tag] of cases) {
    it(`maps "${category}" to ${tag}`, () => assert.ok(expandCategory(category).osmTags.includes(tag)));
  }

  for (const category of ["taller de costura", "taller de cerámica", "taller de bicicletas", "taller de teatro"]) {
    it(`does not map "${category}" to car repair`, () => {
      const { terms, osmTags } = expandCategory(category);
      assert.ok(!osmTags.includes('["shop"="car_repair"]'));
      assert.ok(!terms.includes("taller mecánico"));
    });
  }

  it("searches unknown categories by exact type and name instead of listing every shop", () => {
    for (const category of ["taller de teatro", "librería esotérica", "sushi bar x", "cheesemongers", "寿司", "---", 'a"](1);out;//']) {
      const { osmTags } = expandCategory(category);
      assert.ok(!osmTags.includes('["shop"]'), category);
      for (const tag of osmTags) assert.match(tag, /^(?:\["[a-z:]+"(?:=|~)"[^"]*"(?:,i)?\])+(?:\[~"\^\([a-z|]+\)\$"~"\."\])?$/, category);
    }
    assert.ok(expandCategory("cheesemongers").osmTags.includes('["shop"~"^(cheesemongers|cheesemonger)$"]'));
    const name = expandCategory("taller de teatro").osmTags.at(-1)!;
    const patterns = [...name.matchAll(/"name"~"([^"]+)"/g)].map((m) => new RegExp(m[1], "i"));
    assert.ok(patterns.every((p) => p.test("Taller de Teatro Luna")));
    assert.ok(!patterns.every((p) => p.test("Taller Mecánico Luna")));
    assert.ok(expandCategory("寿司").osmTags[0].startsWith('["name"~"寿司",i]'));
  });

  it("maps common English trades", () => {
    for (const [category, tag] of [
      ["fotógrafo de bodas", '["craft"="photographer"]'],
      ["asesoría", '["office"="tax_advisor"]'],
      ["tintorería", '["shop"="dry_cleaning"]'],
      ["solicitors", '["office"="solicitor"]'],
      ["estate agents", '["office"="estate_agent"]'],
      ["roofing contractor", '["craft"="roofer"]'],
      ["B&B", '["tourism"="guest_house"]'],
      ["medical clinic", '["amenity"="clinic"]'],
      ["doctor's office", '["amenity"="doctors"]'],
      ["cabinet médical", '["amenity"="doctors"]'],
      ["cabinet dentaire", '["amenity"="dentist"]'],
      ["clinique vétérinaire", '["amenity"="veterinary"]'],
      ["pharmacie", '["amenity"="pharmacy"]'],
      ["salon de thé", '["amenity"="cafe"]'],
      ["avocat", '["office"="lawyer"]'],
      ["garage automobile", '["shop"="car_repair"]'],
      ["kinésithérapeute", '["healthcare"="physiotherapist"]'],
      ["salão de beleza", '["shop"="beauty"]'],
      ["Bäckerei", '["shop"="bakery"]'],
      ["peluquería canina", '["shop"="pet_grooming"]'],
    ]) {
      assert.ok(expandCategory(category).osmTags.includes(tag), category);
    }
  });

  it("does not stretch an ambiguous trade name to a longer category", () => {
    assert.ok(!expandCategory("garage door installer").osmTags.includes('["shop"="car_repair"]'));
    assert.ok(!expandCategory("nail bar").osmTags.includes('["amenity"="bar"]'));
    assert.ok(!expandCategory("boutique hotel").osmTags.includes('["shop"="clothes"]'));
    assert.ok(!expandCategory("ostéopathe").osmTags.includes('["healthcare"="physiotherapist"]'));
  });

  it("maps trades that already worked the same way", () => {
    assert.deepEqual(expandCategory("plumber").osmTags, ['["craft"="plumber"]']);
    assert.deepEqual(expandCategory("veterinary").osmTags, ['["amenity"="veterinary"]']);
  });

  it('does not map "barbershop" to bars', () => {
    assert.ok(!expandCategory("barbershop").osmTags.includes('["amenity"="bar"]'));
  });
});
