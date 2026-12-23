#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { describeConnectors, loadConfig, SKILLS_ROOT } from "./config.js";
import { checkPythonAvailable, runPythonScript } from "./fs-bridge.js";
import { createMzmServer } from "./server.js";
import { EXPECTED_SKILLS } from "./types.js";

function printHelp(): void {
  process.stderr.write(`MZM (Money Zone Maker) — MCP Server & Agent Skills CLI

Usage:
  mzm-mcp [serve]                            Start MCP server over stdio (default)
  mzm-mcp serve --http [--port N] [--host H] Start Streamable HTTP MCP server (default 127.0.0.1:3141)
  mzm-mcp install-skills [opts]              Install MZM Agent Skills into a local directory
    --target <dir>                           Destination directory (default: .agents/skills)
    --claude                                 Shortcut for --target .claude/skills
    --cursor                                 Shortcut for --target .cursor/skills
    --skill <name>                           Install only one skill (e.g. mzm-orchestrator)
  mzm-mcp doctor                             Check Node, Python, 13 skills, and active connector tiers
  mzm-mcp --help | -h                        Show this help message

Aliases:
  mzm (identical to mzm-mcp)
`);
}

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  const next = args[idx + 1];
  if (next === undefined || next.startsWith("-")) {
    throw new Error(`Flag '${flag}' requires a value.`);
  }
  return next;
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
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token.startsWith("-")) {
      if (!allowedFlags.has(token)) {
        throw new Error(`Unknown flag for install-skills: ${token}`);
      }
      if (token === "--target" || token === "--skill") i++;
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
  const py = await checkPythonAvailable();
  const skills = await runPythonScript("validate_skills.py", []);
  let outputDirWritable = false;
  try {
    await fs.mkdir(config.outputDir, { recursive: true });
    outputDirWritable = true;
  } catch {
    outputDirWritable = false;
  }
  const report = {
    status: py.ok && skills.ok && outputDirWritable ? "healthy" : "degraded",
    node_version: process.version,
    python: py,
    skills_validation: { ok: skills.ok, detail: skills.stdout || skills.stderr },
    output_dir: config.outputDir,
    output_dir_writable: outputDirWritable,
    default_mode: config.defaultMode,
    report_language: config.reportLanguage,
    connectors: describeConnectors(config),
  };
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (report.status !== "healthy") process.exitCode = 1;
}

async function startStdio(): Promise<void> {
  const server = createMzmServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(
    "MZM MCP Server running on stdio (20 tools, 8 resources [5 static + 3 templates], 3 prompts ready).\n"
  );
}

interface SessionEntry {
  transport: StreamableHTTPServerTransport;
  lastSeen: number;
}

const MAX_HTTP_SESSIONS = 100;
const SESSION_TTL_MS = 30 * 60 * 1000;

async function startHttp(port: number, host: string): Promise<void> {
  const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (!isLoopback) {
    process.stderr.write(
      `WARNING: Binding MZM HTTP MCP server to non-loopback host '${host}' without built-in authentication.\n`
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

  const allowedHosts = isLoopback ? ["127.0.0.1", "localhost", `[::1]`, `127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`] : undefined;

  const httpServer = http.createServer(async (req, res) => {
    try {
      const hostHeader = req.headers.host ?? `${host}:${port}`;
      const reqUrl = new URL(req.url ?? "/", `http://${hostHeader}`);

      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Mcp-Session-Id",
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
            version: "1.0.0",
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
      if (!res.headersSent) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: `Request error: ${(err as Error).message}` }));
      } else {
        res.end();
      }
    }
  });

  const shutdown = async () => {
    clearInterval(cleanupTimer);
    for (const entry of sessions.values()) {
      await entry.transport.close().catch(() => undefined);
    }
    sessions.clear();
    httpServer.close(() => process.exit(0));
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());

  await new Promise<void>((resolve) => {
    httpServer.listen(port, host, resolve);
  });
  process.stderr.write(`MZM MCP Server listening at http://${host}:${port}/mcp (health: /health)\n`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }

  const cmd = args[0];
  if (cmd === "install-skills") {
    await runInstallSkills(args.slice(1));
    return;
  }
  if (cmd === "doctor") {
    if (args.length > 1) {
      throw new Error(`Unexpected arguments for doctor: ${args.slice(1).join(" ")}`);
    }
    await runDoctor();
    return;
  }
  if (cmd === undefined || cmd === "serve") {
    const serveArgs = cmd === "serve" ? args.slice(1) : args;
    const isHttp = serveArgs.includes("--http");
    const allowedServeFlags = new Set(["--http", "--port", "--host"]);
    for (let i = 0; i < serveArgs.length; i++) {
      const tok = serveArgs[i];
      if (!allowedServeFlags.has(tok)) {
        throw new Error(`Unknown option for serve: ${tok}. Run 'mzm-mcp --help' for usage.`);
      }
      if (tok === "--port" || tok === "--host") i++;
    }
    if (!isHttp) {
      if (serveArgs.length > 0) {
        throw new Error("Flags --port/--host require --http.");
      }
      await startStdio();
      return;
    }
    const rawPort = getFlagValue(serveArgs, "--port") ?? process.env.MZM_PORT ?? "3141";
    const port = Number(rawPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Invalid port '${rawPort}'. Expected integer between 1 and 65535.`);
    }
    const host = getFlagValue(serveArgs, "--host") ?? process.env.MZM_HOST ?? "127.0.0.1";
    await startHttp(port, host);
    return;
  }

  throw new Error(`Unknown command '${cmd}'. Run 'mzm-mcp --help' for usage.`);
}

main().catch((err) => {
  process.stderr.write(`Fatal error: ${(err as Error).message}\n`);
  process.exit(1);
});
