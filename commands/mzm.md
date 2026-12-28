---
description: Run an exhaustive MZM audit (deep mode) for an optional quoted niche and zone. Default output is English; override to Spanish when the user writes in Spanish.
argument-hint: ["<niche>"] <zone_query> [categories...]
---

If `$ARGUMENTS` is empty, ask one concise question (English default; Spanish if user wrote in Spanish) for the target zone and optional `"<niche>"`.

Parse optional leading quoted `"<niche>"` (auto-classified as `tech` vs `non_tech`) and `<zone_query>`:
1. Verify health with `mzm_doctor` (or `node "${CLAUDE_PLUGIN_ROOT}/scripts/start-mcp.mjs" doctor`).
2. Execute `mzm_run_pipeline` with `run_mode: "deep"` and `niche` if provided (default `report_language: "en"`; set `"es"` only when the user wrote in Spanish).
3. If web/browser tools are available, enrich `mzm-04`, `mzm-06`, and `mzm-07` via `mzm_save_module_audit`, then re-run Phase 3 and `mzm_score_and_export`.
4. Emit `report.html` immediately as an interactive **Artifact** in Claude (elsewhere return its saved file path inside `MZM_OUTPUT_DIR`).
5. Summarize Tier A prospects (or Tier B fallback; leave out any with `do_not_contact`), bottlenecks, quick wins, Mermaid contact windows (flagging heuristic windows as unverified), and paths to `mzm_report.md`, `report.html`, `opportunities.json`, and `prospects.csv`.
