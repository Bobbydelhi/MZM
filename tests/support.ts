import { mock } from "node:test";
import type { MzmEnvConfig } from "../src/config.js";
import type { AuditRecord, BusinessBase } from "../src/types.js";

/** Public IP literal: passes the SSRF guard without any DNS lookup. */
export const PUBLIC_ORIGIN = "https://93.184.215.14";

export function testConfig(connectors: Partial<MzmEnvConfig["connectors"]> = {}): MzmEnvConfig {
  return {
    outputDir: "runs",
    defaultMode: "quick",
    reportLanguage: "en",
    includeClosed: false,
    httpTimeoutMs: 2000,
    concurrency: 2,
    userAgent: "mzm-tests",
    overpassUrl: null,
    freeApis: false,
    maxGridCellsDeep: 4,
    maxGridCellsQuick: 1,
    connectors: {
      googlePlacesKey: null,
      googlePagespeedKey: null,
      metaAdLibraryToken: null,
      serpApiKey: null,
      apifyToken: null,
      dataForSeoAuth: null,
      ...connectors,
    },
  };
}

export function business(overrides: Partial<BusinessBase> = {}): BusinessBase {
  return {
    business_id: "bzm_0001",
    name: "Bar Central",
    primary_category: "bar",
    business_status: "OPERATIONAL",
    sources: ["test"],
    data_confidence: 0.9,
    ...overrides,
  };
}

export function auditRecord(overrides: Partial<AuditRecord> = {}): AuditRecord {
  return {
    business_id: "bzm_0001",
    status: "ok",
    score: 70,
    confidence: 0.8,
    signals: {},
    gaps: [],
    evidence: [],
    ...overrides,
  };
}

/** Replace global fetch with an offline handler; returns the list of requested URLs. */
export function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>): string[] {
  const calls: string[] = [];
  mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push(url);
    return handler(url, init);
  });
  return calls;
}
