#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { collectDoctorReport, loadConfig, PACKAGE_VERSION, SKILLS_ROOT } from "./config.js";
import { checkPythonAvailable, runPythonScript } from "./fs-bridge.js";
import { parseDirectCliInvocation } from "./niche.js";
import { executeMzmPipeline } from "./pipeline.js";
import { assertPythonAvailable, createMzmServer } from "./server.js";
import { listRuns } from "./run-store.js";
import { EXPECTED_SKILLS } from "./types.js";

function printHelp(): void {
  process.stdout.write(`MZM (Money Zone Maker) v${PACKAGE_VERSION} — MCP Server, Agent Skills & Niche CLI

Usage:
  mzm "<niche>" <zone> [opts]                Run end-to-end audit for a quoted offer/niche and zone
    --quick                                  Fast sampling mode (~25 businesses; default: deep)
    --max-results <N>                        Cap discovered results (1–300)
    --country <CC>                           ISO 2-letter country code hint (e.g. ES, US)
    --locale <loc>                           Search locale override (e.g. es-ES, en-US)
    --lang <en|es>                           Report language override (default: en; Spanish prompt overrides to es)
    --categories <a,b,c>                     Comma-separated business categories override
    --no-pagespeed                           Skip Google PageSpeed API calls
  mzm runs                                   List saved MZM runs in MZM_OUTPUT_DIR (JSON)
  mzm-mcp [serve]                            Start MCP server over stdio (default)
  mzm-mcp serve --http [--port N] [--host H] Start Streamable HTTP MCP server (default 127.0.0.1:3141)
  mzm-mcp install-skills [opts]              Install MZM Agent Skills into a local directory
    --target <dir>                           Destination directory (default: .agents/skills)
    --claude                                 Shortcut for --target .claude/skills
    --cursor                                 Shortcut for --target .cursor/skills
    --skill <name>                           Install only one skill (e.g. mzm-orchestrator)
  mzm-mcp doctor                             Check Node, Python 3, 13 skills, plugin manifests, and connectors
  mzm-mcp --version | -v                     Show package version
  mzm-mcp --help | -h                        Show this help message

Aliases:
  mzm (identical to mzm-mcp)
`);
}

function expandEqFlags(rawArgs: string[]): string[] {
  const out: string[] = [];
  for (const tok of rawArgs) {
    if (tok.startsWith("--") && tok.includes("=")) {
      const idx = tok.indexOf("=");
      out.push(tok.slice(0, idx), tok.slice(idx + 1));
    } else {
      out.push(tok);
    }
  }
  return out;
}

function getFlagValue(args: string[], flag: string): string | undefined {
  let found: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== flag) continue;
    if (found !== undefined) {
      throw new Error(`Duplicate flag '${flag}'.`);
    }
    const next = args[i + 1];
    if (next === undefined || !next.trim() || next.startsWith("-")) {
      throw new Error(`Flag '${flag}' requires a non-empty value.`);
    }
    found = next.trim();
    i++;
  }
  return found;
}

const SKIP_COPY_NAMES = new Set(["__pycache__", ".DS_Store"]);

async function copyDir(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP_COPY_NAMES.has(entry.name)) continue;
    if (/\.py[cod]$/.test(entry.name)) continue;
    if (entry.isSymbolicLink()) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function runInstallSkills(args: string[]): Promise<void> {
  const allowedFlags = new Set(["--target", "--claude", "--cursor", "--skill"]);
  const seenFlags = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token.startsWith("-")) {
      if (!allowedFlags.has(token)) {
        throw new Error(`Unknown flag for install-skills: ${token}`);
      }
      if (seenFlags.has(token)) {
        throw new Error(`Duplicate flag for install-skills: ${token}`);
      }
      seenFlags.add(token);
      if (token === "--target" || token === "--skill") {
        const next = args[i + 1];
        if (next === undefined || !next.trim() || next.startsWith("-")) {
          throw new Error(`Flag '${token}' requires a non-empty value.`);
        }
        i++;
      }
    } else {
      throw new Error(`Unexpected positional argument for install-skills: ${token}`);
    }
  }

  const hasClaude = args.includes("--claude");
  const hasCursor = args.includes("--cursor");
  const rawTarget = getFlagValue(args, "--target");
  const shortcutCount = Number(hasClaude) + Number(hasCursor) + Number(rawTarget !== undefined);
  if (shortcutCount > 1) {
    throw new Error("Specify only one of --claude, --cursor, or --target.");
  }

  const target = hasClaude
    ? path.resolve(".claude/skills")
    : hasCursor
      ? path.resolve(".cursor/skills")
      : path.resolve(rawTarget ?? ".agents/skills");
  const singleSkill = getFlagValue(args, "--skill");
  const toInstall = singleSkill ? [singleSkill] : [...EXPECTED_SKILLS];

  for (const skillId of toInstall) {
    if (!(EXPECTED_SKILLS as readonly string[]).includes(skillId)) {
      throw new Error(`Unknown skill '${skillId}'.`);
    }
    const src = path.join(SKILLS_ROOT, skillId);
    const dest = path.join(target, skillId);
    await copyDir(src, dest);
    process.stderr.write(`Installed ${skillId} -> ${dest}\n`);
  }
  process.stderr.write(`Done: ${toInstall.length} skill(s) installed in ${target}\n`);
}

