import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { readJsonIfExists, runPythonScript, writeJson } from "../src/fs-bridge.js";

// Runs in its own process: the bridge caches the interpreter it finds.
describe("Python bridge and JSON files", () => {
  it("refuses scripts outside the allowlist, including path tricks", async () => {
    for (const name of ["evil.py", "../../../evil.py", "./validate_run.py"]) {
      const res = await runPythonScript(name, []);
      assert.equal(res.ok, false);
      assert.match(res.stderr, /Disallowed script/);
    }
  });

  it("explains the failure when Python is not installed", async () => {
    const saved = { path: process.env.PATH, python: process.env.MZM_PYTHON };
    const emptyDir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-nopython-"));
    try {
      process.env.PATH = emptyDir;
      delete process.env.MZM_PYTHON;
      const res = await runPythonScript("validate_run.py", []);
      assert.equal(res.ok, false);
      assert.match(res.stderr, /python/i, "the user must see why the step failed");
    } finally {
      process.env.PATH = saved.path;
      if (saved.python !== undefined) process.env.MZM_PYTHON = saved.python;
      await fs.rm(emptyDir, { recursive: true, force: true });
    }
  });

  it("writes JSON atomically and distinguishes missing from corrupt files", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-json-"));
    try {
      const file = path.join(dir, "nested", "data.json");
      assert.equal(await readJsonIfExists(file), null);
      await writeJson(file, { name: "Peñón 渋谷" });
      assert.deepEqual(await readJsonIfExists(file), { name: "Peñón 渋谷" });
      assert.deepEqual(await fs.readdir(path.dirname(file)), ["data.json"], "no temp files left behind");
      await fs.writeFile(file, '{"truncated":');
      await assert.rejects(() => readJsonIfExists(file));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
