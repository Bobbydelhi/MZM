import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { loadConfig } from "../src/config.js";
import { discoverBusinesses, planZoneGrid } from "../src/discovery.js";
import { createMzmServer } from "../src/server.js";
import type { SearchPlan } from "../src/types.js";
import { fetchWithTimeout, proxyHint } from "../src/utils.js";

const FAKE_KEY = "fake-places-key-do-not-leak";
const realFetch = globalThis.fetch;

/** The exact shape undici throws: a bare "fetch failed" with the useful part in `cause`. */
function undiciError(code: string, host: string): TypeError {
  const cause = Object.assign(new Error(`getaddrinfo ${code} ${host}`), { code });
  return new TypeError("fetch failed", { cause });
}

function stubFetch(handler: (url: URL) => Response | Error): string[] {
  const hosts: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    hosts.push(url.hostname);
    const out = handler(url);
    if (out instanceof Error) throw out;
    return out;
  }) as typeof fetch;
  return hosts;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

function testConfig(placesKey: string | null = null) {
  const config = loadConfig();
  config.overpassUrl = null;
  config.connectors = {
    googlePlacesKey: placesKey,
    googlePagespeedKey: null,
    metaAdLibraryToken: null,
    serpApiKey: null,
    apifyToken: null,
    dataForSeoAuth: null,
  };
  return config;
}

async function messageOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    return (err as Error).message;
  }
  return assert.fail("expected a rejection");
}

const PLAN_ARGS = {
  zone_query: "Testville",
  categories: ["dental clinic"],
  run_mode: "quick" as const,
  bounding_box: { ne: [40.44, -3.69] as [number, number], sw: [40.42, -3.72] as [number, number] },
};

