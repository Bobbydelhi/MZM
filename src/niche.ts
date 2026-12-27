import type { NicheType, ServiceId } from "./types.js";

export interface NicheProfile {
  niche: string | null;
  niche_type: NicheType;
  localized_categories: Record<string, string[]>;
  preferred_service_ids: ServiceId[];
  offer_label: string;
  is_nfc_or_reviews: boolean;
  is_visual_or_social: boolean;
  is_ads_or_marketing: boolean;
  is_consulting_or_ops: boolean;
  is_web_or_app: boolean;
  is_automation_or_ai: boolean;
}

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const TECH_RE =
  /\b(web|website|websites|landing|app|apps|mobile app|movil|saas|software|ai|ia|artificial intelligence|inteligencia artificial|agent|agents|agente|agentes|automation|automations|automatizacion|automatizaciones|chatbots?|bots?|crm|erp|api|ecommerce|e-commerce|tienda online|shopify|wordpress|react|next|node|development|desarrollo|programacion|no-?code|low-?code|dashboard|scrape|data)\b/;

const NON_TECH_RE =
  /\b(nfc|review card|review cards|tarjetas?|resenas?|reviews?|qr|stand|stands|placa|plaque|sticker|impresion|print|signage|rotulacion|vinilo|merch|packaging|marketing|local marketing|social|redes|community|ugc|photo|foto|fotografia|video|audiovisual|reel|reels|drone|branding|diseno|design|ads|paid media|publicidad|ppc|meta ads|google ads|google maps|gbp|local seo|seo local|consulting|consultoria|asesoria|coaching|training|formacion|event|evento|eventos|cleaning|limpieza|maintenance|mantenimiento|in-person|presencial|offline|comercial|commercial|equipamiento|equipment)\b/;

const NFC_RE = /\b(nfc|review card|review cards|tarjeta|tarjetas|resena|resenas|reviews?|qr|placa|stand|reputacion|reputation)\b/;
const VISUAL_RE = /\b(photo|foto|fotografia|video|audiovisual|reel|reels|drone|social|redes|ugc|content|contenido|branding)\b/;
// "Design" alone is visual work, but "web design" / "app design" sells a website or an app
const DESIGN_RE = /\b(diseno|design)\b/;
const ADS_RE = /\b(ads|paid|publicidad|ppc|meta ads|google ads|marketing|local marketing|seo local|local seo|google maps|gbp)\b/;
const CONSULT_RE = /\b(consult|consulting|consultancy|consultorias?|asesorias?|coaching|training|formacion|ops|operativ[oa]s?|audits?|auditorias?|presencial|in-person|event|evento|cleaning|limpieza|signage|rotulacion|print|impresion)\b/;
const WEB_RE = /\b(web|websites?|landing|ecommerce|e-commerce|tienda online|shopify|wordpress|app|apps|software|saas|desarrollo|development|dashboard)\b/;
const AUTO_RE = /\b(ai|ia|agent|agents|agente|agentes|automations?|automatizacion|automatizaciones|chatbots?|bots?|crm|erp|no-?code|workflow)\b/;

/**
 * Classify a quoted user niche into tech vs non_tech vs general and derive
 * target local business categories + preferred service alignment.
 */
