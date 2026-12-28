import fs from "node:fs/promises";
import path from "node:path";
import type {
  AuditEnvelope,
  AuditRecord,
  AuditStatus,
  AuditSummary,
  BusinessesBaseEnvelope,
  MODULE_FILENAMES,
  OpportunitiesEnvelope,
  RunManifest,
  RunMode,
} from "./types.js";
import { MODULE_FILENAMES as MOD_FILES } from "./types.js";
import { fileExists, readJsonIfExists, writeJson } from "./fs-bridge.js";
import { assertInsideOutputDirReal, isoNow, resolveSafeRunDir } from "./utils.js";

const VALID_STATUSES = new Set<AuditStatus>([
  "ok",
  "partial",
  "not_found",
  "blocked",
  "unavailable",
  "error",
]);

const NON_VERIFIED_STATUSES = new Set<AuditStatus>(["blocked", "unavailable", "error"]);

export function recomputeAuditSummary(records: AuditRecord[], warnings: string[] = []): AuditSummary {
  const counts: AuditSummary = {
    total_businesses: records.length,
    ok: 0,
    partial: 0,
    not_found: 0,
    blocked: 0,
    unavailable: 0,
    error: 0,
    warnings: Array.from(new Set(warnings)),
  };
  for (const r of records) {
    if (VALID_STATUSES.has(r.status)) {
      counts[r.status] = Number(counts[r.status]) + 1;
    }
  }
  return counts;
}

// Parallel auditors may merge batches into the same module file. Serialize the
// read-merge-write cycle per file so no batch silently overwrites another.
const pendingModuleWrites = new Map<string, Promise<unknown>>();

async function withModuleLock<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const key = path.resolve(filePath);
  const previous = pendingModuleWrites.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(task);
  pendingModuleWrites.set(key, current);
  try {
    return await current;
  } finally {
    if (pendingModuleWrites.get(key) === current) pendingModuleWrites.delete(key);
  }
}

export async function saveAuditModule(
  runDir: string,
  moduleId: keyof typeof MODULE_FILENAMES,
  zoneId: string,
  runMode: RunMode,
  records: AuditRecord[],
  warnings: string[] = [],
  merge = false
): Promise<{ path: string; envelope: AuditEnvelope }> {
  return withModuleLock(path.join(runDir, MOD_FILES[moduleId]), () =>
    writeAuditModule(runDir, moduleId, zoneId, runMode, records, warnings, merge)
  );
}

async function writeAuditModule(
  runDir: string,
  moduleId: keyof typeof MODULE_FILENAMES,
  zoneId: string,
  runMode: RunMode,
  records: AuditRecord[],
  warnings: string[],
  merge: boolean
): Promise<{ path: string; envelope: AuditEnvelope }> {
  const filename = MOD_FILES[moduleId];
  const filePath = path.join(runDir, filename);

  // Deduplicate incoming records by business_id (last write wins)
  const dedupedIncoming = new Map<string, AuditRecord>();
  for (const r of records) {
    const mustNullScore = NON_VERIFIED_STATUSES.has(r.status);
    const safeScore =
      mustNullScore || r.score === null || !Number.isFinite(r.score)
        ? null
        : Math.max(0, Math.min(100, Math.round(r.score)));
    const safeConf = Number.isFinite(r.confidence)
      ? Math.max(0, Math.min(1, Number(r.confidence.toFixed(2))))
      : 0;
    dedupedIncoming.set(r.business_id, {
      ...r,
      score: safeScore,
      confidence: safeConf,
      signals: r.signals ?? {},
      gaps: r.gaps ?? [],
      evidence: r.evidence ?? [],
    });
  }

  let finalRecords: AuditRecord[];
  let mergedWarnings = [...warnings];

  if (merge) {
    const existing = await readJsonIfExists<AuditEnvelope>(filePath);
    const byId = new Map<string, AuditRecord>();
    if (existing?.records && (!existing.zone_id || existing.zone_id === zoneId)) {
      for (const prev of existing.records) byId.set(prev.business_id, prev);
      if (Array.isArray(existing.summary?.warnings)) {
        mergedWarnings = [...existing.summary.warnings, ...mergedWarnings];
      }
    }
    for (const [bid, next] of dedupedIncoming.entries()) {
      const prev = byId.get(bid);
      // Do not overwrite an existing verified 'ok' record with a transient blocked/unavailable/error result
      if (prev && prev.status === "ok" && NON_VERIFIED_STATUSES.has(next.status)) {
        mergedWarnings.push(`Kept previous 'ok' record for ${bid} instead of '${next.status}'`);
        continue;
      }
      byId.set(bid, next);
    }
    finalRecords = Array.from(byId.values()).sort((a, b) =>
      a.business_id.localeCompare(b.business_id)
    );
  } else {
    finalRecords = Array.from(dedupedIncoming.values()).sort((a, b) =>
      a.business_id.localeCompare(b.business_id)
    );
  }

  const envelope: AuditEnvelope = {
    module_id: moduleId,
    schema_version: "1.0",
    zone_id: zoneId,
    run_mode: runMode,
    captured_at: isoNow(),
    records: finalRecords,
    summary: recomputeAuditSummary(finalRecords, mergedWarnings),
  };

  await writeJson(filePath, envelope);
  return { path: filePath, envelope };
}

export interface RunOverview {
  zone_id: string;
  date: string;
  run_dir: string;
  zone_query: string | null;
  run_mode: RunMode | null;
  businesses_count: number;
  modules_present: string[];
  has_opportunities: boolean;
  has_report_md: boolean;
  has_report_html: boolean;
  has_csv: boolean;
  tier_a: number | null;
  warnings?: string[];
}