async function runDoctor(): Promise<void> {
  const config = loadConfig();
  const report = await collectDoctorReport(config, {
    checkPython: checkPythonAvailable,
    validateSkills: () => runPythonScript("validate_skills.py", []),
  });
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (report.status !== "healthy") process.exitCode = 1;
}

async function startStdio(): Promise<void> {
  const server = createMzmServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(
    `MZM MCP Server v${PACKAGE_VERSION} running on stdio (20 tools, 8 resources [5 static + 3 templates], 3 prompts ready).\n`
  );
}

interface SessionEntry {
  transport: StreamableHTTPServerTransport;
  lastSeen: number;
}

const MAX_HTTP_SESSIONS = 100;
const SESSION_TTL_MS = 30 * 60 * 1000;

function formatHostForUrl(host: string): string {
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

async function startHttp(port: number, host: string): Promise<void> {
  const cleanHost = host.replace(/^\[|\]$/g, "");
  const isLoopback = cleanHost === "127.0.0.1" || cleanHost === "localhost" || cleanHost === "::1";
  if (!isLoopback) {
    process.stderr.write(
      `WARNING: Binding MZM HTTP MCP server to non-loopback host '${cleanHost}' without built-in authentication.\n`
    );
  }

  const sessions = new Map<string, SessionEntry>();
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - SESSION_TTL_MS;
    for (const [sid, entry] of sessions.entries()) {
      if (entry.lastSeen < cutoff) {
        sessions.delete(sid);
        entry.transport.close().catch(() => undefined);
      }
    }
  }, 60_000);
  cleanupTimer.unref();

  const allowedHosts = isLoopback
    ? ["127.0.0.1", "localhost", "[::1]", `127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]
    : undefined;
  const hostForUrl = formatHostForUrl(cleanHost);

  const httpServer = http.createServer(async (req, res) => {
    try {
      const hostHeader = req.headers.host ?? `${hostForUrl}:${port}`;
      const reqUrl = new URL(req.url ?? "/", `http://${hostHeader}`);

      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID",
          "Access-Control-Expose-Headers": "Mcp-Session-Id",
        });
        res.end();
        return;
      }

      if (reqUrl.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: "ok",
            server: "mzm-mcp",
            version: PACKAGE_VERSION,
            sessions: sessions.size,
          })
        );
        return;
      }

      if (reqUrl.pathname !== "/mcp") {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Not found. Use /mcp or /health" }));
        return;
      }

      const sessionId = req.headers["mcp-session-id"];
      if (typeof sessionId === "string" && sessions.has(sessionId)) {
        const entry = sessions.get(sessionId)!;
        entry.lastSeen = Date.now();
        await entry.transport.handleRequest(req, res);
        return;
      }

      if (req.method === "POST" && !sessionId) {
        if (sessions.size >= MAX_HTTP_SESSIONS) {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Too many active MCP sessions. Retry later." }));
          return;
        }
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          enableDnsRebindingProtection: isLoopback,
          allowedHosts,
          onsessioninitialized: (sid) => {
            sessions.set(sid, { transport, lastSeen: Date.now() });
          },
        });
        transport.onclose = () => {
          if (transport.sessionId) sessions.delete(transport.sessionId);
        };
        const server = createMzmServer();
        await server.connect(transport);
        try {
          await transport.handleRequest(req, res);
        } catch (err) {
          if (transport.sessionId) sessions.delete(transport.sessionId);
          await transport.close().catch(() => undefined);
          throw err;
        }
        return;
      }

      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid or missing MCP session" }));
    } catch (err) {
      process.stderr.write(`[mzm-http] Request error: ${(err as Error).message}\n`);
      if (!res.headersSent) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Bad request" }));
      } else {
        res.end();
      }
    }
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(cleanupTimer);
    for (const entry of sessions.values()) {
      await entry.transport.close().catch(() => undefined);
    }
    sessions.clear();
    httpServer.closeAllConnections?.();
    const forceTimer = setTimeout(() => process.exit(0), 3000);
    forceTimer.unref();
    httpServer.close(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      clearInterval(cleanupTimer);
      reject(err);
    };
    httpServer.once("error", onError);
    httpServer.listen(port, cleanHost, () => {
      httpServer.off("error", onError);
      resolve();
    });
  });
  httpServer.on("error", (err) => {
    process.stderr.write(`[mzm-http] Server error: ${err.message}\n`);
  });
  process.stderr.write(`MZM MCP Server listening at http://${hostForUrl}:${port}/mcp (health: /health)\n`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  if (args.length === 1 && (args[0] === "--version" || args[0] === "-v" || args[0] === "version")) {
    process.stdout.write(`${PACKAGE_VERSION}\n`);
    return;
  }

  const cmd = args[0];
  if (cmd === "install-skills") {
    await runInstallSkills(expandEqFlags(args.slice(1)));
    return;
  }
  if (cmd === "doctor") {
    if (args.length > 1) {
      throw new Error(`Unexpected arguments for doctor: ${args.slice(1).join(" ")}`);
    }
    await runDoctor();
    return;
  }
  if (cmd === "runs" || cmd === "list-runs") {
    if (args.length > 1) {
      throw new Error(`Unexpected arguments for ${cmd}: ${args.slice(1).join(" ")}`);
    }
    const config = loadConfig();
    const runs = await listRuns(config.outputDir);
    process.stdout.write(JSON.stringify({ output_dir: config.outputDir, count: runs.length, runs }, null, 2) + "\n");
    return;
  }
  if (cmd === undefined || cmd === "serve") {
    const serveArgs = expandEqFlags(cmd === "serve" ? args.slice(1) : args);
    const isHttp = serveArgs.includes("--http");
    const allowedServeFlags = new Set(["--http", "--port", "--host"]);
    const seenFlags = new Set<string>();
    for (let i = 0; i < serveArgs.length; i++) {
      const tok = serveArgs[i];
      if (!allowedServeFlags.has(tok)) {
        throw new Error(`Unknown option for serve: ${tok}. Run 'mzm-mcp --help' for usage.`);
      }
      if (seenFlags.has(tok)) {
        throw new Error(`Duplicate option for serve: ${tok}.`);
      }
      seenFlags.add(tok);
      if (tok === "--port" || tok === "--host") {
        const next = serveArgs[i + 1];
        if (next === undefined || !next.trim() || next.startsWith("-")) {
          throw new Error(`Flag '${tok}' requires a non-empty value.`);
        }
        i++;
      }
    }
    if (!isHttp) {
      if (serveArgs.length > 0) {
        throw new Error("Flags --port/--host require --http.");
      }
      await startStdio();
      return;
    }
    const rawPort = getFlagValue(serveArgs, "--port") ?? (process.env.MZM_PORT?.trim() || "3141");
    const port = Number(rawPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Invalid port '${rawPort}'. Expected integer between 1 and 65535.`);
    }
    const host = getFlagValue(serveArgs, "--host") ?? (process.env.MZM_HOST?.trim() || "127.0.0.1");
    await startHttp(port, host);
    return;
  }

  const direct = parseDirectCliInvocation(args);
  if (direct) {
    const config = loadConfig();
    await assertPythonAvailable();
    const res = await executeMzmPipeline(
      {
        zone_query: direct.zoneQuery,
        niche: direct.niche,
        categories: direct.categories,
        country_code: direct.countryCode,
        locale: direct.locale,
        run_mode: direct.runMode,
        report_language: direct.reportLanguage,
        max_results: direct.maxResults,
        include_pagespeed: direct.includePagespeed,
      },
      config
    );
    process.stdout.write(JSON.stringify(res, null, 2) + "\n");
    if (!res.validation_ok) process.exitCode = 1;
    return;
  }

  throw new Error(`Unknown command '${cmd}'. Run 'mzm-mcp --help' for usage.`);
}

main().catch((err) => {
  process.stderr.write(`Fatal error: ${(err as Error).message}\n`);
  process.exit(1);
});
