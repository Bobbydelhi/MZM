---
description: Run a fast MZM sampling scan (quick mode, ~25 businesses) on a geographic zone.
argument-hint: <zone_query> [categories...]
---

If `$ARGUMENTS` is empty, ask one concise question in **Spanish** for the target city or neighborhood before executing.

Otherwise, run MZM (Money Zone Maker) in **`quick` mode** (`run_mode: "quick"`, `max_results: 25`) for `$ARGUMENTS`: execute `mzm_run_pipeline` (or follow `skills/mzm-orchestrator/SKILL.md` with `/quick`), confirm validation via `mzm_validate_run` / `validate_run.py --run-dir <run_dir>`, and deliver a concise **Spanish** summary with Tier A (or Tier B if none reached Tier A) prospects, bottleneck services, and paths to `mzm_report_es.md`, `opportunities.json`, and `prospects.csv`.
