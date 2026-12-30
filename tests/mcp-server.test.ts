import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { auditGbpBatch, auditPaidMediaBatch } from "../src/auditors/domain-auditors.js";
import { auditSingleWebsite, detectBotChallenge, extractPublicEmail } from "../src/auditors/website-auditor.js";
import { describeConnectors, loadConfig } from "../src/config.js";
import { expandCategory, inferOsmBusinessStatus } from "../src/discovery.js";
import { analyzeAutomationBatch, benchmarkZone } from "../src/intelligence/cross-signal.js";
import { scoreAndPackageOffers } from "../src/intelligence/scoring-and-report.js";
import {
  classifyNiche,
  detectReportLanguage,
  parseDirectCliInvocation,
} from "../src/niche.js";
import {
  deriveContactWindow,
  escapeHtml,
  sanitizeHref,
  sanitizeMermaidLabel,
} from "../src/reporting/attack-and-html.js";
import { listRuns } from "../src/run-store.js";
import { createMzmServer } from "../src/server.js";
import {
  assertInsideOutputDirReal,
  assertSafePublicUrl,
  isPrivateIp,
  resolveSafeRunDir,
  sanitizeUrlForLog,
  slugifyZoneId,
} from "../src/utils.js";

describe("MZM MCP Server (full integration & security)", () => {
  it("blocks SSRF private/mapped/NAT64 IPs, IPv6 brackets, symlinks, and root path writes", async () => {
    assert.equal(isPrivateIp("127.0.0.1"), true);
    assert.equal(isPrivateIp("169.254.169.254"), true);
    assert.equal(isPrivateIp("10.0.0.5"), true);
    assert.equal(isPrivateIp("192.168.1.10"), true);
    assert.equal(isPrivateIp("::1"), true);
    assert.equal(isPrivateIp("[::1]"), true);
    assert.equal(isPrivateIp("::ffff:7f00:1"), true);
    assert.equal(isPrivateIp("::ffff:a9fe:a9fe"), true);
    assert.equal(isPrivateIp("64:ff9b::7f00:1"), true);
    assert.equal(isPrivateIp("64:ff9b:1::1"), true);
    assert.equal(isPrivateIp("100::1"), true);
    assert.equal(isPrivateIp("2001:0::1"), true);
    assert.equal(isPrivateIp("2001:2::1"), true);
    assert.equal(isPrivateIp("fc00::1"), true);
    assert.equal(isPrivateIp("fe80::1"), true);
    assert.equal(isPrivateIp("198.51.100.1"), true);
    assert.equal(isPrivateIp("0.0.0.0"), true);
    assert.equal(isPrivateIp("8.8.8.8"), false);

    await assert.rejects(() => assertSafePublicUrl("http://127.0.0.1:8080/admin"));
    await assert.rejects(() => assertSafePublicUrl("http://[::1]/"));
    await assert.rejects(() => assertSafePublicUrl("http://[::ffff:127.0.0.1]/"));
    await assert.rejects(() => assertSafePublicUrl("http://localhost./"));
    await assert.rejects(() => assertSafePublicUrl("http://metadata.google.internal/computeMetadata/v1/"));
    await assert.rejects(() => assertSafePublicUrl("http://metadata.goog/"));
    await assert.rejects(() => assertSafePublicUrl("http://router.home.arpa/"));
    await assert.rejects(() => assertSafePublicUrl("file:///etc/passwd"));
    assert.throws(() => resolveSafeRunDir("/tmp/mzm-runs", "../evil", "2026-12-23"));
    assert.throws(() => resolveSafeRunDir("/tmp/mzm-runs", "es-chamberi", "2026-02-31"));
    const shibuya = slugifyZoneId("渋谷, 東京", "JP");
    const shinjuku = slugifyZoneId("新宿, 東京", "JP");
    assert.notEqual(shibuya, shinjuku);
    assert.match(shibuya, /^jp-zone-[0-9a-f]{8}$/);
    assert.doesNotThrow(() => resolveSafeRunDir("/tmp/mzm-runs", shibuya, "2026-12-24"));

    // Symlink escape guard
    const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-sym-base-"));
    const tmpOutside = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-sym-out-"));
    try {
      const linkPath = path.join(tmpBase, "escape");
      await fs.symlink(tmpOutside, linkPath, "junction");
      await assert.rejects(() => assertInsideOutputDirReal(tmpBase, linkPath));
      await assert.rejects(() => assertInsideOutputDirReal(tmpBase, tmpBase));
    } finally {
      await fs.rm(tmpBase, { recursive: true, force: true });
      await fs.rm(tmpOutside, { recursive: true, force: true });
    }
  });

  it("handles missing/social-only websites, category expansion, accents, unscorable, and Apify honesty", async () => {
    const cfg = loadConfig();
    const noSite = await auditSingleWebsite(
      {
        business_id: "bzm_0001",
        name: "No Website Biz",
        primary_category: "dental_clinic",
        website_url: null,
        business_status: "OPERATIONAL",
        sources: ["test"],
        data_confidence: 0.9,
      },
      cfg,
      false
    );
    assert.equal(noSite.status, "not_found");
    assert.equal(noSite.score, 0);

    const igOnly = await auditSingleWebsite(
      {
        business_id: "bzm_0002",
        name: "IG Only Cafe",
        primary_category: "cafe",
        website_url: "instagram.com/soloig", // missing scheme caught!
        business_status: "OPERATIONAL",
        sources: ["test"],
        data_confidence: 0.9,
      },
      cfg,
      false
    );
    assert.equal(igOnly.status, "not_found");
    assert.equal(igOnly.score, 0);
    assert.equal(igOnly.signals.has_own_domain, false);

    assert.equal(
      detectBotChallenge("<html><title>Just a moment...</title><body>Checking your browser before accessing</body></html>", "Just a moment...", "Checking your browser before accessing"),
      true
    );
    assert.equal(
      detectBotChallenge('<script src="/cdn-cgi/challenge-platform/h/b/orchestrate"></script>', "Site", "Please wait"),
      true
    );
    assert.equal(
      detectBotChallenge("<html><title>Dental Clinic Sol</title><body>Book an appointment today</body></html>", "Dental Clinic Sol", "Book an appointment today"),
      false
    );
    assert.equal(
      extractPublicEmail('<img src="logo@2x.png"> donotreply@wix.com <a href="mailto:hola@clinicadental.es">Mail</a>'),
      "hola@clinicadental.es"
    );
    assert.equal(extractPublicEmail("icon@2x.webp noreply@example.com postmaster@shop.es"), null);

    // No false substring matches in expandCategory, plus Spanish synonyms & 3-char whitelist
    assert.ok(!expandCategory("autoescuela").osmTags.some((t) => t.includes("car_repair")));
    assert.ok(!expandCategory("clínica").osmTags.includes('["amenity"="dentist"]'));
    assert.equal(inferOsmBusinessStatus({ amenity: "cafe" }), "OPERATIONAL");
    assert.equal(inferOsmBusinessStatus({ "disused:amenity": "cafe" }), "CLOSED_PERMANENTLY");
    assert.equal(inferOsmBusinessStatus({ shop: "vacant" }), "CLOSED_PERMANENTLY");
    assert.ok(!expandCategory("---").osmTags.includes('["amenity"="dentist"]'));
    assert.ok(expandCategory("fisioterapia").osmTags.includes('["healthcare"="physiotherapist"]'));
    assert.ok(expandCategory("peluquería").osmTags.includes('["shop"="hairdresser"]'));
    assert.ok(expandCategory("taller").osmTags.includes('["shop"="car_repair"]'));
    assert.ok(expandCategory("dentista").osmTags.includes('["amenity"="dentist"]'));
    assert.ok(expandCategory("bar de tapas").osmTags.includes('["amenity"="bar"]'));

    // Malformed URL catch fallback and case-insensitive parsed URL secret redaction
    assert.ok(
      !sanitizeUrlForLog("http://[bad host/search?api_key=SECRET123&q=test").includes("SECRET123")
    );
    assert.ok(
      sanitizeUrlForLog("http://[bad host/search?api_key=SECRET123&q=test").includes("REDACTED")
    );
    assert.ok(
      !sanitizeUrlForLog("https://example.org/search?API_KEY=UPPERSECRET&q=test").includes("UPPERSECRET")
    );

    // Sparse OSM-only business must be 'unavailable' (not fake critical missing_gbp_listing)
    const sparseOsmBiz = {
      business_id: "bzm_osm_sparse",
      name: "Sample Apartment",
      primary_category: "hotel",
      address: null,
      phone_e164: null,
      website_url: null,
      maps_url: "https://www.google.com/maps/search/?api=1&query=SampleApartment",
      maps_url_is_synthetic: true,
      business_status: "OPERATIONAL",
      sources: ["tier3_osm_overpass_public"],
      data_confidence: 0.4,
    };
    const noKeysCfg = {
      ...cfg,
      connectors: {
        googlePlacesKey: null,
        googlePagespeedKey: null,
        metaAdLibraryToken: null,
        serpApiKey: null,
        apifyToken: null,
        dataForSeoAuth: null,
      },
    };
    const gbpSparse = await auditGbpBatch([sparseOsmBiz], noKeysCfg);
    assert.equal(gbpSparse[0].status, "unavailable");
    assert.equal(gbpSparse[0].score, null);
    assert.equal(gbpSparse[0].gaps.length, 0);

    const webSparse = await auditSingleWebsite(sparseOsmBiz, noKeysCfg, false);
    const paidSparse = await auditPaidMediaBatch([sparseOsmBiz], [webSparse], "ES", noKeysCfg);
    assert.equal(paidSparse[0].status, "unavailable");
    assert.equal(paidSparse[0].score, null);

    // Benchmark excludes parked/placeholder stubs from leading a category
    const benchRes = benchmarkZone(
      [
        {
          business_id: "bzm_stub",
          name: "Cafe Parked",
          primary_category: "cafe",
          business_status: "OPERATIONAL",
          sources: ["tier3_osm_overpass_public"],
          data_confidence: 0.6,
        },
        {
          business_id: "bzm_real",
          name: "Cafe Real",
          primary_category: "cafe",
          business_status: "OPERATIONAL",
          sources: ["tier3_osm_overpass_public"],
          data_confidence: 0.8,
        },
      ],
      {
        gbp: [
          { business_id: "bzm_stub", status: "partial", score: 100, confidence: 0.5, signals: {}, gaps: [], evidence: [] },
          { business_id: "bzm_real", status: "partial", score: 50, confidence: 0.5, signals: {}, gaps: [], evidence: [] },
        ],
        web: [
          { business_id: "bzm_stub", status: "partial", score: 15, confidence: 0.7, signals: { is_parked_or_placeholder: true }, gaps: [], evidence: [] },
          { business_id: "bzm_real", status: "ok", score: 65, confidence: 0.8, signals: { is_parked_or_placeholder: false }, gaps: [], evidence: [] },
        ],
      }
    );
    assert.equal(benchRes.zoneInsights.peer_groups[0].leader_name, "Cafe Real");

    // Accented Spanish vertical matches mzm-10 appointment flow
    const autoRecs = analyzeAutomationBatch(
      [
        {
          business_id: "bzm_0003",
          name: "Alba Beauty Center",
          primary_category: "estética",
          business_status: "OPERATIONAL",
          sources: ["test"],
          data_confidence: 0.8,
        },
      ],
      {
        web: [
          {
            business_id: "bzm_0003",
            status: "ok",
            score: 60,
            confidence: 0.8,
            signals: { has_own_domain: true },
            gaps: [],
            evidence: [],
          },
        ],
      }
    );
    assert.ok(autoRecs[0].gaps.some((g) => g.gap_id === "manual_booking_only"));

    // APIFY_TOKEN alone must NOT falsely claim tier2_apify_maps discovery
    const fakeApifyCfg = {
      ...cfg,
      connectors: {
        googlePlacesKey: null,
        googlePagespeedKey: null,
        metaAdLibraryToken: null,
        serpApiKey: null,
        apifyToken: "fake",
        dataForSeoAuth: null,
      },
    };
    const conn = describeConnectors(fakeApifyCfg);
    assert.equal(conn.effectiveDiscoveryTier, "tier3_osm_overpass_public");
    assert.equal(conn.reserved_not_yet_wired.apify_token_present, true);

    // Unscorable when fewer than 3 primary modules exist (even if funnel+auto exist)
    const oppRes = scoreAndPackageOffers(
      "es-test",
      "deep",
      [
        {
          business_id: "bzm_0009",
          name: "Blocked Business",
          primary_category: "general",
          business_status: "OPERATIONAL",
          sources: ["test"],
          data_confidence: 0.5,
        },
      ],
      {
        web: [
          { business_id: "bzm_0009", status: "blocked", score: null, confidence: 0.2, signals: {}, gaps: [], evidence: [] },
        ],
        funnel: [
          { business_id: "bzm_0009", status: "partial", score: 20, confidence: 0.4, signals: {}, gaps: [], evidence: [] },
        ],
        automation: [
          { business_id: "bzm_0009", status: "partial", score: 10, confidence: 0.4, signals: {}, gaps: [], evidence: [] },
        ],
      }
    );
    assert.equal(oppRes.records[0].priority_tier, "unscorable");
    assert.equal(oppRes.records[0].opportunity_score, null);
  });

  it("exposes all 20 tools, 8 resources (18 listable), and 3 prompts and completes Phase 1-4", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-mcp-test-"));
    try {
      const testCfg = { ...loadConfig(), outputDir: tmpDir };
      const server = createMzmServer(testCfg);
      const client = new Client({ name: "mzm-test-client", version: "1.0.0" });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

      const tools = await client.listTools();
      assert.equal(tools.tools.length, 20);

      const resources = await client.listResources();
      assert.equal(resources.resources.length, 18); // 5 static + 13 SKILL.md
      const templates = await client.listResourceTemplates();
      assert.equal(templates.resourceTemplates.length, 3);

      const prompts = await client.listPrompts();
      assert.equal(prompts.prompts.length, 3);
      const fullPrompt = await client.getPrompt({
        name: "mzm_full_audit",
        arguments: { zone_query: "Chamberí, Madrid" },
      });
      const promptContent = fullPrompt.messages[0].content;
      assert.equal(promptContent.type, "text");
      assert.ok(promptContent.text.includes('run_mode="deep"'));

      // Check doctor, planner with manual bbox, list_runs, validate_run, export_csv
      const docRes = await client.callTool({ name: "mzm_doctor", arguments: {} });
      const docData = JSON.parse((docRes.content as Array<{ text: string }>)[0].text);
      assert.equal(docData.status, "healthy");

      const initRes = await client.callTool({
        name: "mzm_init_run",
        arguments: {
          zone_query: "Chamberí, Madrid",
          niche: "web development",
          country_code: "ES",
          locale: "es-ES",
          categories: ["dental clinic"],
          run_mode: "deep",
          report_language: "es",
          date: "2026-12-23",
        },
      });
      const initData = JSON.parse((initRes.content as Array<{ text: string }>)[0].text);
      const runDir: string = initData.run_dir;

      const planRes = await client.callTool({
        name: "mzm_plan_zone_grid",
        arguments: {
          zone_query: "Chamberí, Madrid",
          country_code: "ES",
          locale: "es-ES",
          categories: ["dental clinic"],
          run_mode: "deep",
          bounding_box: { ne: [40.44, -3.69], sw: [40.42, -3.72] },
          run_dir: runDir,
        },
      });
      const planData = JSON.parse((planRes.content as Array<{ text: string }>)[0].text);
      assert.equal(planData.zone_id, "es-chamberi-madrid");
      assert.ok(planData.grid_queries.length >= 4);

      const briefRes = await client.callTool({
        name: "mzm_get_subskill_brief",
        arguments: { skill_id: "mzm-12-diagnosis-offer-scoring" },
      });
      const brief = JSON.parse((briefRes.content as Array<{ text: string }>)[0].text);
      assert.ok(brief.skill_md.includes("#1 bottleneck"));
      assert.ok(!brief.subagent_prompts_md.includes("inverting `mzm-10`"));
      assert.ok(brief.subagent_prompts_md.includes("executive-report-writer"));
      assert.ok(!brief.subagent_prompts_md.includes("spanish-executive-writer"));

      await client.callTool({
        name: "mzm_ingest_raw_places",
        arguments: {
          run_dir: runDir,
          records: [
            {
              place_id: "ChIJ_1",
              name: "Chamberí Dental Clinic | Center",
              category: "dental clinic",
              phone: "910 222 333",
              website_url: null,
              rating_raw: 4.3,
              review_count_raw: 110,
              lat: 40.432,
              lng: -3.704,
              source: "test_seed",
            },
            {
              place_id: "ChIJ_2",
              name: "Dental Premium North",
              category: "dental clinic",
              phone: "910 444 555",
              website_url: "https://example.org",
              rating_raw: 4.9,
              review_count_raw: 280,
              lat: 40.433,
              lng: -3.705,
              source: "test_seed",
            },
            {
              place_id: "ChIJ_3",
              name: "Plaza Dental",
              category: "dental clinic",
              phone: "910 666 777",
              rating_raw: 3.6,
              review_count_raw: 12,
              lat: 40.434,
              lng: -3.702,
              source: "test_seed",
            },
          ],
        },
      });

      await client.callTool({ name: "mzm_dedupe_businesses", arguments: { run_dir: runDir } });
      await client.callTool({ name: "mzm_audit_gbp", arguments: { run_dir: runDir } });
      await client.callTool({ name: "mzm_audit_reputation", arguments: { run_dir: runDir } });
      await client.callTool({
        name: "mzm_save_module_audit",
        arguments: {
          module_id: "mzm-03-web-conversion-audit",
          run_dir: runDir,
          records: [
            {
              business_id: "bzm_0001",
              status: "not_found",
              score: 0,
              confidence: 0.95,
              signals: { has_own_domain: false },
              gaps: [{ gap_id: "no_website", severity: "critical", summary: "No website", evidence_ref: "ev_1" }],
              evidence: [{ evidence_id: "ev_1", source: "test", observed_at: "2026-12-23T12:00:00Z" }],
            },
            {
              business_id: "bzm_0002",
              status: "ok",
              score: 88,
              confidence: 0.9,
              signals: { has_own_domain: true, booking_tools_detected: ["Doctoralia"], has_whatsapp: true },
              gaps: [],
              evidence: [{ evidence_id: "ev_1", source: "test", observed_at: "2026-12-23T12:00:00Z" }],
            },
            {
              business_id: "bzm_0003",
              status: "blocked",
              score: 99,
              confidence: 0.2,
              signals: {},
              gaps: [],
              evidence: [{ evidence_id: "ev_1", source: "test", observed_at: "2026-12-23T12:00:00Z" }],
            },
          ],
        },
      });

      await client.callTool({
        name: "mzm_save_module_audit",
        arguments: {
          module_id: "mzm-04-local-seo-audit",
          run_dir: runDir,
          records: [
            {
              business_id: "bzm_0001",
              status: "ok",
              score: 18,
              confidence: 0.85,
              signals: { nap_consistency_pct: 40 },
              gaps: [{ gap_id: "nap_phone_mismatch", severity: "high", summary: "Inconsistent phone across directories", evidence_ref: "ev_1" }],
              evidence: [{ evidence_id: "ev_1", source: "web_search", observed_at: "2026-12-23T12:00:00Z" }],
            },
          ],
        },
      });
      await client.callTool({
        name: "mzm_save_module_audit",
        arguments: {
          module_id: "mzm-06-social-presence",
          run_dir: runDir,
          records: [
            {
              business_id: "bzm_0001",
              status: "ok",
              score: 20,
              confidence: 0.8,
              signals: { active_platforms_count: 1 },
              gaps: [{ gap_id: "dormant_instagram", severity: "medium", summary: "No posts in 6 months", evidence_ref: "ev_1" }],
              evidence: [{ evidence_id: "ev_1", source: "browser", observed_at: "2026-12-23T12:00:00Z" }],
            },
          ],
        },
      });

      await client.callTool({ name: "mzm_audit_paid_signals", arguments: { run_dir: runDir } });
      await client.callTool({ name: "mzm_analyze_funnel_and_automation", arguments: { run_dir: runDir } });
      await client.callTool({ name: "mzm_benchmark_zone", arguments: { run_dir: runDir } });

      const scoreRes = await client.callTool({ name: "mzm_score_and_export", arguments: { run_dir: runDir } });
      const scoreData = JSON.parse((scoreRes.content as Array<{ text: string }>)[0].text);
      assert.equal(scoreData.validation.ok, true, scoreData.validation.detail);
      assert.equal(scoreData.csv_export.ok, true, scoreData.csv_export.detail);
      assert.ok(scoreData.artifacts.report_md.endsWith("mzm_report.md"));

      const listRes = await client.callTool({ name: "mzm_list_runs", arguments: {} });
      const listData = JSON.parse((listRes.content as Array<{ text: string }>)[0].text);
      assert.equal(listData.count, 1);
      assert.equal(listData.runs[0].has_report_md, true);
      assert.equal("has_report_es" in listData.runs[0], false);

      const valRes = await client.callTool({ name: "mzm_validate_run", arguments: { run_dir: runDir } });
      assert.equal(JSON.parse((valRes.content as Array<{ text: string }>)[0].text).ok, true);

      const csvRes = await client.callTool({ name: "mzm_export_csv", arguments: { run_dir: runDir } });
      assert.ok(JSON.parse((csvRes.content as Array<{ text: string }>)[0].text).detail.includes("Exported 3"));

      // Verify Spanish override writes to canonical mzm_report.md (never mzm_report_es.md)
      const esReportMd = await fs.readFile(path.join(runDir, "mzm_report.md"), "utf-8");
      assert.ok(esReportMd.includes("Chamberí Dental Clinic \\| Center"));
      assert.ok(esReportMd.includes("Saturación publicitaria detectada:"));
      assert.ok(esReportMd.includes("`mzm-07` (contenido visual)"));
      assert.ok(!esReportMd.includes("`mzm-04` (SEO local/NAP)"));
      assert.ok(esReportMd.includes("```mermaid"));
      assert.ok(esReportMd.includes("flowchart LR"));
      await assert.rejects(() => fs.access(path.join(runDir, "mzm_report_es.md")));

      const reportHtml = await fs.readFile(path.join(runDir, "report.html"), "utf-8");
      assert.ok(reportHtml.includes("<!DOCTYPE html>"));
      assert.ok(reportHtml.includes("flowchart LR"));
      assert.ok(reportHtml.includes("Chamberí Dental Clinic | Center"));

      const queryRes = await client.callTool({ name: "mzm_query_prospects", arguments: { run_dir: runDir } });
      const queryData = JSON.parse((queryRes.content as Array<{ text: string }>)[0].text);
      const clinic = queryData.prospects.find((p: { business_id: string }) => p.business_id === "bzm_0001");
      assert.ok(clinic);
      assert.equal("outreach_angle_es" in clinic, false);
      assert.ok(clinic.outreach_angle);
      assert.notEqual(clinic.primary_service_id, "paid_ads");
      assert.ok(clinic.contact_window);
      assert.equal(clinic.contact_window.verified, false);

      // A business that said no leaves the results at once, and the next report
      const logPath = path.join(runDir, "..", "..", "contact-log.jsonl");
      await fs.writeFile(logPath, JSON.stringify({ date: "2027-01-11", status: "do_not_contact", business: clinic.name }) + "\n");
      const without = await client.callTool({ name: "mzm_query_prospects", arguments: { run_dir: runDir } });
      const withoutData = JSON.parse((without.content as Array<{ text: string }>)[0].text);
      assert.deepEqual(withoutData.do_not_contact, [clinic.name]);
      assert.ok(!withoutData.prospects.some((p: { business_id: string }) => p.business_id === "bzm_0001"));
      // Also in a CSV exported before scoring again
      await client.callTool({ name: "mzm_export_csv", arguments: { run_dir: runDir } });
      assert.match(await fs.readFile(path.join(runDir, "prospects.csv"), "utf-8"), /bzm_0001.*Pidió que no se le contacte.*,true,\r?\n/);
      const rescored = await client.callTool({ name: "mzm_score_and_export", arguments: { run_dir: runDir } });
      const rescoredData = JSON.parse((rescored.content as Array<{ text: string }>)[0].text);
      assert.equal(rescoredData.validation.ok, true, rescoredData.validation.detail);
      const md = await fs.readFile(path.join(runDir, "mzm_report.md"), "utf-8");
      assert.ok(!md.includes("| 1 | Chamberí Dental"));
      assert.match(await fs.readFile(path.join(runDir, "report.html"), "utf-8"), />(Do not contact|No contactar)</);
      // A broken log says so in both reports
      await fs.writeFile(logPath, "{broken\n");
      await client.callTool({ name: "mzm_score_and_export", arguments: { run_dir: runDir } });
      for (const f of ["report.html", "mzm_report.md"]) {
        assert.match(await fs.readFile(path.join(runDir, f), "utf-8"), /Part of contact-log|No se pudo leer todo/, f);
      }
      // One that cannot be opened: nobody is suggested, and the error names the file
      await fs.writeFile(logPath, "x".repeat(3 * 1024 * 1024));
      const closed = await client.callTool({ name: "mzm_score_and_export", arguments: { run_dir: runDir } });
      assert.deepEqual(JSON.parse((closed.content as Array<{ text: string }>)[0].text).top_tier_a, []);
      assert.ok(!(await fs.readFile(path.join(runDir, "mzm_report.md"), "utf-8")).includes("```mermaid"));
      const refused = await client.callTool({ name: "mzm_query_prospects", arguments: { run_dir: runDir } });
      assert.match((refused.content as Array<{ text: string }>)[0].text, /contact-log\.jsonl is larger/);
      // Undo it for the rest of the test: no log and no earlier marks
      await fs.rm(logPath);

      // Re-export in default English mode + non_tech niche and confirm English output + NFC offer fit
      const enScoreRes = await client.callTool({
        name: "mzm_score_and_export",
        arguments: { run_dir: runDir, niche: "NFC review cards", report_language: "en" },
      });
      const enScoreData = JSON.parse((enScoreRes.content as Array<{ text: string }>)[0].text);
      assert.equal(enScoreData.report_language, "en");
      assert.equal(enScoreData.niche_type, "non_tech");
      assert.equal(enScoreData.validation.ok, true, enScoreData.validation.detail);
      const enMd = await fs.readFile(path.join(runDir, "mzm_report.md"), "utf-8");
      assert.ok(enMd.includes("# MZM Report (Money Zone Maker)"));
      assert.ok(enMd.includes("NFC review cards"));
      assert.ok(enMd.includes("```mermaid"));

      const webJson = JSON.parse(await fs.readFile(path.join(runDir, "web_audit.json"), "utf-8"));
      assert.equal(webJson.records.find((r: { business_id: string }) => r.business_id === "bzm_0003").score, null);

      await client.close();
      await server.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("classifies tech vs non_tech niches, enforces English-first + Spanish override, parses quoted CLI, and neutralizes XSS/Mermaid injection", () => {
    assert.equal(classifyNiche("NFC review cards").niche_type, "non_tech");
    assert.equal(classifyNiche("event photography and video").niche_type, "non_tech");
    assert.equal(classifyNiche("web development").niche_type, "tech");
    assert.equal(classifyNiche("WhatsApp booking bot").niche_type, "tech");
    assert.equal(classifyNiche(undefined).niche_type, "general");

    // English-first: Spanish city names alone do NOT flip language to Spanish
    assert.equal(detectReportLanguage(undefined), "en");
    assert.equal(detectReportLanguage("NFC review cards"), "en");
    assert.equal(detectReportLanguage("web development"), "en");
    assert.equal(detectReportLanguage("NFC review cards", "es"), "es");
    assert.equal(detectReportLanguage("tarjetas de reseñas"), "es");
    assert.equal(detectReportLanguage("desarrollo web", "en"), "en");

    // Quoted CLI invocation parser
    const parsed = parseDirectCliInvocation(["NFC review cards", "Pamplona", "--quick", "--country", "ES", "--lang", "en"]);
    assert.deepEqual(parsed, {
      niche: "NFC review cards",
      zoneQuery: "Pamplona",
      runMode: "quick",
      maxResults: undefined,
      countryCode: "ES",
      locale: undefined,
      reportLanguage: "en",
      categories: undefined,
      includePagespeed: true,
    });
    assert.equal(parseDirectCliInvocation(["serve"]), null);
    assert.equal(parseDirectCliInvocation(["doctor"]), null);
    assert.equal(parseDirectCliInvocation(["runs", "extra"]), null);
    assert.equal(parseDirectCliInvocation(["version", "extra"]), null);
    const parsedEq = parseDirectCliInvocation(["web development", "Madrid", "--max-results=40", "--country=ES", "--lang=es", "--categories=dental,bar"]);
    assert.equal(parsedEq?.maxResults, 40);
    assert.equal(parsedEq?.countryCode, "ES");
    assert.equal(parsedEq?.reportLanguage, "es");
    assert.deepEqual(parsedEq?.categories, ["dental", "bar"]);
    assert.throws(() => parseDirectCliInvocation(["web development", "Madrid", "--quick", "--deep"]));

    // Contact window honesty: verified ONLY when mzm-02 status === 'ok'
    const biz = {
      business_id: "bzm_0004",
      name: "Bodega Marejada Azul",
      primary_category: "bar",
      opening_hours: { raw: "Mo-Th 10:00-22:00" },
      business_status: "OPERATIONAL",
      sources: ["tier3_osm_overpass_public"],
      data_confidence: 0.7,
    };
    const verifiedWin = deriveContactWindow(
      biz,
      { business_id: "bzm_0004", status: "ok", score: 80, confidence: 0.9, signals: {}, gaps: [], evidence: [] },
      "en"
    );
    assert.equal(verifiedWin.verified, true);
    const partialWin = deriveContactWindow(
      biz,
      { business_id: "bzm_0004", status: "partial", score: 69, confidence: 0.5, signals: {}, gaps: [], evidence: [] },
      "en"
    );
    assert.equal(partialWin.verified, false);
    assert.ok(partialWin.source_note.toLowerCase().includes("heuristic"));

    const unavailWin = deriveContactWindow(
      { ...biz, opening_hours: undefined },
      { business_id: "bzm_0004", status: "unavailable", score: null, confidence: 0.2, signals: {}, gaps: [], evidence: [] },
      "es"
    );
    assert.equal(unavailWin.verified, false);
    assert.ok(unavailWin.source_note.toLowerCase().includes("heurística"));

    // XSS, href scheme, and Mermaid label sanitization
    assert.equal(escapeHtml('<script>alert("x")</script>'), "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    assert.equal(sanitizeHref("javascript:alert(1)"), null);
    assert.equal(sanitizeHref("data:text/html,<script>"), null);
    assert.equal(sanitizeHref("https://example.org/"), "https://example.org/");
    assert.equal(sanitizeHref("tel:+34900000000"), "tel:+34900000000");
    assert.equal(sanitizeHref("tel:+34900\nfoo"), null);
    assert.equal(sanitizeHref("mailto:info@clinic.es"), "mailto:info@clinic.es");
    assert.equal(sanitizeHref('mailto:bad"onclick=1'), null);

    // 12-hour AM/PM with en-dash (Google Places weekdayDescriptions) parses as verified
    const ampmWin = deriveContactWindow(
      { ...biz, primary_category: "dental_clinic", opening_hours: { weekdayDescriptions: ["Monday: 9:00 AM – 6:00 PM"] } },
      { business_id: "bzm_0004", status: "ok", score: 85, confidence: 0.9, signals: {}, gaps: [], evidence: [] },
      "en"
    );
    assert.equal(ampmWin.verified, true);
    assert.ok(ampmWin.label.includes("10:00-11:30"));
    assert.ok(!sanitizeMermaidLabel('Bad "node" [x]\n<script>;|').includes('"'));
    assert.ok(!sanitizeMermaidLabel('Bad "node" [x]\n<script>;|').includes("\n"));
    assert.ok(!sanitizeMermaidLabel('Bad "node" [x]\n<script>;|').includes("["));
  });

  it("never ranks paid_ads #1 without verified healthy website and reputation even for a Google Ads niche", () => {
    const biz = {
      business_id: "bzm_paid_guard",
      name: "Test Bistro",
      primary_category: "restaurant",
      business_status: "OPERATIONAL",
      sources: ["test"],
      data_confidence: 0.9,
    };
    // Case 1: web is unavailable, gbp/seo/rep/paid are ok (no active ads), niche = "Google Ads"
    const env1 = scoreAndPackageOffers(
      "es-test",
      "deep",
      [biz],
      {
        gbp: [{ business_id: biz.business_id, status: "ok", score: 85, confidence: 0.9, signals: {}, gaps: [], evidence: [] }],
        web: [{ business_id: biz.business_id, status: "unavailable", score: null, confidence: 0.1, signals: {}, gaps: [], evidence: [] }],
        seo: [{ business_id: biz.business_id, status: "ok", score: 80, confidence: 0.9, signals: {}, gaps: [], evidence: [] }],
        reputation: [{ business_id: biz.business_id, status: "ok", score: 82, confidence: 0.9, signals: { google_rating: 4.6, google_review_count: 50 }, gaps: [], evidence: [] }],
        paid: [{ business_id: biz.business_id, status: "ok", score: 40, confidence: 0.8, signals: { has_active_ads: false }, gaps: [], evidence: [] }],
      },
      { niche: "Google Ads" }
    );
    assert.notEqual(env1.records[0].primary_service_id, "paid_ads");

    // Case 2: web is healthy (80), reputation is unavailable, niche = "Google Ads"
    const env2 = scoreAndPackageOffers(
      "es-test",
      "deep",
      [biz],
      {
        gbp: [{ business_id: biz.business_id, status: "ok", score: 85, confidence: 0.9, signals: {}, gaps: [], evidence: [] }],
        web: [{ business_id: biz.business_id, status: "ok", score: 80, confidence: 0.9, signals: { has_own_domain: true }, gaps: [], evidence: [] }],
        seo: [{ business_id: biz.business_id, status: "ok", score: 80, confidence: 0.9, signals: {}, gaps: [], evidence: [] }],
        reputation: [{ business_id: biz.business_id, status: "unavailable", score: null, confidence: 0.1, signals: {}, gaps: [], evidence: [] }],
        paid: [{ business_id: biz.business_id, status: "ok", score: 40, confidence: 0.8, signals: { has_active_ads: false }, gaps: [], evidence: [] }],
      },
      { niche: "Google Ads" }
    );
    assert.notEqual(env2.records[0].primary_service_id, "paid_ads");

    // Case 3: both web (80) and reputation (82) are verified healthy -> paid_ads IS allowed #1
    const env3 = scoreAndPackageOffers(
      "es-test",
      "deep",
      [biz],
      {
        gbp: [{ business_id: biz.business_id, status: "ok", score: 85, confidence: 0.9, signals: {}, gaps: [], evidence: [] }],
        web: [{ business_id: biz.business_id, status: "ok", score: 80, confidence: 0.9, signals: { has_own_domain: true }, gaps: [], evidence: [] }],
        seo: [{ business_id: biz.business_id, status: "ok", score: 80, confidence: 0.9, signals: {}, gaps: [], evidence: [] }],
        reputation: [{ business_id: biz.business_id, status: "ok", score: 82, confidence: 0.9, signals: { google_rating: 4.6, google_review_count: 50 }, gaps: [], evidence: [] }],
        paid: [{ business_id: biz.business_id, status: "ok", score: 40, confidence: 0.8, signals: { has_active_ads: false }, gaps: [], evidence: [] }],
      },
      { niche: "Google Ads" }
    );
    assert.equal(env3.records[0].primary_service_id, "paid_ads");
  });

  it("CLI binary handles --help on stdout, version, runs JSON listing, and rejects unknown flags", async () => {
    const execFileAsync = promisify(execFile);
    const cliEntry = path.resolve("dist/src/index.js");

    const helpRes = await execFileAsync(process.execPath, [cliEntry, "--help"]);
    assert.ok(helpRes.stdout.includes("MZM (Money Zone Maker)"));
    assert.ok(helpRes.stdout.includes("mzm runs"));

    const verRes = await execFileAsync(process.execPath, [cliEntry, "version"]);
    assert.match(verRes.stdout.trim(), /^\d+\.\d+\.\d+$/);

    const tmpOut = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-cli-runs-"));
    try {
      const runsRes = await execFileAsync(process.execPath, [cliEntry, "runs"], {
        env: { ...process.env, MZM_OUTPUT_DIR: tmpOut },
      });
      const parsed = JSON.parse(runsRes.stdout) as { count: number; runs: unknown[] };
      assert.equal(parsed.count, 0);
      assert.deepEqual(parsed.runs, []);
    } finally {
      await fs.rm(tmpOut, { recursive: true, force: true });
    }

    await assert.rejects(
      () => execFileAsync(process.execPath, [cliEntry, "--bogus-flag"]),
      (err: unknown) => (err as { code?: number }).code === 1
    );

    const tmpSkills = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-install-skills-"));
    try {
      await execFileAsync(process.execPath, [
        cliEntry,
        "install-skills",
        "--skill=mzm-orchestrator",
        `--target=${tmpSkills}`,
      ]);
      const installedMd = await fs.readFile(path.join(tmpSkills, "mzm-orchestrator", "SKILL.md"), "utf-8");
      assert.ok(installedMd.includes("mzm-orchestrator"));
    } finally {
      await fs.rm(tmpSkills, { recursive: true, force: true });
    }

    await assert.rejects(
      () => execFileAsync(process.execPath, [cliEntry, "install-skills", "--claude", "--cursor"]),
      (err: unknown) => (err as { code?: number }).code === 1
    );
  });

  it("Streamable HTTP MCP server serves /health, rejects unknown routes and invalid sessions, and shuts down cleanly", async () => {
    const cliEntry = path.resolve("dist/src/index.js");
    // Reserve an ephemeral free TCP port on 127.0.0.1
    const port = await new Promise<number>((resolve, reject) => {
      const srv = net.createServer();
      srv.once("error", reject);
      srv.listen(0, "127.0.0.1", () => {
        const addr = srv.address();
        const p = typeof addr === "object" && addr ? addr.port : 0;
        srv.close(() => resolve(p));
      });
    });

    const child = spawn(process.execPath, [cliEntry, "serve", "--http", "--host", "127.0.0.1", "--port", String(port)], {
      stdio: ["ignore", "pipe", "pipe"],
    });

    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("HTTP MCP server did not start in time")), 8000);
        child.stderr.on("data", (chunk: Buffer) => {
          if (chunk.toString("utf-8").includes("listening at")) {
            clearTimeout(timeout);
            resolve();
          }
        });
        child.once("exit", (code) => {
          clearTimeout(timeout);
          reject(new Error(`HTTP MCP server exited prematurely with code ${code}`));
        });
      });

      const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
      assert.equal(healthRes.status, 200);
      const healthBody = (await healthRes.json()) as { status: string; server: string; sessions: number };
      assert.equal(healthBody.status, "ok");
      assert.equal(healthBody.server, "mzm-mcp");
      assert.equal(healthBody.sessions, 0);

      const notFoundRes = await fetch(`http://127.0.0.1:${port}/unknown`);
      assert.equal(notFoundRes.status, 404);

      const badSessionRes = await fetch(`http://127.0.0.1:${port}/mcp`, { method: "GET" });
      assert.equal(badSessionRes.status, 400);
    } finally {
      child.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          child.kill("SIGKILL");
          resolve();
        }, 4000);
        child.once("exit", () => {
          clearTimeout(t);
          resolve();
        });
      });
    }
  });

  it("preserves MZM-10 webUsable honesty, MZM-11 single-scored-peer honesty, and listRuns symlink isolation", async () => {
    const bizA = {
      business_id: "bzm_h1",
      name: "Clinica Norte",
      primary_category: "dental_clinic",
      whatsapp_url: "https://wa.me/34600000001",
      business_status: "OPERATIONAL",
      sources: ["test"],
      data_confidence: 0.9,
    };
    const bizB = {
      business_id: "bzm_h2",
      name: "Clinica Sur",
      primary_category: "dental_clinic",
      business_status: "OPERATIONAL",
      sources: ["test"],
      data_confidence: 0.5,
    };

    // MZM-10: blocked website must NOT emit manual_booking_only / no_whatsapp_faq_bot or claim false
    const autoRecs = analyzeAutomationBatch([bizA], {
      gbp: [{ business_id: bizA.business_id, status: "partial", score: 70, confidence: 0.6, signals: {}, gaps: [], evidence: [] }],
      web: [{ business_id: bizA.business_id, status: "blocked", score: null, confidence: 0.3, signals: {}, gaps: [], evidence: [] }],
    });
    assert.equal(autoRecs[0].status, "partial");
    assert.equal(autoRecs[0].signals.has_booking_automation, null);
    assert.equal(autoRecs[0].signals.has_chat_or_crm, null);
    assert.ok(!autoRecs[0].gaps.some((g) => g.gap_id === "manual_booking_only" || g.gap_id === "no_whatsapp_faq_bot"));

    // MZM-11: 2 peers in category, only 1 scored -> standingScore must be null (unavailable, confidence 0.25)
    const bench = benchmarkZone([bizA, bizB], {
      gbp: [
        { business_id: bizA.business_id, status: "ok", score: 80, confidence: 0.9, signals: {}, gaps: [], evidence: [] },
        { business_id: bizB.business_id, status: "unavailable", score: null, confidence: 0.2, signals: {}, gaps: [], evidence: [] },
      ],
    });
    assert.equal(bench.records[0].status, "unavailable");
    assert.equal(bench.records[0].score, null);
    assert.equal(bench.records[0].confidence, 0.25);

    // listRuns: symlinked zone directory pointing outside outputDir must be skipped
    const tmpOut = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-listruns-out-"));
    const tmpExt = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-listruns-ext-"));
    try {
      await fs.mkdir(path.join(tmpExt, "2026-12-24"), { recursive: true });
      await fs.symlink(tmpExt, path.join(tmpOut, "es-symlinked-zone"), "junction");
      const runs = await listRuns(tmpOut);
      assert.equal(runs.length, 0);
    } finally {
      await fs.rm(tmpOut, { recursive: true, force: true });
      await fs.rm(tmpExt, { recursive: true, force: true });
    }
  });
});