export async function listRuns(outputDir: string): Promise<RunOverview[]> {
  const results: RunOverview[] = [];
  let zoneEntries: string[] = [];
  try {
    zoneEntries = await fs.readdir(outputDir);
  } catch {
    return results;
  }

  for (const zoneId of zoneEntries) {
    const zonePath = path.join(outputDir, zoneId);
    const stat = await fs.lstat(zonePath).catch(() => null);
    if (!stat?.isDirectory() || stat.isSymbolicLink()) continue;
    const dates = await fs.readdir(zonePath).catch(() => []);
    for (const date of dates) {
      const runDir = path.join(zonePath, date);
      const dStat = await fs.lstat(runDir).catch(() => null);
      if (!dStat?.isDirectory() || dStat.isSymbolicLink()) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

      const warnings: string[] = [];
      const safeRead = async <T>(p: string): Promise<T | null> => {
        try {
          return await readJsonIfExists<T>(p);
        } catch (err) {
          warnings.push(`Corrupt JSON (${path.basename(p)}): ${(err as Error).message}`);
          return null;
        }
      };

      const manifest = await safeRead<RunManifest>(path.join(runDir, "run_manifest.json"));
      const base = await safeRead<BusinessesBaseEnvelope>(path.join(runDir, "businesses_base.json"));
      const opp = await safeRead<OpportunitiesEnvelope>(path.join(runDir, "opportunities.json"));

      const modulesPresent: string[] = [];
      if (base) modulesPresent.push("mzm-01-maps-zone-discovery");
      for (const [modId, fname] of Object.entries(MOD_FILES)) {
        if (await fileExists(path.join(runDir, fname))) {
          modulesPresent.push(modId);
        }
      }
      if (opp) modulesPresent.push("mzm-12-diagnosis-offer-scoring");

      results.push({
        zone_id: zoneId,
        date,
        run_dir: runDir,
        zone_query: manifest?.zone_query ?? null,
        run_mode: manifest?.run_mode ?? base?.run_mode ?? null,
        businesses_count: base?.businesses?.length ?? 0,
        modules_present: modulesPresent,
        has_opportunities: Boolean(opp),
        has_report_md: await fileExists(path.join(runDir, "mzm_report.md")),
        has_report_html: await fileExists(path.join(runDir, "report.html")),
        has_csv: await fileExists(path.join(runDir, "prospects.csv")),
        tier_a: opp?.summary?.tier_a ?? null,
        ...(warnings.length > 0 ? { warnings } : {}),
      });
    }
  }

  return results.sort((a, b) => `${b.date}/${b.zone_id}`.localeCompare(`${a.date}/${a.zone_id}`));
}

export async function resolveRunDirArg(
  outputDir: string,
  args: { run_dir?: string; zone_id?: string; date?: string }
): Promise<string> {
  if (args.run_dir) {
    return assertInsideOutputDirReal(outputDir, args.run_dir);
  }
  if (args.zone_id && args.date) {
    const lexical = resolveSafeRunDir(outputDir, args.zone_id, args.date);
    return assertInsideOutputDirReal(outputDir, lexical);
  }
  throw new Error("Provide either 'run_dir' or both 'zone_id' and 'date'.");
}

// opportunities.json goes last: a copy that has it is complete
const KEPT_FILES = ["businesses_base.json", "prospects.csv", "mzm_report.md", "report.html", "opportunities.json"];

/**
 * Repeating a zone on the same day writes in the same folder, and free map servers do not always
 * answer the same. Copy the earlier results to `previous/<time>/` before they are replaced.
 */
export async function keepPreviousRun(outputDir: string, runDir: string): Promise<{ dir: string; businesses: number } | null> {
  const earlier = await readJsonIfExists<OpportunitiesEnvelope>(path.join(runDir, "opportunities.json")).catch(() => null);
  if (!Array.isArray(earlier?.records) || earlier.records.length === 0) return null;
  const time = String(earlier.captured_at ?? "").replace(/^.*T/, "").replace(/[^0-9]/g, "").slice(0, 6) || "earlier";
  const previous = path.join(runDir, "previous");
  const isFile = async (p: string) => (await fs.lstat(p).catch(() => null))?.isFile() ?? false;
  let dir = path.join(previous, time);
  // A link could lead to another run, whose files are not ours to replace
  for (const folder of [previous, dir]) {
    const existing = await fs.lstat(folder).catch(() => null);
    if (existing && !existing.isDirectory()) throw new Error(`${folder} is not a folder`);
  }
  // Never write in a folder that exists: a link placed inside could lead anywhere
  for (let n = 2; await fileExists(dir); n++) {
    if (await isFile(path.join(dir, "opportunities.json"))) return { dir, businesses: earlier.records.length };
    dir = path.join(previous, `${time}-${n}`);
  }
  await assertInsideOutputDirReal(outputDir, dir);
  await fs.mkdir(dir, { recursive: true });
  const gifts = path.join(runDir, "gifts");
  if ((await fs.lstat(gifts).catch(() => null))?.isDirectory()) {
    await fs.cp(gifts, path.join(dir, "gifts"), { recursive: true, filter: async (src) => !(await fs.lstat(src)).isSymbolicLink() });
  }
  for (const name of KEPT_FILES) {
    const from = path.join(runDir, name);
    if (await isFile(from)) await fs.copyFile(from, path.join(dir, name));
  }
  return { dir, businesses: earlier.records.length };
}
