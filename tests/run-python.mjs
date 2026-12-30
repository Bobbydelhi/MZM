#!/usr/bin/env node
/** Run the Python checks with whichever Python 3 this computer has: Windows has no "python3". */
import { spawnSync } from "node:child_process";

const isPython3 = (bin) => /Python 3\./.test(spawnSync(bin, ["--version"], { encoding: "utf-8" }).stdout ?? "");
const python = [process.env.MZM_PYTHON, "python3", "python", "py"].find((bin) => bin && isPython3(bin));
if (!python) {
  console.error("Python 3 was not found. Install it from https://www.python.org/downloads/ or set MZM_PYTHON.");
  process.exit(1);
}
for (const args of [["skills/mzm-orchestrator/scripts/validate_skills.py"], ["-m", "unittest", "discover", "-s", "tests", "-v"]]) {
  const { status } = spawnSync(python, args, { stdio: "inherit" });
  if (status !== 0) process.exit(status ?? 1);
}
