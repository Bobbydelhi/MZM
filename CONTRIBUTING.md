# Contributing to MZM

## Architecture Map

- `src/` — TypeScript MCP server (20 tools, 8 resources, 3 prompts), CLI (`mzm` / `mzm-mcp`), discovery, auditors (`mzm-02`..`10`), scoring (`mzm-12`), and self-contained HTML tracker (`src/reporting/attack-and-html.ts`).
- `skills/` — 13 Agent Skills (`mzm-orchestrator` + `mzm-01`..`mzm-12`), 36 sub-subagent prompts (`references/subagent-prompts.md`), schemas, evals, and stdlib-only Python 3 utilities (`skills/mzm-orchestrator/scripts/`).
- `.claude-plugin/` & `commands/` — Claude Code plugin/marketplace manifests and 4 slash commands.
- `tests/` — Node integration/security suite (`tests/mcp-server.test.ts`) and Python unit suite (`tests/test_mzm_scripts.py`).

## Non-Negotiable Invariants

1. **English-first repository:** Keep all code, comments, `SKILL.md` files, schemas, docs, and tests in English. Runtime output defaults to English and switches to Spanish only when the user writes in Spanish or passes `--lang es` / `report_language: "es"`.
2. **Honest degradation:** Never fabricate scores. `blocked`, `unavailable`, or `error` records must carry `score: null`. Fewer than 3 usable primary modules must resolve to `priority_tier: "unscorable"` with `opportunity_score: null`.
3. **Anti-`paid_ads` #1 rule:** `paid_ads` must never be recommended as `#1` without both a verified healthy website (`score >= 55`) and verified healthy reputation.
4. **Security guards:** Preserve SSRF validation, `MZM_OUTPUT_DIR` symlink containment, XSS/Mermaid escaping, and CWE-1236 CSV neutralization.
5. **Hierarchy & tool surface:** Maintain 1 master skill + 12 sub-skills + 36 sub-subagents and the 20 MCP tools without breaking existing contracts.

## Local Development & Verification

```bash
npm ci
npm run build
npm run doctor
npm run test:all
python3 skills/mzm-orchestrator/scripts/validate_run.py --run-dir examples/malaga-soho-sample
```

All pull requests must pass `.github/workflows/ci.yml` (`npm run build`, `npm run test:all`, and `validate_run.py`).
