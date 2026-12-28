export type RunMode = "deep" | "quick";

export type AuditStatus =
  | "ok"
  | "partial"
  | "not_found"
  | "blocked"
  | "unavailable"
  | "error";

export type GapSeverity = "critical" | "high" | "medium" | "low";

export type PriorityTier = "A" | "B" | "C" | "unscorable";

export type NicheType = "tech" | "non_tech" | "general";

export type ReportLanguage = "en" | "es";

export interface ContactWindow {
  label: string;
  verified: boolean;
  source_note: string;
  hours_raw?: string | null;
}

export type ServiceId =
  | "gbp_local_seo"
  | "lead_web_conversion"
  | "reputation_reviews"
  | "paid_ads"
  | "social_content"
  | "ai_whatsapp_automation";

export interface GapItem {
  gap_id: string;
  severity: GapSeverity;
  summary: string;
  evidence_ref?: string;
}

export interface EvidenceItem {
  evidence_id: string;
  source: string;
  url?: string;
  observed_at: string;
  note?: string;
}

export interface AuditRecord {
  business_id: string;
  status: AuditStatus;
  score: number | null;
  confidence: number;
  signals: Record<string, unknown>;
  gaps: GapItem[];
  evidence: EvidenceItem[];
  notes?: string;
}

export interface AuditSummary {
  total_businesses: number;
  ok: number;
  partial: number;
  not_found: number;
  blocked: number;
  unavailable: number;
  error: number;
  warnings: string[];
  [key: string]: unknown;
}

export interface AuditEnvelope {
  module_id: string;
  schema_version: string;
  zone_id: string;
  run_mode: RunMode;
  captured_at: string;
  records: AuditRecord[];
  summary: AuditSummary;
}

export interface BusinessBase {
  business_id: string;
  place_id?: string | null;
  name: string;
  primary_category: string;
  secondary_categories?: string[];
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  phone_e164?: string | null;
  /** Further numbers listed by the source, in E.164. */
  other_phones?: string[];
  public_email?: string | null;
  website_url?: string | null;
  maps_url?: string | null;
  maps_url_is_synthetic?: boolean;
  whatsapp_url?: string | null;
  website_has_utm_raw?: boolean | null;
  social_links_raw?: Record<string, string>;
  opening_hours?: Record<string, unknown>;
  price_level?: number | string | null;
  rating_raw?: number | null;
  review_count_raw?: number | null;
  business_status: string;
  is_chain_suspected?: boolean;
  sources: string[];
  data_confidence: number;
}

export interface BusinessesBaseEnvelope {
  module_id: "mzm-01-maps-zone-discovery";
  schema_version: string;
  zone_id: string;
  run_mode: RunMode;
  country_code: string;
  locale: string;
  captured_at: string;
  businesses: BusinessBase[];
  summary: {
    raw_count: number;
    deduped_count: number;
    discarded_count: number;
    grid_cells_planned?: number;
    grid_cells_completed?: number;
    coverage_pct?: number;
    /** The source answered and has nothing. */
    empty_categories?: string[];
    /** No source could be asked: there may well be businesses. */
    failed_categories?: string[];
    /** Found only by the fallback search, which lists fewer. */
    fallback_categories?: string[];
    warnings?: string[];
  };
}

export interface GridQuery {
  cell_id: string;
  category: string;
  query: string;
  lat: number;
  lng: number;
  radius_m: number;
}

export interface SearchPlan {
  zone_id: string;
  zone_query: string;
  country_code: string;
  locale: string;
  run_mode: RunMode;
  granularity: "neighborhood" | "city" | "region" | "country";
  bounding_box: {
    ne: [number, number];
    sw: [number, number];
  };
  center: [number, number];
  categories: string[];
  category_synonyms: Record<string, string[]>;
  grid_queries: GridQuery[];
  excluded_terms: string[];
  niche?: string | null;
  niche_type?: NicheType;
  geocode_source: string;
  created_at: string;
}

/** Where the missing website field was observed. Absence there is a lead to check, not a fact. */
export type WebsiteListingSource = "openstreetmap" | "google_profile" | "source_listing";

/** no_website_listed is unverified; the other two were observed when the listed website was opened. */
export type VerifyFirstReason = "no_website_listed" | "placeholder_website" | "domain_not_found" | "website_error";

/** Set on unscorable, operational records with a website lead to check by hand. Never implies a score. */
export interface VerifyFirst {
  reason: VerifyFirstReason;
  /** Where the reason was observed: the listing, the website itself, or DNS. */
  source: WebsiteListingSource | "website_audit" | "dns_lookup";
  next_step: string;
  check_url: string;
  /** Latest copy of the listed website in the Internet Archive, when there is one. */
  archived_copy?: { date: string; url: string };
}

export type GoldMineCheckId =
  | "strong_score"
  | "confirmed_problem"
  | "fits_offer"
  | "invests"
  | "reachable"
  | "independent";

export interface GoldMineCheck {
  id: GoldMineCheckId;
  /** "unknown" means the run has no evidence either way. It never counts as a yes. */
  result: "yes" | "no" | "unknown";
  evidence: string;
}

/** Set on scored records. A Gold Mine passes every check; it is a reason to call first, not a promise of a sale. */
export interface GoldMine {
  is_gold_mine: boolean;
  checks: GoldMineCheck[];
  risks: string[];
}

