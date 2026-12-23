import fs from "node:fs/promises";
import path from "node:path";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { auditGbpBatch, auditPaidMediaBatch, auditReputationBatch } from "./auditors/domain-auditors.js";
import { auditSingleWebsite, auditWebsitesBatch } from "./auditors/website-auditor.js";
import {
  collectDoctorReport,
  describeConnectors,
  loadConfig,
  PACKAGE_VERSION,
  SKILLS_ROOT,
  type MzmEnvConfig,
} from "./config.js";
import { discoverBusinesses, planZoneGrid } from "./discovery.js";
import {
  appendJsonl,
  checkPythonAvailable,
  fileExists,
  readJsonIfExists,
  runPythonScript,
  writeJson,
} from "./fs-bridge.js";
import {
  analyzeAutomationBatch,
  analyzeFunnelBatch,
  benchmarkZone,
} from "./intelligence/cross-signal.js";
import {
  generateSpanishReport,
  scoreAndPackageOffers,
  type RunModulesBundle,
} from "./intelligence/scoring-and-report.js";
import { listRuns, resolveRunDirArg, saveAuditModule } from "./run-store.js";
import {
  EXPECTED_SKILLS,
  MODULE_FILENAMES,
  type AuditEnvelope,
  type AuditModuleId,
  type AuditRecord,
  type BusinessesBaseEnvelope,
  type OpportunitiesEnvelope,
  type RunManifest,
  type SearchPlan,
} from "./types.js";
import {
  assertInsideOutputDirReal,
  isoNow,
  resolveSafeRunDir,
  slugifyZoneId,
  todayDate,
} from "./utils.js";

function jsonContent(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function errorContent(message: string) {
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: message }, null, 2),
      },
    ],
  };
}

async function loadModulesBundle(runDir: string): Promise<RunModulesBundle> {
  const load = async (file: string): Promise<AuditRecord[] | undefined> => {
    const env = await readJsonIfExists<AuditEnvelope>(path.join(runDir, file));
    return env?.records;
  };
  return {
    gbp: await load(MODULE_FILENAMES["mzm-02-gbp-audit"]),
    web: await load(MODULE_FILENAMES["mzm-03-web-conversion-audit"]),
    seo: await load(MODULE_FILENAMES["mzm-04-local-seo-audit"]),
    reputation: await load(MODULE_FILENAMES["mzm-05-reputation-reviews"]),
    social: await load(MODULE_FILENAMES["mzm-06-social-presence"]),
    visual: await load(MODULE_FILENAMES["mzm-07-visual-content-audit"]),
    paid: await load(MODULE_FILENAMES["mzm-08-paid-media-detection"]),
    funnel: await load(MODULE_FILENAMES["mzm-09-lead-funnel-followup"]),
    automation: await load(MODULE_FILENAMES["mzm-10-ai-automation-opportunities"]),
    benchmark: await load(MODULE_FILENAMES["mzm-11-zone-competitive-benchmark"]),
  };
}

async function detectStalePhase3Warnings(runDir: string): Promise<string[]> {
  const phase2Files = [
    MODULE_FILENAMES["mzm-02-gbp-audit"],
    MODULE_FILENAMES["mzm-03-web-conversion-audit"],
    MODULE_FILENAMES["mzm-04-local-seo-audit"],
    MODULE_FILENAMES["mzm-05-reputation-reviews"],
    MODULE_FILENAMES["mzm-06-social-presence"],
    MODULE_FILENAMES["mzm-07-visual-content-audit"],
    MODULE_FILENAMES["mzm-08-paid-media-detection"],
  ];
  const phase3Files = [
    MODULE_FILENAMES["mzm-09-lead-funnel-followup"],
    MODULE_FILENAMES["mzm-10-ai-automation-opportunities"],
    MODULE_FILENAMES["mzm-11-zone-competitive-benchmark"],
  ];
  const getTime = async (f: string): Promise<number | null> => {
    const env = await readJsonIfExists<{ captured_at?: string }>(path.join(runDir, f));
    if (!env?.captured_at) return null;
    const ms = Date.parse(env.captured_at);
    return Number.isFinite(ms) ? ms : null;
  };
  const p2Times = (await Promise.all(phase2Files.map(getTime))).filter((t): t is number => t !== null);
  const p3Times = (await Promise.all(phase3Files.map(getTime))).filter((t): t is number => t !== null);
  if (p2Times.length === 0 || p3Times.length === 0) return [];
  const newestP2 = Math.max(...p2Times);
  const oldestP3 = Math.min(...p3Times);
  if (newestP2 > oldestP3) {
    return [
      "Phase 3 artifacts (mzm-09/10/11) are older than enriched Phase 2 audits (mzm-04/06/07). Re-run mzm_analyze_funnel_and_automation and mzm_benchmark_zone before final scoring.",
    ];
  }
  return [];
}

async function runDedupeHelper(
  runDir: string,
  zoneId: string,
  countryCode: string,
  locale: string,
  runMode: "deep" | "quick",
  includeClosed: boolean
) {
  const rawFile = path.join(runDir, "raw_places.jsonl");
  if (!(await fileExists(rawFile))) {
    throw new Error(`Missing raw_places.jsonl in ${runDir}. Run mzm_discover_businesses or mzm_ingest_raw_places first.`);
  }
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
  }>(path.join(runDir, "extraction_log.json"));
  if (base && log) {
    base.summary.grid_cells_planned = log.cells_planned;
    base.summary.grid_cells_completed = log.cells_completed;
    base.summary.coverage_pct = log.coverage_pct;
    if (Array.isArray(log.empty_categories)) {
      base.summary.empty_categories = log.empty_categories;
    }
    await writeJson(basePath, base);
  }
  return { result, base };
}

