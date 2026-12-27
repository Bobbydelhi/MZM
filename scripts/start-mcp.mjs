#!/usr/bin/env node
/**
 * Zero-dependency MCP bootstrap launcher for Claude Code plugin installs.
 *
 * When MZM is installed directly from GitHub via the plugin marketplace,
 * dist/ and node_modules/ are gitignored. This launcher verifies both exist,
 * installs/builds them if needed (routing ALL logs strictly to stderr so stdout
 * remains pure JSON-RPC stdio), and then starts dist/src/index.js.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pluginRoot = path.resolve(__dirname, "..");
const entryPoint = path.join(pluginRoot, "dist", "src", "index.js");

/** Resolve like Node does, so dependencies hoisted by an npm install are found too. */
function hasDependencies() {
  try {
    createRequire(entryPoint).resolve("@modelcontextprotocol/sdk/server/stdio.js");
    return true;
  } catch {
    return false;
  }
}

function ensureBuilt() {
  if (fs.existsSync(entryPoint) && hasDependencies()) {
    return;
  }
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const useShell = process.platform === "win32";
  process.stderr.write("[mzm-plugin] First-time setup: installing dependencies and building MCP server...\n");
  // `npm ci` leaves package-lock.json untouched, so later git updates of the checkout stay clean.
  // Scripts are skipped because `prepare` would run the same build a second time.
  const installCmd = fs.existsSync(path.join(pluginRoot, "package-lock.json")) ? "ci" : "install";
  const install = spawnSync(npmCmd, [installCmd, "--include=dev", "--ignore-scripts", "--no-audit", "--no-fund"], {
    cwd: pluginRoot,
    shell: useShell,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV: "development" },
  });
  if (install.stdout?.length) process.stderr.write(install.stdout);
  if (install.stderr?.length) process.stderr.write(install.stderr);
  if (install.error) process.stderr.write(`[mzm-plugin] ${install.error.message}\n`);
  if (install.status !== 0) {
    process.stderr.write(
      `[mzm-plugin] Error: npm ${installCmd} failed. Run 'npm install && npm run build' in ${pluginRoot}, then restart.\n`
    );
    process.exit(1);
  }
  const build = spawnSync(npmCmd, ["run", "build"], {
    cwd: pluginRoot,
    shell: useShell,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (build.stdout?.length) process.stderr.write(build.stdout);
  if (build.stderr?.length) process.stderr.write(build.stderr);
  if (build.error) process.stderr.write(`[mzm-plugin] ${build.error.message}\n`);
  if (build.status !== 0 || !fs.existsSync(entryPoint)) {
    process.stderr.write(
      "[mzm-plugin] Error: build failed. Run 'npm run build' inside the plugin directory.\n"
    );
    process.exit(1);
  }
  process.stderr.write("[mzm-plugin] Build complete. Starting MZM MCP server.\n");
}

ensureBuilt();

const child = spawn(process.execPath, [entryPoint, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env,
});
child.on("error", (err) => {
  process.stderr.write(`[mzm-plugin] Failed to start MCP server: ${err.message}\n`);
  process.exit(1);
});
const forward = (sig) => {
  if (!child.killed) child.kill(sig);
};
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, forward);
}
child.on("exit", (code, signal) => {
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.removeListener(sig, forward);
  }
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