/** What to say, ask and avoid. Set on the leads that get a playbook. */
export interface CallSheet {
  goal: string;
  first_contact: { channel: "phone" | "whatsapp" | "visit" | "email" | "find"; note: string };
  check_before: string;
  gatekeeper: string;
  opener: string;
  questions: string[];
  sell_yourself: string;
  ask: string;
  objections: Array<{ they_say: string; you_say: string }>;
  email: { subject: string; body: string; before_sending: string };
  avoid: string[];
  /** False when no problem was observed, so the opener asks instead of stating one. */
  based_on_finding: boolean;
}

export interface OpportunityRecord {
  business_id: string;
  name: string;
  primary_category: string;
  status: AuditStatus;
  opportunity_score: number | null;
  priority_tier: PriorityTier;
  digital_maturity_score: number | null;
  buying_signal_score: number | null;
  data_confidence: number;
  primary_bottleneck: string;
  primary_service_id: ServiceId | null;
  primary_service_name: string | null;
  secondary_service_ids: ServiceId[];
  quick_win: string;
  estimated_impact: "high" | "medium" | "low";
  outreach_angle: string;
  contact_window?: ContactWindow;
  attack_diagram_mermaid?: string;
  evidence_gaps_summary: string[];
  limitations: string[];
  verify_first?: VerifyFirst;
  gold_mine?: GoldMine;
  call_sheet?: CallSheet;
  /** The contact log says this business asked not to be contacted. */
  do_not_contact?: true;
  /** Page to show the owner, relative to the run folder. Only when the audit saw something to improve. */
  gift_page?: string;
}

export interface UpcomingHoliday {
  date: string;
  name: string;
  local_name: string;
  /** False when the source lists it by region: it may apply in some or in all. */
  nationwide: boolean;
}

export interface OpportunitiesEnvelope {
  module_id: "mzm-12-diagnosis-offer-scoring";
  schema_version: string;
  zone_id: string;
  run_mode: RunMode;
  report_language: ReportLanguage;
  niche?: string | null;
  niche_type?: NicheType;
  captured_at: string;
  records: OpportunityRecord[];
  /** Next 30 days. Absent when it was not checked or the country is not covered. */
  upcoming_holidays?: UpcomingHoliday[];
  summary: {
    total_businesses: number;
    tier_a: number;
    tier_b: number;
    tier_c: number;
    unscorable: number;
    /** Subset of unscorable that carries verify_first. Absent in older runs. */
    verify_first?: number;
    /** Absent in older runs. */
    gold_mines?: number;
    top_service_demands: Record<string, number>;
    warnings: string[];
  };
}

export interface RunManifest {
  zone_id: string;
  zone_query: string;
  country_code: string;
  locale: string;
  run_mode: RunMode;
  report_language: ReportLanguage;
  niche?: string | null;
  niche_type?: NicheType;
  categories: string[];
  date: string;
  created_at: string;
  connector_tiers: Record<string, string>;
}

export const MODULE_FILENAMES = {
  "mzm-02-gbp-audit": "gbp_audit.json",
  "mzm-03-web-conversion-audit": "web_audit.json",
  "mzm-04-local-seo-audit": "seo_local_audit.json",
  "mzm-05-reputation-reviews": "reputation_audit.json",
  "mzm-06-social-presence": "social_audit.json",
  "mzm-07-visual-content-audit": "visual_audit.json",
  "mzm-08-paid-media-detection": "paid_media_audit.json",
  "mzm-09-lead-funnel-followup": "funnel_audit.json",
  "mzm-10-ai-automation-opportunities": "automation_audit.json",
  "mzm-11-zone-competitive-benchmark": "competitor_benchmark.json",
} as const;

export type AuditModuleId = keyof typeof MODULE_FILENAMES;

export const EXPECTED_SKILLS = [
  "mzm-orchestrator",
  "mzm-01-maps-zone-discovery",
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
  "mzm-12-diagnosis-offer-scoring",
] as const;

export const SERVICE_NAMES_EN: Record<ServiceId, string> = {
  gbp_local_seo: "Google Maps & Local SEO Optimization",
  lead_web_conversion: "Lead-Capture Website Build or Upgrade",
  reputation_reviews: "Reputation & Review Generation",
  paid_ads: "Paid Media Campaigns (Google Ads / Meta Ads)",
  social_content: "Visual Content & Social Media Management",
  ai_whatsapp_automation: "Workflow Automation, AI Agents & WhatsApp",
};

/** Runtime-only localized labels used solely when user explicitly writes in Spanish. */
export const SERVICE_NAMES_BY_LANG: Record<ReportLanguage, Record<ServiceId, string>> = {
  en: SERVICE_NAMES_EN,
  es: {
    gbp_local_seo: "Optimización de Google Maps y SEO Local",
    lead_web_conversion: "Creación o Mejora de Web con Captura de Leads",
    reputation_reviews: "Gestión de Reseñas y Reputación",
    paid_ads: "Campañas de Publicidad Digital (Google Ads / Meta Ads)",
    social_content: "Contenido Visual y Gestión de Redes Sociales",
    ai_whatsapp_automation: "Automatización, Agentes IA y WhatsApp",
  },
};
