#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

// The dependencies crash while loading on an old Node.js, so check before importing them
const [nodeMajor, nodeMinor, nodePatch] = process.versions.node.split(".").map(Number);
if (nodeMajor < 20 || (nodeMajor === 20 && (nodeMinor < 18 || (nodeMinor === 18 && nodePatch < 1)))) {
  process.stderr.write(
    `MZM needs Node.js 20.18.1 or later, and this is ${process.version}.\n` +
      "Next step: install a newer version from https://nodejs.org, then run 'npm install' again.\n"
  );
  process.exit(1);
}

const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
const { StreamableHTTPServerTransport } = await import("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { collectDoctorReport, isOutputDirWritable, loadConfig, PACKAGE_VERSION, SKILLS_ROOT } = await import("./config.js");
const { checkPythonAvailable, runPythonScript } = await import("./fs-bridge.js");
const { parseDirectCliInvocation } = await import("./niche.js");
const { executeMzmPipeline } = await import("./pipeline.js");
const { assertPythonAvailable, createMzmServer } = await import("./server.js");
const { listRuns } = await import("./run-store.js");
const { EXPECTED_SKILLS } = await import("./types.js");

/** What the user types to run this program: from a clone there is no `mzm` command. */
const CLI = /[\\/]index\.js$/.test(process.argv[1] ?? "") && !process.argv[1].includes("node_modules") ? "node dist/src/index.js" : "mzm";
const EXAMPLE = `${CLI} "web development" "Pamplona, Spain" --quick`;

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

From a clone, type 'node dist/src/index.js' instead of 'mzm'. Example:
  ${EXAMPLE}

A run shows a summary in the terminal. When the output is piped or saved to a file, it is JSON.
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
  if (report.status === "healthy") return;
  process.exitCode = 1;
  if (!report.python.ok) {
    process.stderr.write(
      "Python 3 was not found. Next step: install it (https://www.python.org/downloads/) or set MZM_PYTHON to its path.\n"
    );
  } else if (!report.skills_validation.ok) {
    process.stderr.write("The skill files did not pass validation. Next step: see skills_validation above, or install MZM again.\n");
  }
  if (!report.output_dir_writable) process.stderr.write(`${outputDirError(report.output_dir)}\n`);
}

function outputDirError(dir: string): string {
  return (
    `Cannot write to the output folder ${dir}\n` +
    "Next step: set MZM_OUTPUT_DIR to a folder you can write to, or run MZM from another folder."
  );
}

/** Options of a direct run, and whether each one takes a value. */
const RUN_OPTIONS: Record<string, boolean> = {
  "--quick": false,
  "--deep": false,
  "--no-pagespeed": false,
  "--max-results": true,
  "--country": true,
  "--locale": true,
  "--lang": true,
  "--categories": true,
};

/** Accept options before the service, and reject a value option that would swallow the next option. */
function orderRunArgs(args: string[]): string[] {
  const positional: string[] = [];
  const options: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (!tok.startsWith("-")) {
      positional.push(tok);
      continue;
    }
    options.push(tok);
    if (RUN_OPTIONS[tok]) {
      const value = args[++i];
      if (value === undefined || !value.trim() || value.startsWith("-")) {
        throw new Error(`Option ${tok} needs a value after it. Run '${CLI} --help' to see the options.`);
      }
      options.push(value);
    } else if (!(tok.split("=")[0] in RUN_OPTIONS)) {
      throw new Error(`Unknown option '${tok}'. Run '${CLI} --help' to see the options.`);
    }
  }
  if (positional.length < 2) {
    throw new Error(
      `${positional.length === 1 ? `'${positional[0]}' is not a command, and a search also needs a place.` : "Missing service and place."}\n` +
        `To search, give a service and a place, each in quotes: ${EXAMPLE}\n` +
        `Run '${CLI} --help' to see everything.`
    );
  }
  return [...positional, ...options];
}

type RunResult = Awaited<ReturnType<typeof executeMzmPipeline>>;

