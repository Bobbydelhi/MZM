import fs from "node:fs/promises";
import path from "node:path";
import { auditGbpBatch, auditPaidMediaBatch, auditReputationBatch } from "./auditors/domain-auditors.js";
import { auditWebsitesBatch } from "./auditors/website-auditor.js";
import { describeConnectors, type MzmEnvConfig } from "./config.js";
import { discoverBusinesses, planZoneGrid } from "./discovery.js";
import { contactable, doNotContact } from "./contact-log.js";
import { addFreeApiData } from "./free-apis.js";
import { readJsonIfExists, runPythonScript, writeJson, writeTextAtomic } from "./fs-bridge.js";
import {
  analyzeAutomationBatch,
  analyzeFunnelBatch,
  benchmarkZone,
} from "./intelligence/cross-signal.js";
import {
  generateReports,
  scoreAndPackageOffers,
  type RunModulesBundle,
} from "./intelligence/scoring-and-report.js";
import { classifyNiche, detectReportLanguage } from "./niche.js";
import { categoryNote } from "./reporting/attack-and-html.js";
import { writeGiftPages } from "./reporting/gift-page.js";
import { saveAuditModule, keepPreviousRun } from "./run-store.js";
import {
  MODULE_FILENAMES,
  type BusinessesBaseEnvelope,
  type ReportLanguage,
  type RunManifest,
  type RunMode,
} from "./types.js";
import {
  assertInsideOutputDirReal,
  isoNow,
  resolveSafeRunDir,
  todayDate,
} from "./utils.js";

export async function runDedupeStep(
  runDir: string,
  zoneId: string,
  countryCode: string,
  locale: string,
  runMode: RunMode,
  includeClosed: boolean
) {
  const rawFile = path.join(runDir, "raw_places.jsonl");
  const args = [
    "--input",
    rawFile,
    "--zone-id",
    zoneId,
    "--country-code",
    countryCode,
    "--locale",
    locale,
    "--run-mode",
    runMode,
    "--out-dir",
    runDir,
  ];
  if (includeClosed) args.push("--include-closed");
  const result = await runPythonScript("dedupe_businesses.py", args);
  if (!result.ok) {
    throw new Error(`dedupe_businesses.py failed: ${result.stderr || result.stdout}`);
  }
  const basePath = path.join(runDir, "businesses_base.json");
  const base = await readJsonIfExists<BusinessesBaseEnvelope>(basePath);
  const log = await readJsonIfExists<{
    cells_planned?: number;
    cells_completed?: number;
    coverage_pct?: number;
    empty_categories?: string[];
    failed_categories?: string[];
    fallback_categories?: string[];
  }>(path.join(runDir, "extraction_log.json"));
  if (base && log) {
    base.summary.grid_cells_planned = log.cells_planned;
    base.summary.grid_cells_completed = log.cells_completed;
    base.summary.coverage_pct = log.coverage_pct;
    for (const key of ["empty_categories", "failed_categories", "fallback_categories"] as const) {
      if (Array.isArray(log[key])) base.summary[key] = log[key];
    }
    await writeJson(basePath, base);
  }
  return { result, base };
}

