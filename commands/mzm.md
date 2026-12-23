---
description: Run an exhaustive MZM digital-presence audit (deep mode) on any geographic zone and deliver Spanish reports.
argument-hint: <zone_query> [categories...]
---

If `$ARGUMENTS` is empty, ask one concise question in **Spanish** for the target city or neighborhood before executing.

Otherwise, run MZM (Money Zone Maker) in exhaustive **`deep` mode** for `$ARGUMENTS`:

1. Verify runtime health and active connector tiers with `mzm_doctor` (if MCP is connected) or `node "${CLAUDE_PLUGIN_ROOT}/scripts/start-mcp.mjs" doctor` / `npx -y @bobbydelhi/mzm doctor`.
2. Execute `mzm_run_pipeline` with `run_mode: "deep"` (or follow `skills/mzm-orchestrator/SKILL.md` if running without MCP).
3. If browser/web tools are available, enrich `mzm-04-local-seo-audit`, `mzm-06-social-presence`, and `mzm-07-visual-content-audit` via `mzm_save_module_audit`, then re-run `mzm_analyze_funnel_and_automation`, `mzm_benchmark_zone`, and `mzm_score_and_export`.
4. Return a concise executive summary in **Spanish** with Tier A (or Tier B if none reached Tier A) prospects, primary bottlenecks, quick wins, limitations/fallbacks, and paths to `mzm_report_es.md`, `opportunities.json`, and `prospects.csv`.
