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
  });

  it("reports zero coverage, not an empty zone, when everything is down", async () => {
    stubFetch(() => {
      throw new Error("offline");
    });
    const { result, rows } = await discover();
    assert.deepEqual(rows, []);
    assert.equal(result.coverage_pct, 0);
    assert.deepEqual(result.empty_categories, []);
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
  ];
  for (const [category, tag] of cases) {
    it(`maps "${category}" to ${tag}`, () => assert.ok(expandCategory(category).osmTags.includes(tag)));
  }

  it('does not map "barbershop" to bars', () => {
    assert.ok(!expandCategory("barbershop").osmTags.includes('["amenity"="bar"]'));
  });
});