export async function executeMzmPipeline(
  args: {
    zone_query: string;
    niche?: string;
    categories?: string[];
    country_code?: string;
    locale?: string;
    run_mode?: RunMode;
    report_language?: ReportLanguage;
    max_results?: number;
    include_pagespeed?: boolean;
    bounding_box?: { ne: [number, number]; sw: [number, number] };
  },
  config: MzmEnvConfig
) {
  const runMode = args.run_mode ?? config.defaultMode;
  const maxResults = args.max_results ?? (runMode === "quick" ? 25 : 150);
  const date = todayDate();
  const nicheProfile = classifyNiche(args.niche);
  const reportLanguage = detectReportLanguage(
    args.niche,
    args.report_language ?? (config.reportLanguage === "es" ? "es" : undefined)
  );

  const plan = await planZoneGrid(
    {
      zone_query: args.zone_query,
      niche: args.niche,
      categories: args.categories,
      country_code: args.country_code,
      locale: args.locale,
      run_mode: runMode,
      bounding_box: args.bounding_box,
    },
    config
  );
  const lexicalRunDir = resolveSafeRunDir(config.outputDir, plan.zone_id, date);
  const runDir = await assertInsideOutputDirReal(config.outputDir, lexicalRunDir);
  await fs.mkdir(runDir, { recursive: true });
  await writeJson(path.join(runDir, "search_plan.json"), plan);

  const connectors = describeConnectors(config);
  const manifest: RunManifest = {
    zone_id: plan.zone_id,
    zone_query: plan.zone_query,
    country_code: plan.country_code,
    locale: plan.locale,
    run_mode: runMode,
    report_language: reportLanguage,
    niche: nicheProfile.niche,
    niche_type: nicheProfile.niche_type,
    categories: plan.categories,
    date,
    created_at: isoNow(),
    connector_tiers: {
      discovery: connectors.effectiveDiscoveryTier,
      pagespeed: connectors.effectivePagespeedTier,
      ads: connectors.effectiveAdsTier,
    },
  };
  await writeJson(path.join(runDir, "run_manifest.json"), manifest);

  const discovery = await discoverBusinesses(plan, runDir, config, maxResults);
  const runWarnings: string[] = [];
  const previous = await keepPreviousRun(config.outputDir, runDir).catch((err: Error) => {
    runWarnings.push(`The earlier results of today could not be kept: ${(err as NodeJS.ErrnoException).code ?? err.message}.`);
    return null;
  });
  const { base } = await runDedupeStep(
    runDir,
    plan.zone_id,
    plan.country_code,
    plan.locale,
    runMode,
    config.includeClosed
  );
  if (!base) {
    throw new Error("Deduplication did not produce businesses_base.json");
  }

  const [gbpRecs, webRecs, repRecs] = await Promise.all([
    auditGbpBatch(base.businesses, config),
    auditWebsitesBatch(base.businesses, config, args.include_pagespeed ?? true),
    auditReputationBatch(base.businesses, config),
  ]);
  const paidRecs = await auditPaidMediaBatch(base.businesses, webRecs, base.country_code, config);

  await Promise.all([
    saveAuditModule(runDir, "mzm-02-gbp-audit", base.zone_id, runMode, gbpRecs),
    saveAuditModule(runDir, "mzm-03-web-conversion-audit", base.zone_id, runMode, webRecs),
    saveAuditModule(runDir, "mzm-05-reputation-reviews", base.zone_id, runMode, repRecs),
    saveAuditModule(runDir, "mzm-08-paid-media-detection", base.zone_id, runMode, paidRecs),
  ]);

  const funnelRecs = analyzeFunnelBatch(
    base.businesses,
    { gbp: gbpRecs, web: webRecs, reputation: repRecs, paid: paidRecs },
    { niche: nicheProfile.niche }
  );
  const autoRecs = analyzeAutomationBatch(
    base.businesses,
    { gbp: gbpRecs, web: webRecs, reputation: repRecs, funnel: funnelRecs },
    { niche: nicheProfile.niche, reportLanguage }
  );
  const bench = benchmarkZone(
    base.businesses,
    { gbp: gbpRecs, web: webRecs, reputation: repRecs, paid: paidRecs },
    { niche: nicheProfile.niche, reportLanguage }
  );

  await Promise.all([
    saveAuditModule(runDir, "mzm-09-lead-funnel-followup", base.zone_id, runMode, funnelRecs),
    saveAuditModule(runDir, "mzm-10-ai-automation-opportunities", base.zone_id, runMode, autoRecs),
    saveAuditModule(runDir, "mzm-11-zone-competitive-benchmark", base.zone_id, runMode, bench.records),
    writeJson(path.join(runDir, "benchmark_zone_insights.json"), bench.zoneInsights),
  ]);

  const mods: RunModulesBundle = {
    gbp: gbpRecs,
    web: webRecs,
    reputation: repRecs,
    paid: paidRecs,
    funnel: funnelRecs,
    automation: autoRecs,
    benchmark: bench.records,
  };
  const optedOut = await doNotContact(config.outputDir, runDir, base.zone_id, base.businesses, mods.web);
  const opportunities = scoreAndPackageOffers(base.zone_id, runMode, base.businesses, mods, {
    niche: nicheProfile.niche,
    reportLanguage,
    optOuts: optedOut,
  });
  if (previous && previous.businesses > opportunities.records.length) {
    runWarnings.push(
      `This run found ${opportunities.records.length} businesses and an earlier one today found ${previous.businesses}. The earlier results are in ${path.relative(runDir, previous.dir)}.`
    );
  }
  const searchNote = categoryNote(discovery.failed_categories, discovery.fallback_categories, reportLanguage);
  opportunities.summary.warnings.push(...optedOut.warnings, ...runWarnings, ...(searchNote ? [searchNote] : []));
  await addFreeApiData(opportunities, base.businesses, { countryCode: plan.country_code, date: date }, config);
  await writeGiftPages(opportunities, base.businesses, mods, { runDir, date, lang: reportLanguage }, config);
  const oppPath = path.join(runDir, "opportunities.json");
  await writeJson(oppPath, opportunities);

  const rendered = generateReports({
    zoneQuery: plan.zone_query,
    zoneId: plan.zone_id,
    countryCode: plan.country_code,
    locale: plan.locale,
    date,
    runMode,
    reportLanguage,
    niche: nicheProfile.niche,
    rawCount: base.summary.raw_count,
    dedupedCount: base.summary.deduped_count,
    discardedCount: base.summary.discarded_count,
    gridCellsCompleted: base.summary.grid_cells_completed,
    gridCellsPlanned: base.summary.grid_cells_planned,
    coveragePct: base.summary.coverage_pct,
    emptyCategories: discovery.empty_categories,
    failedCategories: discovery.failed_categories,
    fallbackCategories: discovery.fallback_categories,
    sources: Array.from(new Set(base.businesses.flatMap((b) => b.sources ?? []))),
    businesses: base.businesses,
    opportunities,
    modules: mods,
    peerGroups: bench.zoneInsights.peer_groups,
    whitespaceLevers: bench.zoneInsights.whitespace_levers,
    paidSaturationPct: bench.zoneInsights.paid_saturation_pct,
  });

  const reportMdPath = await assertInsideOutputDirReal(config.outputDir, path.join(runDir, "mzm_report.md"));
  const reportHtmlPath = await assertInsideOutputDirReal(config.outputDir, path.join(runDir, "report.html"));
  await writeTextAtomic(reportMdPath, rendered.markdown);
  await writeTextAtomic(reportHtmlPath, rendered.html);

  const csvPath = path.join(runDir, "prospects.csv");
  const csvRes = await runPythonScript("export_csv.py", [
    "--opportunities",
    oppPath,
    "--businesses",
    path.join(runDir, "businesses_base.json"),
    "--web-audit",
    path.join(runDir, MODULE_FILENAMES["mzm-03-web-conversion-audit"]),
    "--output",
    csvPath,
  ]);
  const valRes = await runPythonScript("validate_run.py", ["--run-dir", runDir]);
  const suggested = contactable(opportunities);

  return {
    run_dir: runDir,
    zone_id: plan.zone_id,
    niche: nicheProfile.niche,
    niche_type: nicheProfile.niche_type,
    report_language: reportLanguage,
    run_mode: runMode,
    discovery_tier: discovery.source_tier,
    coverage_pct: discovery.coverage_pct,
    empty_categories: discovery.empty_categories,
    failed_categories: discovery.failed_categories,
    fallback_categories: discovery.fallback_categories,
    counts: {
      raw: base.summary.raw_count,
      deduped: base.summary.deduped_count,
      discarded: base.summary.discarded_count,
    },
    opportunities_summary: opportunities.summary,
    artifacts: {
      businesses_base: path.join(runDir, "businesses_base.json"),
      opportunities_json: oppPath,
      report_md: reportMdPath,
      report_html: reportHtmlPath,
      prospects_csv: csvPath,
      ...(previous ? { previous_run: previous.dir } : {}),
      gift_pages: opportunities.records.flatMap((r) => (r.gift_page ? [path.join(runDir, r.gift_page)] : [])),
    },
    artifact_hint:
      "In Claude (Desktop/Code/Web), emit report.html immediately as an interactive Artifact. In Antigravity/local environments, open report.html from the returned run path. Links to gifts/ work only from the run folder: in an Artifact, offer to open those pages separately.",
    enrichment_hint:
      "For maximum depth, enrich mzm-04 (local SEO/NAP), mzm-06 (social presence), and mzm-07 (visual content) via browser/web inspection and save with mzm_save_module_audit.",
    csv_export: { ok: csvRes.ok, detail: csvRes.stdout || csvRes.stderr },
    validation: { ok: valRes.ok, detail: valRes.stdout || valRes.stderr },
    validation_ok: valRes.ok,
    top_tier_a: suggested.filter((r) => r.priority_tier === "A").slice(0, 5),
    top_prospects: suggested
      .filter((r) => r.priority_tier === (suggested.some((c) => c.priority_tier === "A") ? "A" : "B"))
      .slice(0, 5),
  };
}
