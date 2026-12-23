import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { RunMode } from "./types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Resolve repository / package root by walking up until package.json is found.
 */
function resolveRepoRoot(): string {
  let cursor = __dirname;
  for (let i = 0; i < 6; i++) {
    if (
      fs.existsSync(path.join(cursor, "package.json")) &&
      fs.existsSync(path.join(cursor, "skills"))
    ) {
      return cursor;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return path.resolve(__dirname, "../..");
}

export const REPO_ROOT = resolveRepoRoot();
export const SKILLS_ROOT = path.join(REPO_ROOT, "skills");
export const SCRIPTS_ROOT = path.join(SKILLS_ROOT, "mzm-orchestrator", "scripts");

export interface MzmEnvConfig {
  outputDir: string;
  defaultMode: RunMode;
  reportLanguage: "es";
  includeClosed: boolean;
  httpTimeoutMs: number;
  concurrency: number;
  userAgent: string;
  maxGridCellsDeep: number;
  maxGridCellsQuick: number;
  connectors: {
    googlePlacesKey: string | null;
    googlePagespeedKey: string | null;
    metaAdLibraryToken: string | null;
    serpApiKey: string | null;
    apifyToken: string | null;
    dataForSeoAuth: string | null;
  };
}

function nonEmpty(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function loadConfig(): MzmEnvConfig {
  const outputRaw = nonEmpty(process.env.MZM_OUTPUT_DIR) ?? path.join(process.cwd(), "runs");
  const modeRaw = (nonEmpty(process.env.MZM_DEFAULT_MODE) ?? "deep").toLowerCase();
  const timeoutRaw = Number(process.env.MZM_HTTP_TIMEOUT_MS ?? "12000");
  const concurrencyRaw = Number(process.env.MZM_CONCURRENCY ?? "5");
  const maxDeepRaw = Number(process.env.MZM_MAX_CELLS_DEEP ?? "16");
  const maxQuickRaw = Number(process.env.MZM_MAX_CELLS_QUICK ?? "3");

  return {
    outputDir: path.resolve(outputRaw),
    defaultMode: modeRaw === "quick" ? "quick" : "deep",
    reportLanguage: "es",
    includeClosed: (process.env.MZM_INCLUDE_CLOSED ?? "false").toLowerCase() === "true",
    httpTimeoutMs:
      Number.isFinite(timeoutRaw) && timeoutRaw >= 2000 && timeoutRaw <= 120_000
        ? Math.floor(timeoutRaw)
        : timeoutRaw > 120_000
          ? 120_000
          : 12_000,
    concurrency:
      Number.isFinite(concurrencyRaw) && concurrencyRaw >= 1 && concurrencyRaw <= 16
        ? Math.floor(concurrencyRaw)
        : 5,
    userAgent:
      nonEmpty(process.env.MZM_USER_AGENT) ??
      "MZM-Auditor/1.0 (+https://github.com/Bobbydelhi/MZM; public business audit)",
    maxGridCellsDeep:
      Number.isFinite(maxDeepRaw) && maxDeepRaw >= 1 && maxDeepRaw <= 64
        ? Math.floor(maxDeepRaw)
        : 16,
    maxGridCellsQuick:
      Number.isFinite(maxQuickRaw) && maxQuickRaw >= 1 && maxQuickRaw <= 10
        ? Math.floor(maxQuickRaw)
        : 3,
    connectors: {
      googlePlacesKey: nonEmpty(process.env.GOOGLE_PLACES_API_KEY),
      googlePagespeedKey:
        nonEmpty(process.env.GOOGLE_PAGESPEED_API_KEY) ??
        nonEmpty(process.env.GOOGLE_PLACES_API_KEY),
      metaAdLibraryToken: nonEmpty(process.env.META_AD_LIBRARY_TOKEN),
      serpApiKey: nonEmpty(process.env.SERPAPI_API_KEY),
      apifyToken: nonEmpty(process.env.APIFY_TOKEN),
      dataForSeoAuth: nonEmpty(process.env.DATAFORSEO_AUTH),
    },
  };
}

export interface ConnectorSummary {
  tier1: Record<string, boolean>;
  tier2: Record<string, boolean>;
  tier3: Record<string, boolean>;
  reserved_not_yet_wired: Record<string, boolean>;
  effectiveDiscoveryTier: string;
  effectivePagespeedTier: string;
  effectiveAdsTier: string;
  note_es: string;
}

export function describeConnectors(config: MzmEnvConfig): ConnectorSummary {
  const tier1 = {
    google_places_api: Boolean(config.connectors.googlePlacesKey),
    google_pagespeed_api: Boolean(config.connectors.googlePagespeedKey),
    meta_ad_library_api: Boolean(config.connectors.metaAdLibraryToken),
  };
  const tier2 = {
    serpapi: Boolean(config.connectors.serpApiKey),
  };
  const reservedNotYetWired = {
    apify_token_present: Boolean(config.connectors.apifyToken),
    dataforseo_auth_present: Boolean(config.connectors.dataForSeoAuth),
  };
  const tier3 = {
    osm_nominatim_geocoder: true,
    osm_overpass_places: true,
    public_http_html_auditor: true,
    ad_pixel_scanner: true,
  };

  // Report ONLY tiers actually wired into runtime discovery/audit code
  const effectiveDiscoveryTier = tier1.google_places_api
    ? "tier1_google_places_api"
    : tier2.serpapi
      ? "tier2_serpapi_google_maps"
      : "tier3_osm_overpass_public";

  const effectivePagespeedTier = tier1.google_pagespeed_api
    ? "tier1_google_pagespeed_api"
    : "tier3_html_speed_heuristic";

  const effectiveAdsTier = tier1.meta_ad_library_api
    ? "tier1_meta_ad_library_api"
    : tier2.serpapi
      ? "tier2_serpapi_ads"
      : "tier3_website_pixel_scanner";

  const hasActivePaidConnector =
    tier1.google_places_api || tier1.meta_ad_library_api || tier2.serpapi;

  return {
    tier1,
    tier2,
    tier3,
    reserved_not_yet_wired: reservedNotYetWired,
    effectiveDiscoveryTier,
    effectivePagespeedTier,
    effectiveAdsTier,
    note_es: hasActivePaidConnector
      ? "Conectores API activos detectados; los módulos sin clave usan fallback público automáticamente."
      : "Sin API keys activas implementadas: MZM opera en modo tool-agnostic completo usando OpenStreetMap (Nominatim/Overpass) + crawler HTML/UX/píxeles público.",
  };
}
