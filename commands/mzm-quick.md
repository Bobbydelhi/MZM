---
description: Run a fast MZM sampling scan (quick mode, ~25 businesses) for an optional quoted niche and zone. Default output is English; override to Spanish when the user writes in Spanish.
argument-hint: ["<niche>"] <zone_query> [categories...]
---

If `$ARGUMENTS` is empty, ask one concise question for the target zone and optional `"<niche>"`.

Run `mzm_run_pipeline` with `run_mode: "quick"`, `max_results: 25`, optional `niche` (`tech` vs `non_tech`), and `report_language: "es"` only if the user explicitly wrote in Spanish (default `"en"`). Emit `report.html` immediately as an interactive **Artifact** in Claude (or return its file path elsewhere). Summarize Tier A (or Tier B fallback; leave out any with `do_not_contact`), offer fit, unverified contact-window caveats, and paths to `mzm_report.md`, `report.html`, `opportunities.json`, and `prospects.csv`.
