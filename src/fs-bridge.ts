import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { SCRIPTS_ROOT } from "./config.js";

const execFileAsync = promisify(execFile);

const ALLOWED_SCRIPTS = new Set([
  "dedupe_businesses.py",
  "validate_run.py",
  "export_csv.py",
  "validate_skills.py",
]);

export interface ScriptResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut?: boolean;
}

let cachedPythonBin: string | null = null;

function isPython3Version(versionOutput: string): boolean {
  return /\bPython\s+3\.\d+/i.test(versionOutput);
}

async function resolvePythonBin(): Promise<string> {
  if (cachedPythonBin) return cachedPythonBin;
  const candidates = [
    process.env.MZM_PYTHON?.trim(),
    "python3",
    "python",
  ].filter((c): c is string => Boolean(c));

  for (const bin of candidates) {
    try {
      const { stdout, stderr } = await execFileAsync(bin, ["--version"], { timeout: 5000 });
      const combined = `${stdout} ${stderr}`.trim();
      if (isPython3Version(combined)) {
        cachedPythonBin = bin;
        return bin;
      }
    } catch {
      // try next candidate
    }
  }
  return "python3";
}

export async function runPythonScript(
  scriptName: string,
  args: string[]
): Promise<ScriptResult> {
  if (!ALLOWED_SCRIPTS.has(scriptName)) {
    return {
      ok: false,
      stdout: "",
      stderr: `Disallowed script: ${scriptName}`,
      exitCode: 1,
    };
  }
  const pythonBin = await resolvePythonBin();
  const scriptPath = path.join(SCRIPTS_ROOT, scriptName);
  try {
    const { stdout, stderr } = await execFileAsync(pythonBin, [scriptPath, ...args], {
      maxBuffer: 10 * 1024 * 1024,
      timeout: 60_000,
      env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
    });
    return { ok: true, stdout: stdout.trim(), stderr: stderr.trim(), exitCode: 0 };
  } catch (err: unknown) {
    const e = err as {
      stdout?: string;
      stderr?: string;
      code?: number | string;
      killed?: boolean;
      message?: string;
    };
    const timedOut = Boolean(e.killed);
    return {
      ok: false,
      stdout: (e.stdout ?? "").toString().trim(),
      stderr: timedOut
        ? `Script ${scriptName} timed out after 60s`
        : (e.stderr ?? e.message ?? "Python execution failed").toString().trim(),
      exitCode: typeof e.code === "number" ? e.code : 1,
      timedOut,
    };
  }
}

export async function checkPythonAvailable(): Promise<{ ok: boolean; version: string; bin: string }> {
  const pythonBin = await resolvePythonBin();
  try {
    const { stdout, stderr } = await execFileAsync(pythonBin, ["--version"], { timeout: 5000 });
    const version = (stdout || stderr).trim();
    return { ok: isPython3Version(version), version: version || "unknown", bin: pythonBin };
  } catch {
    return { ok: false, version: "not_found", bin: pythonBin };
  }
}

/**
 * Atomic JSON write (temp file + rename) to prevent truncated run files on crash.
 */
export async function writeJson(filePath: string, data: unknown): Promise<void> {
  await writeTextAtomic(filePath, JSON.stringify(data, null, 2) + "\n");
}

/**
 * Atomic UTF-8 text write (temp file + rename) to prevent truncated artifacts on crash.
 */
export async function writeTextAtomic(filePath: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmpPath, content, "utf-8");
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

export async function readJsonIfExists<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return JSON.parse(raw) as T;
  } catch (err: unknown) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === "ENOENT") return null;
    throw err;
  }
}

export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function writeJsonl(filePath: string, rows: unknown[]): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const payload = rows.length > 0 ? rows.map((r) => JSON.stringify(r)).join("\n") + "\n" : "";
  const tmpPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmpPath, payload, "utf-8");
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

export async function appendJsonl(filePath: string, rows: unknown[]): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  if (rows.length === 0) return;
  const payload = rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
  await fs.appendFile(filePath, payload, "utf-8");
}

export async function readJsonlIfExists<T>(filePath: string): Promise<T[]> {
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => JSON.parse(l) as T);
  } catch (err: unknown) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === "ENOENT") return [];
    throw err;
  }
}
