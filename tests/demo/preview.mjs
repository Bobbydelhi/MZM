#!/usr/bin/env node
/**
 * Regenerate docs/tracker-preview.png (and docs/tracker-demo.gif when ffmpeg is installed)
 * from examples/fictional-town-sample/report.html. Run tests/demo/generate.mjs first.
 *
 * Playwright is not a dependency of this project. Install it without saving it:
 *
 *   npm install --no-save playwright && npx playwright install chromium
 *   node tests/demo/preview.mjs
 *
 * A global Playwright install works too.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const REPORT = pathToFileURL(path.join(ROOT, "examples/fictional-town-sample/report.html")).href;
const PNG = path.join(ROOT, "docs/tracker-preview.png");
const GIF = path.join(ROOT, "docs/tracker-demo.gif");
const VIEWPORT = { width: 1200, height: 720 };

function loadPlaywright() {
  const globalRoot = execFileSync("npm", ["root", "-g"], { encoding: "utf-8", shell: process.platform === "win32" }).trim();
  for (const from of [import.meta.url, path.join(globalRoot, "noop.js")]) {
    try {
      return createRequire(from)("playwright");
    } catch (err) {
      if (err.code !== "MODULE_NOT_FOUND") throw err;
    }
  }
  console.error("Playwright not found. Run: npm install --no-save playwright && npx playwright install chromium");
  process.exit(1);
}

const { chromium } = loadPlaywright();
const browser = await chromium.launch();

async function openReport(deviceScaleFactor) {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor });
  await page.goto(REPORT);
  return page;
}

const frames = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-preview-"));
try {
  const still = await openReport(2);
  await still.screenshot({ path: PNG });
  console.log("Wrote docs/tracker-preview.png");

  const page = await openReport(1);
  const list = [];
  const frame = async (seconds) => {
    const file = path.join(frames, `${list.length}.png`);
    await page.screenshot({ path: file, caret: "initial" });
    list.push(`file '${file.replaceAll("\\", "/")}'\nduration ${seconds}`);
  };

  // The story: see all leads, keep the best tier, record a call, then look at what needs a check
  await frame(2);
  await page.locator('[data-kpi-tier="B"]').click();
  await frame(1.6);
  const row = page.locator("#tracker tbody tr:visible").nth(1);
  await row.locator('[data-field="status"]').selectOption("Ongoing");
  await frame(1);
  const note = row.locator('[data-field="notes"]');
  for (const part of ["Called", "Called, send", "Called, send quote"]) {
    await note.fill(part);
    await frame(part.endsWith("quote") ? 1.6 : 0.3);
  }
  await page.locator('[data-kpi-tier="verify_first"]').click();
  await page.mouse.move(0, 0);
  await frame(2.8);

  const concat = path.join(frames, "list.txt");
  await fs.writeFile(concat, [...list, list.at(-1).split("\n")[0]].join("\n"));
  const filter = "fps=10,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle";
  const gif = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", concat, "-vf", filter, GIF], { stdio: "inherit" });
  if (gif.error) console.log("ffmpeg not found: docs/tracker-demo.gif was not updated.");
  else if (gif.status !== 0) process.exitCode = 1;
  else console.log("Wrote docs/tracker-demo.gif");
} finally {
  await browser.close();
  await fs.rm(frames, { recursive: true, force: true });
}
