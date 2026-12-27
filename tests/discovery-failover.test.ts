import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { discoverBusinesses, expandCategory } from "../src/discovery.js";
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
          "disused:shop": "yes",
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
    for (const category of ["taller de teatro", "librería esotérica", "sushi bar x", "florists", "寿司", "---", 'a"](1);out;//']) {
      const { osmTags } = expandCategory(category);
      assert.ok(!osmTags.includes('["shop"]'), category);
      for (const tag of osmTags) assert.match(tag, /^(?:\["[a-z:]+"(?:=|~)"[^"]*"(?:,i)?\])+$/, category);
    }
    assert.ok(expandCategory("florists").osmTags.includes('["shop"~"^(florists|florist)$"]'));
    const name = expandCategory("taller de teatro").osmTags.at(-1)!;
    const patterns = [...name.matchAll(/"name"~"([^"]+)"/g)].map((m) => new RegExp(m[1], "i"));
    assert.ok(patterns.every((p) => p.test("Taller de Teatro Luna")));
    assert.ok(!patterns.every((p) => p.test("Taller Mecánico Luna")));
    assert.deepEqual(expandCategory("寿司").osmTags, ['["name"~"寿司",i]']);
  });

  it("maps common English trades", () => {
    assert.deepEqual(expandCategory("plumber").osmTags, ['["craft"="plumber"]']);
    assert.deepEqual(expandCategory("veterinary").osmTags, ['["amenity"="veterinary"]']);
  });

  it('does not map "barbershop" to bars', () => {
    assert.ok(!expandCategory("barbershop").osmTags.includes('["amenity"="bar"]'));
  });
});