describe("actionable network and geocoding errors", () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("names the host and cause of a real refused connection, never the query string", async () => {
    const server = http.createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    await new Promise((resolve) => server.close(resolve));

    const msg = await messageOf(fetchWithTimeout(`http://127.0.0.1:${port}/x?key=${FAKE_KEY}`));
    assert.ok(msg.includes(`127.0.0.1:${port}`), msg);
    assert.match(msg, /ECONNREFUSED/);
    assert.ok(!msg.includes(FAKE_KEY), msg);
  });

  it("reports its own timeout as a timeout, not as an opaque abort", async () => {
    const server = http.createServer(() => undefined);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const msg = await messageOf(fetchWithTimeout(`http://127.0.0.1:${port}/`, { timeoutMs: 100 }));
      assert.match(msg, /no response within 100 ms/);
      assert.ok(msg.includes(`127.0.0.1:${port}`), msg);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it("geocoding failure names Nominatim, the cause code and the next step", async () => {
    stubFetch((url) => undiciError("ENOTFOUND", url.hostname));
    const msg = await messageOf(planZoneGrid({ zone_query: "Soho, Málaga" }, testConfig()));
    assert.match(msg, /nominatim\.openstreetmap\.org/);
    assert.match(msg, /ENOTFOUND/);
    assert.match(msg, /connection|proxy/i);
    assert.match(msg, /retry/i);
    assert.doesNotMatch(msg, /MZM_OVERPASS_URL/, "Overpass override cannot fix a geocoding failure");
  });

  it("keeps the Google -> Nominatim fallback, and reports both failures without the API key", async () => {
    let nominatimUp = true;
    const hosts = stubFetch((url) => {
      if (url.hostname === "maps.googleapis.com") {
        return new TypeError(`fetch failed for ${url.toString()}`, {
          cause: Object.assign(new Error(`connect failed ${url.toString()}`), { code: "ECONNRESET" }),
        });
      }
      return nominatimUp
        ? json([{ lat: "40.43", lon: "-3.7", boundingbox: ["40.42", "40.44", "-3.72", "-3.69"], address: { country_code: "es" } }])
        : undiciError("ENOTFOUND", url.hostname);
    });
    const plan = await planZoneGrid({ zone_query: "Testville" }, testConfig(FAKE_KEY));
    assert.equal(plan.geocode_source, "tier3_osm_nominatim");
    assert.deepEqual(hosts, ["maps.googleapis.com", "nominatim.openstreetmap.org"]);

    nominatimUp = false;
    const msg = await messageOf(planZoneGrid({ zone_query: "Testville" }, testConfig(FAKE_KEY)));
    assert.match(msg, /maps\.googleapis\.com/);
    assert.match(msg, /ECONNRESET/);
    assert.match(msg, /nominatim\.openstreetmap\.org/);
    assert.ok(!msg.includes(FAKE_KEY), msg);
  });

  it("explains unknown places, HTTP rejections and non-JSON answers differently", async () => {
    stubFetch(() => json([]));
    const unknown = await messageOf(planZoneGrid({ zone_query: "Xyzzyville" }, testConfig()));
    assert.match(unknown, /No place found for 'Xyzzyville'/);
    assert.match(unknown, /spelling/);
    assert.match(unknown, /country/);

    stubFetch(() => json({}, 429));
    const limited = await messageOf(planZoneGrid({ zone_query: "Testville" }, testConfig()));
    assert.match(limited, /HTTP 429/);
    assert.match(limited, /wait/i);

    stubFetch(() => new Response("<html>Sign in to Wi-Fi</html>", { status: 200 }));
    const portal = await messageOf(planZoneGrid({ zone_query: "Testville" }, testConfig()));
    assert.match(portal, /nominatim\.openstreetmap\.org/);
    assert.match(portal, /not valid JSON/);
  });

  it("fails loudly when every discovery source is down, but not when one mirror answers", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-disc-err-"));
    try {
      const config = testConfig();
      const plan = (await planZoneGrid(PLAN_ARGS, config)) as SearchPlan;

      stubFetch((url) => undiciError("ENOTFOUND", url.hostname));
      const msg = await messageOf(discoverBusinesses(plan, dir, config));
      assert.match(msg, /overpass-api\.de/);
      assert.match(msg, /nominatim\.openstreetmap\.org/);
      assert.match(msg, /ENOTFOUND/);
      assert.match(msg, /MZM_OVERPASS_URL/);
      const log = JSON.parse(await fs.readFile(path.join(dir, "extraction_log.json"), "utf-8"));
      assert.equal(log.cells_completed, 0);
      assert.ok(log.warnings.length > 0, "the per-mirror detail stays in the log");

      const hosts = stubFetch((url) =>
        url.hostname === "overpass.openstreetmap.fr" ? json({ elements: [] }) : undiciError("ENOTFOUND", url.hostname)
      );
      const ok = await discoverBusinesses(plan, dir, config);
      assert.equal(ok.cells_completed, 1);
      assert.deepEqual(hosts, ["overpass-api.de", "overpass.openstreetmap.fr"]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("only mentions HTTPS_PROXY when one is set and Node is not already using it", () => {
    const flag = "--use-env-proxy";
    const proxy = "http://user:hunter2@proxy.example:8080";
    assert.equal(proxyHint({}, [], true), null);
    assert.equal(proxyHint({ HTTPS_PROXY: proxy, NODE_USE_ENV_PROXY: "1" }, [], true), null);
    assert.equal(proxyHint({ HTTPS_PROXY: proxy, NODE_OPTIONS: flag }, [], true), null);
    assert.equal(proxyHint({ HTTPS_PROXY: proxy }, [flag], true), null);
    const supported = proxyHint({ HTTPS_PROXY: proxy }, [], true) ?? "";
    assert.match(supported, /NODE_USE_ENV_PROXY=1/);
    const tooOld = proxyHint({ https_proxy: proxy }, [], false) ?? "";
    assert.match(tooOld, /22\.21/);
    for (const hint of [supported, tooOld]) assert.doesNotMatch(hint, /hunter2|proxy\.example/);
  });

  it("MCP tools return the same message as an isError result", async () => {
    stubFetch((url) => undiciError("ENOTFOUND", url.hostname));
    const [a, b] = InMemoryTransport.createLinkedPair();
    const server = createMzmServer(testConfig());
    const client = new Client({ name: "t", version: "1" });
    await Promise.all([server.connect(a), client.connect(b)]);
    try {
      for (const name of ["mzm_plan_zone_grid", "mzm_run_pipeline"]) {
        const res = await client.callTool({ name, arguments: { zone_query: "Testville" } });
        assert.equal(res.isError, true);
        const { error } = JSON.parse((res.content as Array<{ text: string }>)[0].text);
        assert.match(error, /nominatim\.openstreetmap\.org/, name);
        assert.match(error, /ENOTFOUND/, name);
        assert.match(error, /retry/i, name);
      }
    } finally {
      await client.close();
    }
  });

  it("CLI exits 1 with the actionable message on stderr and nothing on stdout", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-cli-err-"));
    try {
      const preload = path.join(dir, "offline.mjs");
      await fs.writeFile(
        preload,
        `globalThis.fetch = async (u) => { const h = new URL(u).hostname;
          throw new TypeError("fetch failed", { cause: Object.assign(new Error("getaddrinfo ENOTFOUND " + h), { code: "ENOTFOUND" }) }); };`
      );
      const run = (env: NodeJS.ProcessEnv) =>
        new Promise<{ code: unknown; stdout: string; stderr: string }>((resolve) => {
          execFile(
            process.execPath,
            ["--import", pathToFileURL(preload).href, path.resolve("dist/src/index.js"), "web development", "Soho, Málaga", "--quick"],
            { env: { ...process.env, MZM_OUTPUT_DIR: dir, ...env } },
            (err, stdout, stderr) => resolve({ code: err?.code, stdout, stderr })
          );
        });

      const offline = await run({ GOOGLE_PLACES_API_KEY: FAKE_KEY });
      assert.equal(offline.code, 1);
      assert.equal(offline.stdout, "");
      assert.match(offline.stderr, /nominatim\.openstreetmap\.org/);
      assert.match(offline.stderr, /ENOTFOUND/);
      assert.match(offline.stderr, /Next step/);
      assert.ok(!offline.stderr.includes(FAKE_KEY));

      // No interpreter on PATH: say so before spending time on the network.
      const noPython = await run({ PATH: dir, MZM_PYTHON: "" });
      assert.equal(noPython.code, 1);
      assert.match(noPython.stderr, /Python 3/);
      assert.match(noPython.stderr, /MZM_PYTHON/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("plugin launcher", () => {
  it("starts from an npm install whose dependencies were hoisted, without reinstalling", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-hoisted-"));
    try {
      const sdk = path.join(dir, "node_modules/@modelcontextprotocol/sdk");
      const pkg = path.join(dir, "node_modules/@bobbydelhi/mzm");
      await fs.mkdir(path.join(sdk, "server"), { recursive: true });
      await fs.writeFile(path.join(sdk, "server/stdio.js"), "");
      await fs.mkdir(path.join(pkg, "dist/src"), { recursive: true });
      await fs.mkdir(path.join(pkg, "scripts"));
      await fs.writeFile(path.join(pkg, "dist/src/index.js"), 'process.stdout.write("started");');
      await fs.copyFile("scripts/start-mcp.mjs", path.join(pkg, "scripts/start-mcp.mjs"));

      const res = await new Promise<{ err: unknown; stdout: string; stderr: string }>((resolve) => {
        // Empty PATH: any attempt to run npm fails instead of touching the network.
        execFile(
          process.execPath,
          [path.join(pkg, "scripts/start-mcp.mjs")],
          { env: { ...process.env, PATH: dir } },
          (err, stdout, stderr) => resolve({ err, stdout, stderr })
        );
      });
      assert.equal(res.err, null, res.stderr);
      assert.equal(res.stdout, "started");
      assert.equal(res.stderr, "");
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
