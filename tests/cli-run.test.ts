import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMzmServer } from "../src/server.js";
import { testConfig } from "./support.js";

const CLI = path.resolve("dist/src/index.js");

/** Offline world: one known place with one business that has no website, and nothing else. */
const OFFLINE_WORLD = `
const json = (v) => new Response(JSON.stringify(v), { headers: { "content-type": "application/json" } });
globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  if (url.hostname === "nominatim.openstreetmap.org") {
    return json(url.search.includes("Testville")
      ? [{ lat: "40.43", lon: "-3.7", boundingbox: ["40.42", "40.44", "-3.72", "-3.69"], address: { country_code: "es" } }]
      : []);
  }
  if (url.pathname === "/api/interpreter") {
    return json({ elements: [{ type: "node", id: 1, lat: 40.43, lon: -3.7, tags: { name: "Casa Uno", amenity: "restaurant" } }] });
  }
  throw new Error("offline: " + url.hostname);
};`;
const OLD_NODE = `
Object.defineProperty(process, "versions", { value: { ...process.versions, node: "18.19.1" } });
Object.defineProperty(process, "version", { value: "v18.19.1" });`;

let dir: string;
let world: string;
let oldNode: string;

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-cli-run-"));
  world = path.join(dir, "world.mjs");
  oldNode = path.join(dir, "old-node.mjs");
  await fs.writeFile(world, OFFLINE_WORLD);
  await fs.writeFile(oldNode, OLD_NODE);
});
after(() => fs.rm(dir, { recursive: true, force: true }));

function exec(command: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  return new Promise<{ code: unknown; stdout: string; stderr: string }>((resolve) => {
    execFile(
      command,
      args,
      { env: { ...process.env, MZM_OUTPUT_DIR: path.join(dir, "runs"), MZM_FREE_APIS: "off", ...env } },
      (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr })
    );
  });
}
const cli = (args: string[], env?: NodeJS.ProcessEnv, preload = world) =>
  exec(process.execPath, ["--import", pathToFileURL(preload).href, CLI, ...args], env);

describe("command line runs", () => {
  it("keeps stdout as JSON for programs and tells people on stderr which file to open", async () => {
    // Options may come before the service too
    const run = await cli(["--quick", "--lang", "en", "web development", "Testville"]);
    assert.equal(run.code, 0, run.stderr);
    const result = JSON.parse(run.stdout);
    assert.equal(result.run_mode, "quick");
    assert.match(run.stderr, /Looking for businesses in "Testville" to offer "web development"/);
    assert.match(run.stderr, /1 businesses in Testville/);
    assert.match(run.stderr, /Verify first +1 of those/);
    assert.ok(run.stderr.includes(pathToFileURL(result.artifacts.report_html).href), run.stderr);
  });

  it("does not bury the summary under JSON in a terminal", { skip: process.platform === "win32" }, async () => {
    const pty = "import pty,sys; sys.exit(pty.spawn(sys.argv[1:]) >> 8)";
    const args = ["--import", pathToFileURL(world).href, CLI, "web development", "Testville", "--quick"];
    const run = await exec("python3", ["-c", pty, process.execPath, ...args]);
    assert.match(run.stdout, /Open the report in your browser/);
    assert.doesNotMatch(run.stdout, /"run_dir"/);
  });

  it("rejects a value option that would swallow the next option", async () => {
    for (const option of ["--categories", "--lang", "--max-results"]) {
      const run = await cli(["web development", "Testville", option, "--quick"]);
      assert.equal(run.code, 1);
      assert.match(run.stderr, new RegExp(`Option ${option} needs a value`));
    }
  });

  it("explains a missing place, a misspelled option and an unquoted service", async () => {
    const noPlace = await cli(["web development"]);
    assert.equal(noPlace.code, 1);
    assert.match(noPlace.stderr, /needs a place/);
    assert.match(noPlace.stderr, /"web development" "Pamplona, Spain" --quick/);

    const typo = await cli(["web development", "Testville", "--quik"]);
    assert.match(typo.stderr, /Unknown option '--quik'/);

    const unquoted = await cli(["web", "design", "Nowhere", "--quick"]);
    assert.match(unquoted.stderr, /No place found for 'design Nowhere'/);
    assert.match(unquoted.stderr, /put it in quotes/);
    const quoted = await cli(["web design", "Nowhere", "--quick"]);
    assert.doesNotMatch(quoted.stderr, /put it in quotes/);
  });

  it("checks the output folder before searching", async () => {
    const file = path.join(dir, "a-file");
    await fs.writeFile(file, "");
    const run = await cli(["web development", "Testville"], { MZM_OUTPUT_DIR: file });
    assert.equal(run.code, 1);
    assert.match(run.stderr, /Cannot write to the output folder/);
    assert.match(run.stderr, /MZM_OUTPUT_DIR/);
    assert.doesNotMatch(run.stderr, /Looking for/);

    const doctor = await cli(["doctor"], { MZM_OUTPUT_DIR: file });
    assert.equal(doctor.code, 1);
    assert.equal(JSON.parse(doctor.stdout).output_dir_writable, false);
    assert.match(doctor.stderr, /Next step: set MZM_OUTPUT_DIR/);
  });

  it("names the Node.js version it needs instead of crashing on an old one", async () => {
    const run = await cli(["web development", "Testville"], {}, oldNode);
    assert.equal(run.code, 1);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, /needs Node\.js 20\.18\.1 or later, and this is v18\.19\.1/);
  });
});

describe("mzm_export_csv without a finished run", () => {
  it("says which tool to run instead of returning a Python traceback", async () => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "t", version: "1" });
    await Promise.all([createMzmServer({ ...testConfig(), outputDir: path.join(dir, "empty") }).connect(a), client.connect(b)]);
    try {
      const res = await client.callTool({ name: "mzm_export_csv", arguments: { zone_id: "es-x", date: "2026-01-01" } });
      assert.equal(res.isError, true);
      const text = (res.content as Array<{ text: string }>)[0].text;
      assert.match(text, /Missing businesses_base\.json.*Run mzm_run_pipeline first/);
      assert.doesNotMatch(text, /Traceback/);
    } finally {
      await client.close();
    }
  });
});
