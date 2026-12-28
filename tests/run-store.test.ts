import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { keepPreviousRun, listRuns, resolveRunDirArg, saveAuditModule } from "../src/run-store.js";
import type { AuditEnvelope, AuditRecord } from "../src/types.js";
import { auditRecord } from "./support.js";

const MODULE = "mzm-03-web-conversion-audit";

describe("run store", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-store-"));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  const save = (records: AuditRecord[], merge = false, zone = "es-test") =>
    saveAuditModule(dir, MODULE, zone, "deep", records, [], merge);

  it("keeps the results of an earlier run on the same day", async () => {
    const runDir = path.join(dir, "ma-x", "2026-12-28");
    await fs.mkdir(path.join(runDir, "gifts"), { recursive: true });
    assert.equal(await keepPreviousRun(dir, runDir), null);
    await fs.writeFile(path.join(runDir, "opportunities.json"), JSON.stringify({ captured_at: "2026-12-28T10:11:12Z", records: [{}, {}] }));
    await fs.writeFile(path.join(runDir, "report.html"), "old");
    await fs.writeFile(path.join(runDir, "gifts", "a.html"), "gift");
    const kept = await keepPreviousRun(dir, runDir);
    assert.deepEqual(kept, { dir: path.join(runDir, "previous", "101112"), businesses: 2 });
    assert.equal(await fs.readFile(path.join(kept!.dir, "report.html"), "utf-8"), "old");
    assert.equal(await fs.readFile(path.join(kept!.dir, "gifts", "a.html"), "utf-8"), "gift");
    assert.deepEqual(await listRuns(dir).then((r) => r.length), 1);
    if (process.platform === "win32") return;
    // Never through a link into another run
    await fs.rm(path.join(runDir, "previous"), { recursive: true });
    await fs.mkdir(path.join(dir, "other"));
    await fs.symlink(path.join(dir, "other"), path.join(runDir, "previous"));
    await assert.rejects(keepPreviousRun(dir, runDir), /is not a folder/);
    assert.deepEqual(await fs.readdir(path.join(dir, "other")), []);
  });

  it("keeps every record when parallel auditors merge into the same module", async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `bzm_${String(i).padStart(4, "0")}`);
    const saved = await Promise.all(ids.map((id) => save([auditRecord({ business_id: id })], true)));
    const onDisk = JSON.parse(await fs.readFile(saved[0].path, "utf-8")) as AuditEnvelope;
    assert.deepEqual(onDisk.records.map((r) => r.business_id), ids);
    assert.equal(onDisk.summary.ok, ids.length);
  });

  it("does not let one failed write block the next one", async () => {
    const file = path.join(dir, "web_audit.json");
    await fs.writeFile(file, "{corrupt");
    await assert.rejects(() => save([auditRecord()], true));
    const { envelope } = await save([auditRecord()]);
    assert.equal(envelope.records.length, 1);
  });

  it("drops scores that were never verified, whatever the caller sends", async () => {
    const { envelope } = await save([
      auditRecord({ business_id: "a", status: "blocked", score: 88 }),
      auditRecord({ business_id: "b", status: "unavailable", score: 0 }),
      auditRecord({ business_id: "c", status: "error", score: 50 }),
      auditRecord({ business_id: "d", status: "ok", score: Number.NaN }),
    ]);
    assert.deepEqual(envelope.records.map((r) => r.score), [null, null, null, null]);
  });

  it("clamps out-of-range scores and confidence", async () => {
    const { envelope } = await save([
      auditRecord({ business_id: "a", score: 240, confidence: 7 }),
      auditRecord({ business_id: "b", score: -3, confidence: Number.NaN }),
    ]);
    assert.deepEqual(envelope.records.map((r) => [r.score, r.confidence]), [[100, 1], [0, 0]]);
  });

  it("does not replace a verified record with a transient failure, and says so", async () => {
    await save([auditRecord({ score: 81 })]);
    const { envelope } = await save([auditRecord({ status: "error", score: null })], true);
    assert.equal(envelope.records[0].score, 81);
    assert.ok(envelope.summary.warnings.some((w) => w.includes("bzm_0001")));
  });

  it("never mixes records from another zone when merging", async () => {
    await save([auditRecord({ business_id: "old" })], false, "es-madrid");
    const { envelope } = await save([auditRecord({ business_id: "new" })], true, "es-malaga");
    assert.deepEqual(envelope.records.map((r) => r.business_id), ["new"]);
  });

  it("lists healthy runs newest first and flags corrupt ones instead of failing", async () => {
    for (const date of ["2026-01-02", "2026-03-04", "not-a-date"]) {
      await fs.mkdir(path.join(dir, "es-test", date), { recursive: true });
    }
    await fs.writeFile(path.join(dir, "es-test", "2026-01-02", "businesses_base.json"), "{oops");
    const runs = await listRuns(dir);
    assert.deepEqual(runs.map((r) => r.date), ["2026-03-04", "2026-01-02"]);
    assert.match(runs[1].warnings?.[0] ?? "", /Corrupt JSON/);
  });

  it("rejects run directories outside the output directory", async () => {
    await assert.rejects(() => resolveRunDirArg(dir, { run_dir: path.join(dir, "..") }));
    await assert.rejects(() => resolveRunDirArg(dir, { run_dir: `${dir}-sibling` }));
    await assert.rejects(() => resolveRunDirArg(dir, { zone_id: "../x", date: "2026-01-02" }));
    await assert.rejects(() => resolveRunDirArg(dir, { zone_id: "es-test" }));
  });
});