export function classifyNiche(rawNiche: string | undefined | null): NicheProfile {
  const cleaned = typeof rawNiche === "string" ? rawNiche.trim() : "";
  if (!cleaned) {
    return {
      niche: null,
      niche_type: "general",
      localized_categories: {
        en: ["dental clinic", "physiotherapy", "beauty salon", "auto repair", "restaurant", "lawyer"],
        es: ["clínica dental", "fisioterapia", "estética", "taller mecánico", "restaurante", "abogado"],
      },
      preferred_service_ids: [],
      offer_label: "Highest-impact bottleneck service",
      is_nfc_or_reviews: false,
      is_visual_or_social: false,
      is_ads_or_marketing: false,
      is_consulting_or_ops: false,
      is_web_or_app: false,
      is_automation_or_ai: false,
    };
  }

  const norm = normalize(cleaned);
  const isNfc = NFC_RE.test(norm);
  const isWeb = WEB_RE.test(norm);
  const isVisual = VISUAL_RE.test(norm) || (DESIGN_RE.test(norm) && !isWeb);
  const isAds = ADS_RE.test(norm);
  const isConsult = CONSULT_RE.test(norm);
  const isAuto = AUTO_RE.test(norm);

  const hasTech = TECH_RE.test(norm);
  const hasNonTech = NON_TECH_RE.test(norm);

  // Explicit physical/review/marketing terms win when mixed (e.g. "NFC review cards" or "local marketing")
  let nicheType: NicheType = "general";
  if (isNfc || (hasNonTech && !isWeb && !isAuto)) {
    nicheType = "non_tech";
  } else if (hasTech) {
    nicheType = "tech";
  } else if (hasNonTech) {
    nicheType = "non_tech";
  } else {
    // Unknown custom commercial offers default to non_tech commercial multi-tool framing
    nicheType = "non_tech";
  }

  let catsEs: string[] = ["clínica dental", "fisioterapia", "estética", "taller mecánico", "restaurante", "abogado"];
  let catsEn: string[] = ["dental clinic", "physiotherapy", "beauty salon", "auto repair", "restaurant", "lawyer"];
  const preferredServices: ServiceId[] = [];

  if (isNfc) {
    catsEs = ["restaurante", "cafetería", "bar", "peluquería", "clínica dental", "estética"];
    catsEn = ["restaurant", "coffee shop", "bar", "beauty salon", "dental clinic", "auto repair"];
    preferredServices.push("reputation_reviews", "gbp_local_seo");
  } else if (isVisual) {
    catsEs = ["restaurante", "cafetería", "estética", "peluquería", "hotel", "gimnasio"];
    catsEn = ["restaurant", "coffee shop", "beauty salon", "hotel", "gym", "bar"];
    preferredServices.push("social_content", "gbp_local_seo");
  } else if (isAds) {
    catsEs = ["clínica dental", "fisioterapia", "estética", "abogado", "taller mecánico", "reformas"];
    catsEn = ["dental clinic", "physiotherapy", "beauty salon", "lawyer", "auto repair", "real estate"];
    preferredServices.push("gbp_local_seo", "paid_ads", "reputation_reviews");
  } else if (isAuto) {
    catsEs = ["clínica dental", "fisioterapia", "estética", "taller mecánico", "inmobiliaria", "abogado"];
    catsEn = ["dental clinic", "physiotherapy", "beauty salon", "auto repair", "real estate", "lawyer"];
    preferredServices.push("ai_whatsapp_automation", "lead_web_conversion");
  } else if (isWeb) {
    catsEs = ["clínica dental", "fisioterapia", "restaurante", "abogado", "taller mecánico", "reformas"];
    catsEn = ["dental clinic", "physiotherapy", "restaurant", "lawyer", "auto repair", "beauty salon"];
    preferredServices.push("lead_web_conversion", "gbp_local_seo");
  } else if (isConsult) {
    catsEs = ["restaurante", "clínica dental", "hotel", "taller mecánico", "inmobiliaria", "gimnasio"];
    catsEn = ["restaurant", "dental clinic", "hotel", "auto repair", "real estate", "gym"];
    preferredServices.push("reputation_reviews", "gbp_local_seo", "ai_whatsapp_automation");
  } else {
    preferredServices.push("gbp_local_seo", "reputation_reviews", "lead_web_conversion");
  }

  return {
    niche: cleaned,
    niche_type: nicheType,
    localized_categories: {
      en: catsEn,
      es: catsEs,
    },
    preferred_service_ids: preferredServices,
    offer_label: cleaned,
    is_nfc_or_reviews: isNfc,
    is_visual_or_social: isVisual,
    is_ads_or_marketing: isAds,
    is_consulting_or_ops: isConsult,
    is_web_or_app: isWeb,
    is_automation_or_ai: isAuto,
  };
}

const SPANISH_CUE_RE =
  /\b(desarrollo|tarjetas?|resenas?|automatizacion(?:es)?|consultoria|asesoria|fotografia|redes sociales|gestion|publicidad|servicios?|presenciales?|negocios?|informe|audita|auditoria|espanol|buscar|encuentra|genera|dame|quiero|necesito|vender|para|sobre|zona|barrio|ciudad|reputacion|impresion|rotulacion|limpieza|formacion|eventos?|agentes?|ia|web de|paginas?|tiendas?|clinicas?|posicionamiento|mantenimiento|instalacion|programacion|camaras?|reformas?|diseno)\b/;

/**
 * English-first global language detector.
 * Default is "en"; overrides to "es" only when explicit="es" or when Spanish
 * prompt/niche markers appear (city names alone like "Madrid" stay "en").
 */