/** What a person needs after a run: what was found, where to start and which file to open. */
function runSummary(res: RunResult, zone: string, seconds: number): string {
  const s = res.opportunities_summary;
  const scored = s.tier_a + s.tier_b + s.tier_c;
  const lines = [`Done in ${seconds} s. ${s.total_businesses} businesses in ${zone}.`];
  if (s.total_businesses === 0) {
    lines.push("Nothing found. Try a larger place, or choose the types of business with --categories.");
  } else {
    lines.push(
      `  Scored        ${scored} (tier A: ${s.tier_a}, B: ${s.tier_b}, C: ${s.tier_c})`,
      `  No score      ${s.unscorable} (too little public data)`,
      `  Verify first  ${s.verify_first ?? 0} of those (website missing or not working)`
    );
    const best = res.top_prospects[0];
    if (best) lines.push(`  Best lead     ${best.name}: ${best.primary_bottleneck}`);
    else if (s.verify_first) lines.push('No business reached tier A or B. In the report, start with "Verify first".');
  }
  lines.push(...s.warnings.map((w) => `Warning: ${w}`));
  if (!res.csv_export.ok) lines.push(`Warning: prospects.csv was not written. ${res.csv_export.detail}`);
  if (!res.validation_ok) lines.push(`Warning: the saved files did not pass validation. ${res.validation.detail}`);
  lines.push("", "Open the report in your browser:", `  ${pathToFileURL(res.artifacts.report_html).href}`, "All the files:", `  ${res.run_dir}`);
  // Names come from public data: no control characters in the terminal
  return lines.map((l) => l.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ")).join("\n") + "\n";
}

async function startStdio(): Promise<void> {
  const server = createMzmServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(
    `MZM MCP Server v${PACKAGE_VERSION} running on stdio (20 tools, 8 resources [5 static + 3 templates], 3 prompts ready).\n`
  );
  if (process.stdin.isTTY) {
    process.stderr.write(
      `It is waiting for an MCP client. To search from this terminal, press Ctrl+C and run: ${EXAMPLE}\n`
    );
  }
}

interface SessionEntry {
  transport: InstanceType<typeof StreamableHTTPServerTransport>;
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
  if (args.includes("--help") || args.includes("-h") || args[0] === "help") {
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
        throw new Error(`Unknown option for serve: ${tok}. Run '${CLI} --help' for usage.`);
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

  const runArgs = orderRunArgs(args);
  const direct = parseDirectCliInvocation(runArgs);
  if (!direct) throw new Error(`Unknown command '${cmd}'. Run '${CLI} --help' to see everything.`);

  const config = loadConfig();
  await assertPythonAvailable();
  if (!(await isOutputDirWritable(config.outputDir))) throw new Error(outputDirError(config.outputDir));

  const started = Date.now();
  const seconds = () => Math.round((Date.now() - started) / 1000);
  process.stderr.write(
    `Looking for businesses in "${direct.zoneQuery}" to offer "${direct.niche}". This can take a minute or more.\n`
  );
  const progress = setInterval(() => process.stderr.write(`Still working (${seconds()} s)...\n`), 15_000);
  try {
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
    // The JSON is for programs: in a terminal it would bury the path of the report
    if (!process.stdout.isTTY) process.stdout.write(JSON.stringify(res, null, 2) + "\n");
    process.stderr.write(`\n${runSummary(res, direct.zoneQuery, seconds())}`);
    if (!res.validation_ok) process.exitCode = 1;
  } catch (err) {
    const message = (err as Error).message;
    const unquoted = !direct.niche.includes(" ") && direct.zoneQuery.includes(" ") && message.startsWith("No place found");
    throw unquoted
      ? new Error(`${message}\nIf the service has more than one word, put it in quotes: ${EXAMPLE}`)
      : err;
  } finally {
    clearInterval(progress);
  }
}

main().catch((err) => {
  process.stderr.write(`Fatal error: ${(err as Error).message}\n`);
  process.exit(1);
});
