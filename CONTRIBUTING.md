# Contributing to MZM

## Architecture Map

- `src/` — TypeScript MCP server (20 tools, 8 resources, 3 prompts), CLI (`mzm` / `mzm-mcp`), discovery, auditors (`mzm-02`..`10`), scoring (`mzm-12`), and self-contained HTML tracker (`src/reporting/attack-and-html.ts`).
- `skills/` — 13 Agent Skills (`mzm-orchestrator` + `mzm-01`..`mzm-12`), 36 sub-subagent prompts (`references/subagent-prompts.md`), schemas, evals, and stdlib-only Python 3 utilities (`skills/mzm-orchestrator/scripts/`).
- `.claude-plugin/` & `commands/` — Claude Code plugin/marketplace manifests and 5 slash commands.
- `tests/` — Node suites (`*.test.ts`), Python unit suites (`test_*.py`), the npm package check (`check-package.mjs`), and the sample generator (`demo/`).
- `examples/fictional-town-sample/` — generated sample run. Do not edit it by hand.

## Non-Negotiable Invariants

1. **English-first repository:** Keep all code, comments, `SKILL.md` files, schemas, docs, and tests in English. Runtime output defaults to English and switches to Spanish only when the user writes in Spanish or passes `--lang es` / `report_language: "es"`.
2. **Honest degradation:** Never fabricate scores. `blocked`, `unavailable`, or `error` records must carry `score: null`. Fewer than 3 usable primary modules must resolve to `priority_tier: "unscorable"` with `opportunity_score: null`.
3. **Anti-`paid_ads` #1 rule:** `paid_ads` must never be recommended as `#1` without both a verified healthy website (`score >= 55`) and verified healthy reputation.
4. **Security guards:** Preserve SSRF validation, `MZM_OUTPUT_DIR` symlink containment, XSS/Mermaid escaping, and CWE-1236 CSV neutralization.
5. **Hierarchy & tool surface:** Maintain 1 master skill + 12 sub-skills + 36 sub-subagents and the 20 MCP tools without breaking existing contracts.

## Local Development & Verification

You need Node.js 20.18.1 or later and Python 3.10 or later.

```bash
npm ci
npm run test:all
npm run build
npm run doctor
python3 skills/mzm-orchestrator/scripts/validate_run.py --run-dir examples/fictional-town-sample
```

Run `npm run build` after the tests, not at the same time: it deletes `dist/`, where the compiled tests live.

All pull requests must pass `.github/workflows/ci.yml`: the Node and Python suites on Linux, macOS and Windows, `tests/check-package.mjs`, and `validate_run.py` on the sample. Tests must not use the network or API keys.

## Working on the Repository in Claude Code

Open the repository root, not a subfolder, and approve the `mzm` MCP server when asked. The first start installs dependencies and builds, so it can take a minute; if the server times out, run `npm install` and reconnect from `/mcp`. Restart the server after a rebuild. This gives you the MCP tools only. To try the slash commands and skills as well, start Claude Code with `claude --plugin-dir ./MZM` from the parent folder.

## Sample Run & Screenshots

The sample is the output of the real pipeline over an invented town, without network access. Regenerate it when a change affects scores, reports or exports, and review the diff:

```bash
node tests/demo/generate.mjs
```

To refresh the images in `docs/`, run this next. Playwright is not a project dependency, and the GIF also needs `ffmpeg` on your `PATH`:

```bash
npm install --no-save playwright && npx playwright install chromium
node tests/demo/preview.mjs
```

To add a case, edit `tests/demo/fictional-town.mjs` and follow the rules at the top of that file. Never put real businesses, people, phone numbers or emails in examples, tests or issues.