export function detectReportLanguage(
  promptOrNiche: string | undefined | null,
  explicit?: "en" | "es"
): "en" | "es" {
  if (explicit === "es" || explicit === "en") return explicit;
  if (!promptOrNiche || !promptOrNiche.trim()) return "en";
  if (/[ñÑ¿¡]/.test(promptOrNiche)) return "es";
  const norm = normalize(promptOrNiche);
  return SPANISH_CUE_RE.test(norm) ? "es" : "en";
}

export interface ParsedDirectCliRun {
  niche: string;
  zoneQuery: string;
  runMode?: "deep" | "quick";
  maxResults?: number;
  countryCode?: string;
  locale?: string;
  reportLanguage?: "en" | "es";
  categories?: string[];
  includePagespeed: boolean;
}

/**
 * Parse `mzm "<niche>" <zone> [flags...]` direct CLI invocation.
 * Returns null if args do not match a direct niche+zone run.
 */
export function parseDirectCliInvocation(args: string[]): ParsedDirectCliRun | null {
  if (args.length < 2) return null;
  const reserved = new Set(["serve", "install-skills", "doctor", "runs", "list-runs", "version"]);
  if (args[0].startsWith("-") || reserved.has(args[0])) return null;

  const niche = args[0].trim();
  const zoneTokens: string[] = [];
  let runMode: "deep" | "quick" | undefined;
  let maxResults: number | undefined;
  let countryCode: string | undefined;
  let locale: string | undefined;
  let reportLanguage: "en" | "es" | undefined;
  let categories: string[] | undefined;
  let includePagespeed = true;

  const takeValue = (eqVal: string | undefined, idx: number): { val: string; nextIdx: number } => {
    if (eqVal !== undefined) return { val: eqVal, nextIdx: idx };
    return { val: args[idx + 1] ?? "", nextIdx: idx + 1 };
  };

  for (let i = 1; i < args.length; i++) {
    const raw = args[i];
    const eqPos = raw.startsWith("--") ? raw.indexOf("=") : -1;
    const tok = eqPos > 0 ? raw.slice(0, eqPos) : raw;
    const eqVal = eqPos > 0 ? raw.slice(eqPos + 1) : undefined;

    if (tok === "--quick") {
      if (runMode === "deep") throw new Error("Specify only one of --quick or --deep.");
      runMode = "quick";
      continue;
    }
    if (tok === "--deep") {
      if (runMode === "quick") throw new Error("Specify only one of --quick or --deep.");
      runMode = "deep";
      continue;
    }
    if (tok === "--no-pagespeed") {
      includePagespeed = false;
      continue;
    }
    if (tok === "--max-results") {
      const taken = takeValue(eqVal, i);
      i = taken.nextIdx;
      const val = Number(taken.val);
      if (!Number.isInteger(val) || val < 1 || val > 300) {
        throw new Error("--max-results must be an integer between 1 and 300.");
      }
      maxResults = val;
      continue;
    }
    if (tok === "--country") {
      const taken = takeValue(eqVal, i);
      i = taken.nextIdx;
      const val = taken.val.trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(val)) {
        throw new Error("--country must be an ISO 2-letter country code.");
      }
      countryCode = val;
      continue;
    }
    if (tok === "--locale") {
      const taken = takeValue(eqVal, i);
      i = taken.nextIdx;
      const val = taken.val.trim();
      if (!/^[a-zA-Z]{2}(-[a-zA-Z0-9]{2,8})?$/.test(val)) {
        throw new Error("--locale must look like en-US or es-ES.");
      }
      locale = val;
      continue;
    }
    if (tok === "--lang") {
      const taken = takeValue(eqVal, i);
      i = taken.nextIdx;
      const val = taken.val.trim().toLowerCase();
      if (val !== "en" && val !== "es") {
        throw new Error("--lang must be 'en' or 'es'.");
      }
      reportLanguage = val;
      continue;
    }
    if (tok === "--categories") {
      const taken = takeValue(eqVal, i);
      i = taken.nextIdx;
      const val = taken.val.trim();
      categories = val
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      if (categories.length === 0) {
        throw new Error("--categories requires at least one comma-separated value.");
      }
      continue;
    }
    if (tok.startsWith("-")) {
      throw new Error(`Unknown option '${raw}'. Run 'mzm-mcp --help' for usage.`);
    }
    zoneTokens.push(raw);
  }

  const zoneQuery = zoneTokens.join(" ").trim();
  if (!niche || !zoneQuery) {
    throw new Error('Usage: mzm "<niche>" <zone> [--quick] [--country CC] [--lang en|es]');
  }

  return {
    niche,
    zoneQuery,
    runMode,
    maxResults,
    countryCode,
    locale,
    reportLanguage,
    categories,
    includePagespeed,
  };
}
