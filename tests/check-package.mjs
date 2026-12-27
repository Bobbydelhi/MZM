#!/usr/bin/env node
/**
 * Fail when `npm pack` would publish something unexpected (run after `npm run build`).
 * Every packed file must be tracked in git or compiled from a file in src/.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const onWindows = process.platform === "win32";
const run = (cmd, args, shell = false) =>
  execFileSync(cmd, args, { encoding: "utf-8", shell, maxBuffer: 32 * 1024 * 1024 });

const packed = JSON.parse(run("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], onWindows));
const files = (Array.isArray(packed) ? packed : Object.values(packed))[0].files.map((f) => f.path);
const tracked = new Set(run("git", ["ls-files", "-z"]).split("\0").filter(Boolean));

const NEVER_PUBLISH =
  /(^|\/)(CLAUDE(\.local)?\.md|\.claude|\.env[^/]*|\.npmrc|\.git|\.github|node_modules|__pycache__)(\/|$)|^(tests|dist\/tests|runs|src)\//i;
const REQUIRED = ["package.json", "README.md", "LICENSE", "dist/src/index.js", "dist/src/server.d.ts", "scripts/start-mcp.mjs", ".mcp.json"];

const isExpected = (file) => {
  const compiled = file.match(/^dist\/(src\/.+?)(\.d\.ts|\.js)$/);
  return compiled ? fs.existsSync(`${compiled[1]}.ts`) : tracked.has(file);
};

const problems = [
  ...files.filter((f) => NEVER_PUBLISH.test(f)).map((f) => `private or development file: ${f}`),
  ...files.filter((f) => !NEVER_PUBLISH.test(f) && !isExpected(f)).map((f) => `not tracked in git: ${f}`),
  ...REQUIRED.filter((f) => !files.includes(f)).map((f) => `missing: ${f}`),
];

if (problems.length > 0) {
  console.error(`npm package check failed:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`OK: npm package contains ${files.length} expected files.`);