export function createMzmServer(overrideConfig?: MzmEnvConfig): McpServer {
  const config = overrideConfig ?? loadConfig();
  const server = new McpServer(
    {
      name: "mzm-mcp",
      version: PACKAGE_VERSION,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {},
      },
    }
  );

  // =========================================================================
  // 1. MCP RESOURCES (knowledge, schemas, templates, and all 13 skills)
  // =========================================================================
  const staticResources: Array<{ name: string; uri: string; relPath: string; desc: string }> = [
    {
      name: "mzm-architecture",
      uri: "mzm://architecture",
      relPath: "mzm-orchestrator/references/architecture.md",
      desc: "MZM 4-phase architecture, boundary rules, deep vs /quick mode, and connector fallback matrix.",
    },
    {
      name: "mzm-data-contracts",
      uri: "mzm://data-contracts",
      relPath: "mzm-orchestrator/references/data-contracts.md",
      desc: "Shared JSON schemas and status rules across all 12 MZM modules.",
    },
    {
      name: "mzm-service-catalog",
      uri: "mzm://service-catalog",
      relPath: "mzm-orchestrator/references/service-catalog.md",
      desc: "Practical local-business digital service catalog and bottleneck selection hierarchy.",
    },
    {
      name: "mzm-subagents-index",
      uri: "mzm://subagents-index",
      relPath: "mzm-orchestrator/references/subagents-index.md",
      desc: "Master index of all 12 coordinators and 36 sub-subagents.",
    },
    {
      name: "mzm-report-template",
      uri: "mzm://report-template",
      relPath: "mzm-orchestrator/assets/report-template.md",
      desc: "Spanish executive report Markdown template.",
    },
  ];

  for (const resDef of staticResources) {
    server.registerResource(
      resDef.name,
      resDef.uri,
      { description: resDef.desc, mimeType: "text/markdown" },
      async (uri) => {
        const text = await fs.readFile(path.join(SKILLS_ROOT, resDef.relPath), "utf-8");
        return { contents: [{ uri: uri.href, mimeType: "text/markdown", text }] };
      }
    );
  }

  server.registerResource(
    "mzm-skill-doc",
    new ResourceTemplate("mzm://skills/{skillId}", {
      list: async () => ({
        resources: EXPECTED_SKILLS.map((id) => ({
          uri: `mzm://skills/${id}`,
          name: id,
          description: `SKILL.md for ${id}`,
          mimeType: "text/markdown",
        })),
      }),
    }),
    { description: "Read any MZM SKILL.md (orchestrator or mzm-01 through mzm-12).", mimeType: "text/markdown" },
    async (uri, { skillId }) => {
      const id = String(skillId);
      if (!(EXPECTED_SKILLS as readonly string[]).includes(id)) {
        throw new Error(`Unknown MZM skill: ${id}`);
      }
      const text = await fs.readFile(path.join(SKILLS_ROOT, id, "SKILL.md"), "utf-8");
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text }] };
    }
  );

  server.registerResource(
    "mzm-skill-prompts",
    new ResourceTemplate("mzm://skills/{skillId}/prompts", { list: undefined }),
    { description: "Read coordinator + 3 sub-subagent prompts for any MZM sub-skill.", mimeType: "text/markdown" },
    async (uri, { skillId }) => {
      const id = String(skillId);
      if (!(EXPECTED_SKILLS as readonly string[]).includes(id) || id === "mzm-orchestrator") {
        throw new Error(`No subagent-prompts.md for skill: ${id}`);
      }
      const text = await fs.readFile(
        path.join(SKILLS_ROOT, id, "references", "subagent-prompts.md"),
        "utf-8"
      );
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text }] };
    }
  );

  server.registerResource(
    "mzm-skill-schema",
    new ResourceTemplate("mzm://skills/{skillId}/schema", { list: undefined }),
    { description: "Read output JSON Schema for any MZM sub-skill.", mimeType: "application/json" },
    async (uri, { skillId }) => {
      const id = String(skillId);
      if (!(EXPECTED_SKILLS as readonly string[]).includes(id) || id === "mzm-orchestrator") {
        throw new Error(`No output-schema.json for skill: ${id}`);
      }
      const text = await fs.readFile(
        path.join(SKILLS_ROOT, id, "references", "output-schema.json"),
        "utf-8"
      );
      return { contents: [{ uri: uri.href, mimeType: "application/json", text }] };
    }
  );

  // =========================================================================
  // 2. MCP PROMPTS (ready-to-use workflows)
  // =========================================================================
  server.registerPrompt(
    "mzm_full_audit",
    {
      description: "Run an exhaustive MZM audit (deep mode) on any geographic zone and deliver Spanish findings.",
      argsSchema: {
        zone_query: z.string().describe("City, neighborhood, region, or country to analyze"),
        categories: z.string().optional().describe("Comma-separated business categories (optional)"),
      },
    },
    ({ zone_query, categories }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Run MZM (Money Zone Maker) in exhaustive DEEP mode for "${zone_query}"${categories ? ` focusing on: ${categories}` : ""}.
1. Call mzm_doctor to verify connector tiers.
2. Call mzm_run_pipeline (run_mode="deep") to execute discovery, dedupe, GBP, website HTML/PageSpeed, reputation, paid tags, funnel, AI automation, zone benchmark, scoring, Spanish report, and CSV export.
3. Enrich modules mzm-04 (local SEO/NAP), mzm-06 (social presence), and mzm-07 (visual content) using web/browser inspection if available, saving verified records via mzm_save_module_audit and re-running mzm_score_and_export.
4. Present the final summary in Spanish highlighting Tier A prospects, top bottlenecks, quick wins, and file paths.`,
          },
        },
      ],
    })
  );

  server.registerPrompt(
    "mzm_quick_scan",
    {
      description: "Run a fast /quick MZM sampling scan on a geographic zone.",
      argsSchema: {
        zone_query: z.string().describe("City, neighborhood, region, or country"),
        categories: z.string().optional().describe("Comma-separated categories"),
      },
    },
    ({ zone_query, categories }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Execute mzm_run_pipeline in QUICK mode (run_mode="quick", max_results=25) for "${zone_query}"${categories ? ` categories: ${categories}` : ""}. Return a concise Spanish executive summary with Tier A prospects and paths to mzm_report_es.md and prospects.csv.`,
          },
        },
      ],
    })
  );

  server.registerPrompt(
    "mzm_outreach_batch",
    {
      description: "Generate personalized Spanish cold-outreach messages for top prospects of an existing MZM run.",
      argsSchema: {
        zone_id: z.string(),
        date: z.string().describe("YYYY-MM-DD"),
        tier: z.enum(["A", "B", "C"]).optional(),
      },
    },
    ({ zone_id, date, tier }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Call mzm_query_prospects for zone_id="${zone_id}", date="${date}", tier="${tier ?? "A"}", limit=10. For each prospect, write a respectful, non-spammy Spanish outreach message (WhatsApp + short email subject/body) grounded strictly in its verified strength, primary_bottleneck, evidence_gaps_summary, and quick_win. Never invent facts not present in the tool output.`,
          },
        },
      ],
    })
  );

  // =========================================================================
  // 3. MCP TOOLS (20 full-featured tools covering the entire 12×3 pipeline)
  // =========================================================================

  // Tool 1: mzm_doctor
  server.registerTool(
    "mzm_doctor",
    {
      description: "Inspect runtime health, Node/Python 3 versions, all 13 MZM Agent Skills, plugin manifests, output directory, and active Tier 1/2/3 connector capabilities (never exposes secrets).",
      inputSchema: {},
    },
    async () => {
      const report = await collectDoctorReport(config, {
        checkPython: checkPythonAvailable,
        validateSkills: () => runPythonScript("validate_skills.py", []),
      });
      return jsonContent(report);
    }
  );

  // Tool 2: mzm_init_run
  server.registerTool(
    "mzm_init_run",
    {
      description: "Initialize a persistent MZM run folder (runs/<zone_id>/<YYYY-MM-DD>/) with run_manifest.json. Defaults to exhaustive 'deep' mode unless run_mode='quick'.",
      inputSchema: {
        zone_query: z.string().min(2).describe("Neighborhood, city, region, or country"),
        country_code: z.string().length(2).optional().describe("ISO 2-letter country code"),
        locale: z.string().optional().describe("Search locale (e.g. es-ES, en-US)"),
        categories: z.array(z.string()).optional().describe("Target business categories"),
        run_mode: z.enum(["deep", "quick"]).optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      },
    },
    async (args) => {
      try {
        const zoneId = slugifyZoneId(args.zone_query, args.country_code ?? "");
        const date = args.date ?? todayDate();
        const lexicalRunDir = resolveSafeRunDir(config.outputDir, zoneId, date);
        const runDir = await assertInsideOutputDirReal(config.outputDir, lexicalRunDir);
        await fs.mkdir(runDir, { recursive: true });
        const connectors = describeConnectors(config);
        const manifest: RunManifest = {
          zone_id: zoneId,
          zone_query: args.zone_query,
          country_code: (args.country_code ?? "XX").toUpperCase(),
          locale: args.locale ?? "en-US",
          run_mode: args.run_mode ?? config.defaultMode,
          report_language: "es",
          categories: args.categories ?? [],
          date,
          created_at: isoNow(),
          connector_tiers: {
            discovery: connectors.effectiveDiscoveryTier,
            pagespeed: connectors.effectivePagespeedTier,
            ads: connectors.effectiveAdsTier,
          },
        };
        await writeJson(path.join(runDir, "run_manifest.json"), manifest);
        return jsonContent({ run_dir: runDir, manifest });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 3: mzm_list_runs
  server.registerTool(
    "mzm_list_runs",
    {
      description: "List existing MZM runs in MZM_OUTPUT_DIR with completed modules, business counts, Tier A totals, and export status.",
      inputSchema: {},
    },
    async () => {
      const runs = await listRuns(config.outputDir);
      return jsonContent({ output_dir: config.outputDir, count: runs.length, runs });
    }
  );

  // Tool 4: mzm_plan_zone_grid (Sub-subagent 1.1)
  server.registerTool(
    "mzm_plan_zone_grid",
    {
      description: "MZM-01 (unit 1.1): Geocode any geographic zone (Google Geocoding or OSM Nominatim fallback), expand category synonyms, and generate overlapping grid search cells in search_plan.json.",
      inputSchema: {
        zone_query: z.string().min(2),
        categories: z.array(z.string()).optional(),
        country_code: z.string().length(2).optional(),
        locale: z.string().optional(),
        run_mode: z.enum(["deep", "quick"]).optional(),
        granularity: z.enum(["neighborhood", "city", "region", "country"]).optional(),
        bounding_box: z
          .object({
            ne: z.tuple([z.number(), z.number()]),
            sw: z.tuple([z.number(), z.number()]),
          })
          .optional(),
        run_dir: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const saveDir = args.run_dir
          ? await resolveRunDirArg(config.outputDir, { run_dir: args.run_dir })
          : undefined;
        const plan = await planZoneGrid(
          {
            ...args,
            save_to_run_dir: saveDir,
          },
          config
        );
        return jsonContent(plan);
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 5: mzm_discover_businesses (Sub-subagent 1.2)
  server.registerTool(
    "mzm_discover_businesses",
    {
      description: "MZM-01 (unit 1.2): Execute search_plan.json across Tier 1 (Google Places API) -> Tier 2 (SerpAPI) -> Tier 3 (OpenStreetMap multi-mirror Overpass + Nominatim bounded POI fallback) and write raw_places.jsonl.",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
        max_results: z.number().int().min(1).max(500).optional(),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const plan = await readJsonIfExists<SearchPlan>(path.join(runDir, "search_plan.json"));
        if (!plan) return errorContent(`Missing search_plan.json in ${runDir}. Call mzm_plan_zone_grid first.`);
        const res = await discoverBusinesses(plan, runDir, config, args.max_results ?? 150);
        return jsonContent({ run_dir: runDir, ...res });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 6: mzm_ingest_raw_places
  server.registerTool(
    "mzm_ingest_raw_places",
    {
      description: "Append externally discovered raw business records (e.g., from browser scraping, Google Maps MCP, or Apify) into raw_places.jsonl before running mzm_dedupe_businesses.",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
        records: z.array(z.record(z.unknown())).min(1),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const rawFile = path.join(runDir, "raw_places.jsonl");
        await appendJsonl(rawFile, args.records);
        return jsonContent({ run_dir: runDir, raw_file: rawFile, appended: args.records.length });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 7: mzm_dedupe_businesses (Sub-subagent 1.3)
  server.registerTool(
    "mzm_dedupe_businesses",
    {
      description: "MZM-01 (unit 1.3): Run deterministic Python deduplication and normalization over raw_places.jsonl to emit businesses_base.json (stable bzm_XXXX IDs) and discarded.json.",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
        country_code: z.string().length(2).optional(),
        locale: z.string().optional(),
        run_mode: z.enum(["deep", "quick"]).optional(),
        include_closed: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const manifest = await readJsonIfExists<RunManifest>(path.join(runDir, "run_manifest.json"));
        const plan = await readJsonIfExists<SearchPlan>(path.join(runDir, "search_plan.json"));
        const zoneId = args.zone_id ?? plan?.zone_id ?? manifest?.zone_id ?? path.basename(path.dirname(runDir));
        const countryCode = (args.country_code ?? plan?.country_code ?? manifest?.country_code ?? "XX").toUpperCase();
        const locale = args.locale ?? plan?.locale ?? manifest?.locale ?? "en-US";
        if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(zoneId)) {
          return errorContent(`Invalid zone_id '${zoneId}'.`);
        }
        if (!/^[A-Z]{2}$/.test(countryCode)) {
          return errorContent(`Invalid country_code '${countryCode}'.`);
        }
        if (!/^[a-zA-Z]{2}(-[a-zA-Z0-9]{2,8})?$/.test(locale)) {
          return errorContent(`Invalid locale '${locale}'.`);
        }
        const runMode = args.run_mode ?? plan?.run_mode ?? manifest?.run_mode ?? config.defaultMode;
        const { result, base } = await runDedupeHelper(
          runDir,
          zoneId,
          countryCode,
          locale,
          runMode,
          args.include_closed ?? config.includeClosed
        );
        return jsonContent({
          run_dir: runDir,
          message: result.stdout,
          summary: base?.summary,
          output_file: path.join(runDir, "businesses_base.json"),
        });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 8: mzm_audit_website (MZM-03 real crawler + PageSpeed)
  server.registerTool(
    "mzm_audit_website",
    {
      description: "MZM-03: Real SSRF-safe HTTP/HTML website conversion auditor (+ optional Google PageSpeed Insights API). Inspects SSL, mobile viewport, CMS, title/H1, LocalBusiness schema, WhatsApp, forms, booking/CRM tools, social links, public email, and ad pixels. Saves web_audit.json or audits a single ad-hoc URL.",
      inputSchema: {
        url: z.string().optional().describe("Audit one ad-hoc URL without needing a run directory"),
        business_name: z.string().optional(),
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
        include_pagespeed: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        if (args.url && !args.run_dir && !args.zone_id) {
          const rec = await auditSingleWebsite(
            {
              business_id: "bzm_adhoc",
              name: args.business_name ?? "Ad-hoc target",
              primary_category: "general",
              website_url: args.url,
              business_status: "OPERATIONAL",
              sources: ["adhoc"],
              data_confidence: 1,
            },
            config,
            args.include_pagespeed ?? true
          );
          return jsonContent(rec);
        }
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const base = await readJsonIfExists<BusinessesBaseEnvelope>(
          path.join(runDir, "businesses_base.json")
        );
        if (!base) return errorContent(`Missing businesses_base.json in ${runDir}.`);
        const records = await auditWebsitesBatch(
          base.businesses,
          config,
          args.include_pagespeed ?? true
        );
        const saved = await saveAuditModule(
          runDir,
          "mzm-03-web-conversion-audit",
          base.zone_id,
          base.run_mode,
          records
        );
        return jsonContent({ output_file: saved.path, summary: saved.envelope.summary });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 9: mzm_audit_gbp (MZM-02)
  server.registerTool(
    "mzm_audit_gbp",
    {
      description: "MZM-02: Audit Google Business Profile completeness via Google Places Details API (Tier 1) or honest baseline partial evaluation. Saves gbp_audit.json.",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const base = await readJsonIfExists<BusinessesBaseEnvelope>(
          path.join(runDir, "businesses_base.json")
        );
        if (!base) return errorContent(`Missing businesses_base.json in ${runDir}.`);
        const records = await auditGbpBatch(base.businesses, config);
        const saved = await saveAuditModule(
          runDir,
          "mzm-02-gbp-audit",
          base.zone_id,
          base.run_mode,
          records
        );
        return jsonContent({ output_file: saved.path, summary: saved.envelope.summary });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 10: mzm_audit_reputation (MZM-05)
  server.registerTool(
    "mzm_audit_reputation",
    {
      description: "MZM-05: Audit Google ratings, review volume, recency, and operational complaint themes via Google Places API (Tier 1) or baseline metrics. Saves reputation_audit.json.",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const base = await readJsonIfExists<BusinessesBaseEnvelope>(
          path.join(runDir, "businesses_base.json")
        );
        if (!base) return errorContent(`Missing businesses_base.json in ${runDir}.`);
        const records = await auditReputationBatch(base.businesses, config);
        const saved = await saveAuditModule(
          runDir,
          "mzm-05-reputation-reviews",
          base.zone_id,
          base.run_mode,
          records
        );
        return jsonContent({ output_file: saved.path, summary: saved.envelope.summary });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 11: mzm_audit_paid_signals (MZM-08)
  server.registerTool(
    "mzm_audit_paid_signals",
    {
      description: "MZM-08: Detect ad pixels/tags from web_audit.json plus Meta Ad Library API (Tier 1) and SerpAPI Ads (Tier 2) when keys exist. Saves paid_media_audit.json.",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const base = await readJsonIfExists<BusinessesBaseEnvelope>(
          path.join(runDir, "businesses_base.json")
        );
        if (!base) return errorContent(`Missing businesses_base.json in ${runDir}.`);
        const webEnv = await readJsonIfExists<AuditEnvelope>(
          path.join(runDir, MODULE_FILENAMES["mzm-03-web-conversion-audit"])
        );
        const records = await auditPaidMediaBatch(
          base.businesses,
          webEnv?.records ?? [],
          base.country_code,
          config
        );
        const saved = await saveAuditModule(
          runDir,
          "mzm-08-paid-media-detection",
          base.zone_id,
          base.run_mode,
          records
        );
        return jsonContent({ output_file: saved.path, summary: saved.envelope.summary });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 12: mzm_save_module_audit (persistence gate for agent-executed modules 02–11)
  const moduleEnum = z.enum([
    "mzm-02-gbp-audit",
    "mzm-03-web-conversion-audit",
    "mzm-04-local-seo-audit",
    "mzm-05-reputation-reviews",
    "mzm-06-social-presence",
    "mzm-07-visual-content-audit",
    "mzm-08-paid-media-detection",
    "mzm-09-lead-funnel-followup",
    "mzm-10-ai-automation-opportunities",
    "mzm-11-zone-competitive-benchmark",
  ]);
  server.registerTool(
    "mzm_save_module_audit",
    {
      description: "Save or merge schema-validated audit records produced by subagents/browser for any module mzm-02 through mzm-11 (e.g., mzm-04 SEO/NAP, mzm-06 social, mzm-07 visual). Enforces score=null for blocked/unavailable/error and recomputes summary counts.",
      inputSchema: {
        module_id: moduleEnum,
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
        merge: z.boolean().optional().describe("Merge by business_id with existing records instead of replacing"),
        records: z.array(
          z.object({
            business_id: z.string(),
            status: z.enum(["ok", "partial", "not_found", "blocked", "unavailable", "error"]),
            score: z.number().min(0).max(100).nullable(),
            confidence: z.number().min(0).max(1),
            signals: z.record(z.unknown()),
            gaps: z.array(
              z.object({
                gap_id: z.string(),
                severity: z.enum(["critical", "high", "medium", "low"]),
                summary: z.string(),
                evidence_ref: z.string().optional(),
              })
            ),
            evidence: z.array(
              z.object({
                evidence_id: z.string(),
                source: z.string(),
                url: z.string().optional(),
                observed_at: z.string(),
                note: z.string().optional(),
              })
            ),
            notes: z.string().optional(),
          })
        ),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const base = await readJsonIfExists<BusinessesBaseEnvelope>(
          path.join(runDir, "businesses_base.json")
        );
        if (!base) return errorContent(`Missing businesses_base.json in ${runDir}.`);
        const saved = await saveAuditModule(
          runDir,
          args.module_id as AuditModuleId,
          base.zone_id,
          base.run_mode,
          args.records,
          [],
          args.merge ?? true
        );
        return jsonContent({ output_file: saved.path, summary: saved.envelope.summary });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 13: mzm_analyze_funnel_and_automation (MZM-09 + MZM-10)
  server.registerTool(
    "mzm_analyze_funnel_and_automation",
    {
      description: "MZM-09 & MZM-10: Synthesize Phase 1–2 data to compute lead-capture friction/CRM/SLA leakage (funnel_audit.json) and ROI-prioritized WhatsApp/AI automation opportunities (automation_audit.json).",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const base = await readJsonIfExists<BusinessesBaseEnvelope>(
          path.join(runDir, "businesses_base.json")
        );
        if (!base) return errorContent(`Missing businesses_base.json in ${runDir}.`);
        const mods = await loadModulesBundle(runDir);
        const funnelRecs = analyzeFunnelBatch(base.businesses, mods);
        const savedFunnel = await saveAuditModule(
          runDir,
          "mzm-09-lead-funnel-followup",
          base.zone_id,
          base.run_mode,
          funnelRecs
        );
        const autoRecs = analyzeAutomationBatch(base.businesses, {
          gbp: mods.gbp,
          web: mods.web,
          reputation: mods.reputation,
          funnel: funnelRecs,
        });
        const savedAuto = await saveAuditModule(
          runDir,
          "mzm-10-ai-automation-opportunities",
          base.zone_id,
          base.run_mode,
          autoRecs
        );
        return jsonContent({
          funnel: { output_file: savedFunnel.path, summary: savedFunnel.envelope.summary },
          automation: { output_file: savedAuto.path, summary: savedAuto.envelope.summary },
        });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 14: mzm_benchmark_zone (MZM-11)
  server.registerTool(
    "mzm_benchmark_zone",
    {
      description: "MZM-11: Benchmark every business against real local category leaders, compute medians/deltas, paid saturation, and underexploited zone whitespace levers. Saves competitor_benchmark.json.",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const base = await readJsonIfExists<BusinessesBaseEnvelope>(
          path.join(runDir, "businesses_base.json")
        );
        if (!base) return errorContent(`Missing businesses_base.json in ${runDir}.`);
        const mods = await loadModulesBundle(runDir);
        const bench = benchmarkZone(base.businesses, mods);
        const saved = await saveAuditModule(
          runDir,
          "mzm-11-zone-competitive-benchmark",
          base.zone_id,
          base.run_mode,
          bench.records
        );
        await writeJson(path.join(runDir, "benchmark_zone_insights.json"), bench.zoneInsights);
        return jsonContent({
          output_file: saved.path,
          summary: saved.envelope.summary,
          zone_insights: bench.zoneInsights,
        });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 15: mzm_score_and_export (MZM-12)
  server.registerTool(
    "mzm_score_and_export",
    {
      description: "MZM-12: Score opportunity vs. buying signals, assign Tier A/B/C, package #1 bottleneck service + secondary services + <7d quick win + Spanish outreach angle, write opportunities.json + mzm_report_es.md, validate via Python, and export prospects.csv.",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const base = await readJsonIfExists<BusinessesBaseEnvelope>(
          path.join(runDir, "businesses_base.json")
        );
        if (!base) return errorContent(`Missing businesses_base.json in ${runDir}.`);
        const manifest = await readJsonIfExists<RunManifest>(path.join(runDir, "run_manifest.json"));
        const insights = await readJsonIfExists<{
          peer_groups?: Array<{
            category: string;
            peer_count: number;
            leader_name: string | null;
          }>;
          whitespace_levers_es?: string[];
          paid_saturation_pct?: number | null;
        }>(path.join(runDir, "benchmark_zone_insights.json"));

        const mods = await loadModulesBundle(runDir);
        const staleWarnings = await detectStalePhase3Warnings(runDir);
        const opportunities = scoreAndPackageOffers(base.zone_id, base.run_mode, base.businesses, mods);
        if (staleWarnings.length > 0) {
          opportunities.summary.warnings.push(...staleWarnings);
        }
        const oppPath = path.join(runDir, "opportunities.json");
        await writeJson(oppPath, opportunities);

        const allSources = Array.from(
          new Set(base.businesses.flatMap((b) => b.sources ?? []))
        );
        const reportMd = generateSpanishReport({
          zoneQuery: manifest?.zone_query ?? base.zone_id,
          zoneId: base.zone_id,
          countryCode: base.country_code,
          locale: base.locale,
          date: manifest?.date ?? path.basename(runDir),
          runMode: base.run_mode,
          rawCount: base.summary.raw_count,
          dedupedCount: base.summary.deduped_count,
          discardedCount: base.summary.discarded_count,
          gridCellsCompleted: base.summary.grid_cells_completed,
          gridCellsPlanned: base.summary.grid_cells_planned,
          coveragePct: base.summary.coverage_pct,
          emptyCategories: base.summary.empty_categories,
          sources: allSources,
          opportunities,
          modules: mods,
          peerGroups: insights?.peer_groups,
          whitespaceLeversEs: insights?.whitespace_levers_es,
          paidSaturationPct: insights?.paid_saturation_pct,
        });
        const reportPath = path.join(runDir, "mzm_report_es.md");
        await fs.writeFile(reportPath, reportMd, "utf-8");

        const csvPath = path.join(runDir, "prospects.csv");
        const webAuditPath = path.join(runDir, MODULE_FILENAMES["mzm-03-web-conversion-audit"]);
        const csvArgs = [
          "--opportunities",
          oppPath,
          "--businesses",
          path.join(runDir, "businesses_base.json"),
          "--output",
          csvPath,
        ];
        if (await fileExists(webAuditPath)) {
          csvArgs.push("--web-audit", webAuditPath);
        }
        const csvRes = await runPythonScript("export_csv.py", csvArgs);
        const valRes = await runPythonScript("validate_run.py", ["--run-dir", runDir]);

        return jsonContent({
          run_dir: runDir,
          summary: opportunities.summary,
          artifacts: {
            opportunities_json: oppPath,
            report_es_md: reportPath,
            prospects_csv: csvPath,
          },
          warnings: staleWarnings,
          csv_export: { ok: csvRes.ok, detail: csvRes.stdout || csvRes.stderr },
          validation: { ok: valRes.ok, detail: valRes.stdout || valRes.stderr },
          top_tier_a: opportunities.records.filter((r) => r.priority_tier === "A").slice(0, 5),
        });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 16: mzm_run_pipeline (full end-to-end orchestrator!)
  server.registerTool(
    "mzm_run_pipeline",
    {
      description: "Run the full automated MZM pipeline end-to-end for ANY geographic zone: init -> plan grid -> discover (Tier 1/2/3) -> dedupe -> GBP -> website HTML/PageSpeed -> reviews -> paid signals -> funnel -> AI automation -> zone benchmark -> Tier A/B/C scoring -> Spanish report -> CSV export -> validation. Exhaustive 'deep' mode is the default unless run_mode='quick'.",
      inputSchema: {
        zone_query: z.string().min(2).describe("Any neighborhood, city, region, or country"),
        categories: z.array(z.string()).optional(),
        country_code: z.string().length(2).optional(),
        locale: z.string().optional(),
        run_mode: z.enum(["deep", "quick"]).optional(),
        max_results: z.number().int().min(1).max(300).optional(),
        include_pagespeed: z.boolean().optional(),
        bounding_box: z
          .object({
            ne: z.tuple([z.number(), z.number()]),
            sw: z.tuple([z.number(), z.number()]),
          })
          .optional(),
      },
    },
    async (args) => {
      try {
        const runMode = args.run_mode ?? config.defaultMode;
        const maxResults = args.max_results ?? (runMode === "quick" ? 25 : 150);
        const date = todayDate();
        const plan = await planZoneGrid(
          {
            zone_query: args.zone_query,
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
          report_language: "es",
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
        const { base } = await runDedupeHelper(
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

        // Phase 2 parallel execution (02, 03, 05 then 08 using 03 tags)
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

        // Phase 3
        const funnelRecs = analyzeFunnelBatch(base.businesses, {
          gbp: gbpRecs,
          web: webRecs,
          reputation: repRecs,
          paid: paidRecs,
        });
        const autoRecs = analyzeAutomationBatch(base.businesses, {
          gbp: gbpRecs,
          web: webRecs,
          reputation: repRecs,
          funnel: funnelRecs,
        });
        const bench = benchmarkZone(base.businesses, {
          gbp: gbpRecs,
          web: webRecs,
          reputation: repRecs,
          paid: paidRecs,
        });

        await Promise.all([
          saveAuditModule(runDir, "mzm-09-lead-funnel-followup", base.zone_id, runMode, funnelRecs),
          saveAuditModule(runDir, "mzm-10-ai-automation-opportunities", base.zone_id, runMode, autoRecs),
          saveAuditModule(runDir, "mzm-11-zone-competitive-benchmark", base.zone_id, runMode, bench.records),
          writeJson(path.join(runDir, "benchmark_zone_insights.json"), bench.zoneInsights),
        ]);

        // Phase 4
        const mods: RunModulesBundle = {
          gbp: gbpRecs,
          web: webRecs,
          reputation: repRecs,
          paid: paidRecs,
          funnel: funnelRecs,
          automation: autoRecs,
          benchmark: bench.records,
        };
        const opportunities = scoreAndPackageOffers(base.zone_id, runMode, base.businesses, mods);
        const oppPath = path.join(runDir, "opportunities.json");
        await writeJson(oppPath, opportunities);

        const reportPath = path.join(runDir, "mzm_report_es.md");
        const reportMd = generateSpanishReport({
          zoneQuery: plan.zone_query,
          zoneId: plan.zone_id,
          countryCode: plan.country_code,
          locale: plan.locale,
          date,
          runMode,
          rawCount: base.summary.raw_count,
          dedupedCount: base.summary.deduped_count,
          discardedCount: base.summary.discarded_count,
          gridCellsCompleted: base.summary.grid_cells_completed,
          gridCellsPlanned: base.summary.grid_cells_planned,
          coveragePct: base.summary.coverage_pct,
          emptyCategories: discovery.empty_categories,
          sources: Array.from(new Set(base.businesses.flatMap((b) => b.sources ?? []))),
          opportunities,
          modules: mods,
          peerGroups: bench.zoneInsights.peer_groups,
          whitespaceLeversEs: bench.zoneInsights.whitespace_levers_es,
          paidSaturationPct: bench.zoneInsights.paid_saturation_pct,
        });
        await fs.writeFile(reportPath, reportMd, "utf-8");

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

        return jsonContent({
          run_dir: runDir,
          zone_id: plan.zone_id,
          run_mode: runMode,
          discovery_tier: discovery.source_tier,
          coverage_pct: discovery.coverage_pct,
          empty_categories: discovery.empty_categories,
          counts: {
            raw: base.summary.raw_count,
            deduped: base.summary.deduped_count,
            discarded: base.summary.discarded_count,
          },
          opportunities_summary: opportunities.summary,
          artifacts: {
            businesses_base: path.join(runDir, "businesses_base.json"),
            opportunities_json: oppPath,
            report_es_md: reportPath,
            prospects_csv: csvPath,
          },
          enrichment_hint_es:
            "Para máxima profundidad, puedes complementar mzm-04 (SEO local/NAP), mzm-06 (redes sociales) y mzm-07 (contenido visual) con subagentes web/browser y guardar sus resultados con mzm_save_module_audit.",
          csv_export: { ok: csvRes.ok, detail: csvRes.stdout || csvRes.stderr },
          validation: { ok: valRes.ok, detail: valRes.stdout || valRes.stderr },
          validation_ok: valRes.ok,
          top_tier_a: opportunities.records.filter((r) => r.priority_tier === "A").slice(0, 5),
        });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 17: mzm_validate_run
  server.registerTool(
    "mzm_validate_run",
    {
      description: "Validate an MZM run directory against Phase 1–4 JSON data contracts using scripts/validate_run.py.",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
        strict: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const pyArgs = ["--run-dir", runDir];
        if (args.strict) pyArgs.push("--strict");
        const res = await runPythonScript("validate_run.py", pyArgs);
        return jsonContent({
          run_dir: runDir,
          ok: res.ok,
          stdout: res.stdout,
          stderr: res.stderr,
        });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 18: mzm_export_csv
  server.registerTool(
    "mzm_export_csv",
    {
      description: "Convert opportunities.json + businesses_base.json + optional web_audit.json contact fields into Excel-ready UTF-8-BOM prospects.csv.",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const csvPath = path.join(runDir, "prospects.csv");
        const webAuditPath = path.join(runDir, MODULE_FILENAMES["mzm-03-web-conversion-audit"]);
        const csvArgs = [
          "--opportunities",
          path.join(runDir, "opportunities.json"),
          "--businesses",
          path.join(runDir, "businesses_base.json"),
          "--output",
          csvPath,
        ];
        if (await fileExists(webAuditPath)) {
          csvArgs.push("--web-audit", webAuditPath);
        }
        const res = await runPythonScript("export_csv.py", csvArgs);
        if (!res.ok) return errorContent(res.stderr || res.stdout);
        return jsonContent({ run_dir: runDir, output_file: csvPath, detail: res.stdout });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 19: mzm_get_subskill_brief
  server.registerTool(
    "mzm_get_subskill_brief",
    {
      description: "Fetch the full SKILL.md, 1 coordinator + 3 sub-subagent prompts, and JSON output schema for any MZM skill (mzm-orchestrator or mzm-01 through mzm-12). Lets MCP clients without native Skill loading use the entire hierarchy (12 coordinators + 36 sub-subagents = 48 roles).",
      inputSchema: {
        skill_id: z.enum(EXPECTED_SKILLS),
      },
    },
    async ({ skill_id }) => {
      try {
        const sdir = path.join(SKILLS_ROOT, skill_id);
        const skillMd = await fs.readFile(path.join(sdir, "SKILL.md"), "utf-8");
        const promptsPath = path.join(sdir, "references", "subagent-prompts.md");
        const schemaPath = path.join(sdir, "references", "output-schema.json");
        const promptsMd = (await fileExists(promptsPath))
          ? await fs.readFile(promptsPath, "utf-8")
          : null;
        const outputSchema = (await readJsonIfExists<Record<string, unknown>>(schemaPath)) ?? null;
        return jsonContent({
          skill_id,
          skill_md: skillMd,
          subagent_prompts_md: promptsMd,
          output_schema: outputSchema,
        });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  // Tool 20: mzm_query_prospects
  server.registerTool(
    "mzm_query_prospects",
    {
      description: "Filter and inspect scored prospects from opportunities.json enriched with contact details (phone, email, website-detected email, website, WhatsApp, social links, Maps URL).",
      inputSchema: {
        run_dir: z.string().optional(),
        zone_id: z.string().optional(),
        date: z.string().optional(),
        tier: z.enum(["A", "B", "C", "unscorable"]).optional(),
        primary_service_id: z
          .enum([
            "gbp_local_seo",
            "lead_web_conversion",
            "reputation_reviews",
            "paid_ads",
            "social_content",
            "ai_whatsapp_automation",
          ])
          .optional(),
        category: z.string().optional(),
        min_score: z.number().min(0).max(100).optional(),
        search: z.string().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
    },
    async (args) => {
      try {
        const runDir = await resolveRunDirArg(config.outputDir, args);
        const opp = await readJsonIfExists<OpportunitiesEnvelope>(path.join(runDir, "opportunities.json"));
        if (!opp) return errorContent(`Missing opportunities.json in ${runDir}. Run mzm_score_and_export first.`);
        const [base, webEnv] = await Promise.all([
          readJsonIfExists<BusinessesBaseEnvelope>(path.join(runDir, "businesses_base.json")),
          readJsonIfExists<AuditEnvelope>(
            path.join(runDir, MODULE_FILENAMES["mzm-03-web-conversion-audit"])
          ),
        ]);
        const bizById = new Map((base?.businesses ?? []).map((b) => [b.business_id, b]));
        const webById = new Map((webEnv?.records ?? []).map((r) => [r.business_id, r]));

        let rows = opp.records;
        if (args.tier) rows = rows.filter((r) => r.priority_tier === args.tier);
        if (args.primary_service_id)
          rows = rows.filter((r) => r.primary_service_id === args.primary_service_id);
        if (args.category) {
          const catNeedle = args.category.toLowerCase();
          rows = rows.filter((r) => r.primary_category.toLowerCase().includes(catNeedle));
        }
        if (args.min_score !== undefined) {
          rows = rows.filter((r) => (r.opportunity_score ?? -1) >= args.min_score!);
        }
        if (args.search) {
          const q = args.search.toLowerCase();
          rows = rows.filter(
            (r) =>
              r.name.toLowerCase().includes(q) ||
              r.primary_bottleneck.toLowerCase().includes(q) ||
              r.outreach_angle_es.toLowerCase().includes(q)
          );
        }
        const totalMatched = rows.length;
        const limited = rows.slice(0, args.limit ?? 25).map((r) => {
          const b = bizById.get(r.business_id);
          const ws = webById.get(r.business_id)?.signals ?? {};
          const webSocials =
            ws.social_links_detected &&
            typeof ws.social_links_detected === "object" &&
            !Array.isArray(ws.social_links_detected)
              ? (ws.social_links_detected as Record<string, string>)
              : {};
          const mergedSocials = {
            ...(b?.social_links_raw ?? {}),
            ...webSocials,
          };
          return {
            ...r,
            contact: {
              phone_e164: b?.phone_e164 ?? null,
              public_email: b?.public_email ?? null,
              web_email_detected:
                typeof ws.public_email_detected === "string" ? ws.public_email_detected : null,
              website_url: b?.website_url ?? null,
              whatsapp_url:
                b?.whatsapp_url ??
                (typeof ws.whatsapp_url_detected === "string" ? ws.whatsapp_url_detected : null),
              social_links: mergedSocials,
              maps_url: b?.maps_url ?? null,
              address: b?.address ?? null,
            },
          };
        });
        return jsonContent({
          zone_id: opp.zone_id,
          total_matched: totalMatched,
          returned: limited.length,
          prospects: limited,
        });
      } catch (err) {
        return errorContent((err as Error).message);
      }
    }
  );

  return server;
}
