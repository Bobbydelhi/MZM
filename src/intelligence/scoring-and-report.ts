import { classifyNiche, type NicheProfile } from "../niche.js";
import {
  buildAttackPlan,
  holidayNote,
  generateHtmlReport,
  categoryNote,
  contactLogNote,
  selectPlaybookTargets,
  sanitizeHref,
  type ProspectAttackPlan,
} from "../reporting/attack-and-html.js";
import { SERVICE_NAMES_BY_LANG } from "../types.js";
import type {
  AuditRecord,
  BusinessBase,
  CallSheet,
  OpportunitiesEnvelope,
  OpportunityRecord,
  PriorityTier,
  ReportLanguage,
  RunMode,
  ServiceId,
} from "../types.js";
import { isoNow } from "../utils.js";
import { buildCallSheet } from "./call-sheet.js";
import { observedFinding } from "./finding.js";
import { contactable } from "../contact-log.js";
import { GOLD_MINE_LABELS, evaluateGoldMine, goldMineSummary } from "./gold-mine.js";
import { CHECK_FIRST, adLibraryChecked, missingBasis, missingWebsiteContact, usableScore, websiteLacksLeadCapture, type PitchModules } from "./pitch-basis.js";
import { buildVerifyFirst, unscoredRank } from "./verify-first.js";
import {
  LISTED_IN,
  WEBSITE_ABSENCE_LABELS,
  isWebsiteUnobserved,
  googleProfileRead,
  listingSourceRead,
  verifyFirstGroups,
  verifyFirstLabel,
  websiteAbsence,
  type WebsiteAbsence,
} from "./website-absence.js";

function mapById(records: AuditRecord[] | undefined): Map<string, AuditRecord> {
  return new Map((records ?? []).map((r) => [r.business_id, r]));
}

function escapeMdCell(value: string | number | null | undefined): string {
  return String(value ?? "—")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim();
}

function capitalizeFirst(value: string): string {
  const s = value.trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

export interface RunModulesBundle {
  gbp?: AuditRecord[];
  web?: AuditRecord[];
  seo?: AuditRecord[];
  reputation?: AuditRecord[];
  social?: AuditRecord[];
  visual?: AuditRecord[];
  paid?: AuditRecord[];
  funnel?: AuditRecord[];
  automation?: AuditRecord[];
  benchmark?: AuditRecord[];
}

const BOTTLENECK_LABELS_EN: Record<ServiceId, string> = {
  reputation_reviews: "Insufficient review volume or rating to establish local trust",
  gbp_local_seo: "Low Google Maps visibility or incomplete profile vs. local peers",
  lead_web_conversion: "Non-mobile or low-converting website without clear lead capture",
  ai_whatsapp_automation: "Manual inquiry handling, booking, or follow-up causing lead leakage",
  social_content: "Inactive social channels or weak visual assets vs. nearby competitors",
  paid_ads: "No active paid acquisition despite solid foundational web and reputation",
};

/** Runtime-only Spanish override strings used solely when user explicitly prompts in Spanish. */
const BOTTLENECK_LABELS_OVERRIDE_ES: Record<ServiceId, string> = {
  reputation_reviews: "Reputación o volumen de reseñas insuficiente para generar confianza",
  gbp_local_seo: "Baja visibilidad en Google Maps / ficha incompleta frente a su zona",
  lead_web_conversion: "Web sin versión móvil clara o sin captura de leads/cita",
  ai_whatsapp_automation: "Gestión manual de consultas, reservas o seguimiento con fuga de leads",
  social_content: "Redes inactivas o activos visuales pobres frente a competidores locales",
  paid_ads: "Ausencia de captación pagada teniendo ya bases digitales sólidas",
};

const QUICK_WINS_EN: Record<ServiceId, string> = {
  reputation_reviews: "Deploy a systematic review-capture flow and respond to the latest 10 reviews",
  gbp_local_seo: "Complete secondary categories, hours, UTM link, and first Google Business Profile post",
  lead_web_conversion: "Launch a 1-screen mobile landing page with click-to-call, WhatsApp, and booking CTA",
  ai_whatsapp_automation: "Set up WhatsApp Business quick replies, FAQs, and after-hours lead capture",
  social_content: "Produce 3 short real-venue videos and link bio directly to contact/booking",
  paid_ads: "Launch a tight geo-radius campaign to the conversion landing page with call/WhatsApp tracking",
};

const QUICK_WINS_OVERRIDE_ES: Record<ServiceId, string> = {
  reputation_reviews:
    "Activar solicitud automática de reseñas por WhatsApp y responder las últimas 10 críticas",
  gbp_local_seo:
    "Completar categorías secundarias, horarios, enlace UTM y primer post en Google Business Profile",
  lead_web_conversion:
    "Publicar landing móvil de 1 pantalla con botón de llamada, WhatsApp y solicitud de reserva o cita",
  ai_whatsapp_automation:
    "Configurar flujo de WhatsApp Business con respuestas rápidas, FAQs y captura fuera de horario",
  social_content:
    "Grabar 3 vídeos cortos reales del local/servicio y actualizar bio con enlace directo a contacto",
  paid_ads:
    "Lanzar campaña local acotada por radio hacia la landing de conversión con tracking de llamadas/WhatsApp",
};

const GAP_LABELS_EN: Record<string, string> = {
  no_website: "No own website listed",
  parked_or_placeholder_site: "Parked domain or placeholder page",
  http_error_status: "Website HTTP error",
  no_https: "No HTTPS",
  not_mobile_responsive: "Not mobile responsive",
  slow_mobile_pagespeed: "Slow mobile PageSpeed",
  slow_ttfb: "Slow initial response (TTFB)",
  missing_h1_offer: "Missing primary headline (H1)",
  missing_whatsapp_cta: "No WhatsApp CTA",
  missing_contact_form: "No lead-capture form",
  missing_booking_cta: "No online booking",
  high_form_friction: "Contact form has too many fields",
  missing_gbp_listing: "No verified Google Maps listing",
  missing_secondary_categories: "Missing GBP secondary categories",
  missing_opening_hours: "Incomplete GBP opening hours",
  missing_phone: "Missing business phone",
  missing_website_on_gbp: "No website linked on GBP",
  missing_gbp_description: "Missing GBP description",
  missing_gbp_attributes: "Missing GBP attributes",
  gbp_website_missing_utm: "GBP website link missing UTM",
  rating_below_4_2: "Rating below 4.2★",
  low_review_volume: "Low review count",
  low_review_velocity: "Stale review recency",
  no_active_paid_ads: "No active paid ads detected",
  pixel_installed_but_no_ads: "Ad pixel installed without active ads",
  missing_conversion_pixel: "Missing conversion pixel",
  no_booking_system: "No online booking system",
  no_crm_or_tracking: "No visible CRM or analytics",
  no_after_hours_capture: "No after-hours lead capture",
  high_contact_friction: "High contact friction",
  verified_unanswered_calls: "Verified complaints of slow replies/missed calls",
  manual_booking_only: "Manual booking/appointment handling",
  manual_quote_triage: "Manual quote triage",
  no_whatsapp_faq_bot: "No automated WhatsApp/FAQ assistant",
  no_missed_call_textback: "No missed-call WhatsApp fallback",
  no_review_request_automation: "No systematic review-capture flow",
  below_median_web_conversion: "Web conversion below local median",
  far_behind_leader_reviews: "Far behind category leader on reviews",
};

const GAP_LABELS_OVERRIDE_ES: Record<string, string> = {
  no_website: "Sin web propia indicada",
  parked_or_placeholder_site: "Dominio aparcado o página en construcción",
  http_error_status: "Error HTTP en la web",
  no_https: "Sin HTTPS",
  not_mobile_responsive: "Web no adaptada a móvil",
  slow_mobile_pagespeed: "Velocidad móvil lenta (PageSpeed)",
  slow_ttfb: "Respuesta inicial lenta (TTFB)",
  missing_h1_offer: "Falta titular principal (H1)",
  missing_whatsapp_cta: "Sin botón de WhatsApp",
  missing_contact_form: "Sin formulario de captación",
  missing_booking_cta: "Sin reserva online",
  high_form_friction: "Formulario con demasiados campos",
  missing_gbp_listing: "Sin ficha verificada en Google Maps",
  missing_secondary_categories: "Faltan categorías secundarias en GBP",
  missing_opening_hours: "Horarios incompletos en GBP",
  missing_phone: "Sin teléfono comercial",
  missing_website_on_gbp: "Sin web enlazada en GBP",
  missing_gbp_description: "Sin descripción en GBP",
  missing_gbp_attributes: "Sin atributos en GBP",
  gbp_website_missing_utm: "Enlace GBP sin UTM",
  rating_below_4_2: "Valoración inferior a 4,2★",
  low_review_volume: "Pocos comentarios/reseñas",
  low_review_velocity: "Reseñas poco recientes",
  no_active_paid_ads: "Sin anuncios activos detectados",
  pixel_installed_but_no_ads: "Píxel instalado pero sin anuncios",
  missing_conversion_pixel: "Sin píxel de conversión",
  no_booking_system: "Sin sistema de reservas",
  no_crm_or_tracking: "Sin CRM ni analítica visible",
  no_after_hours_capture: "Sin captación fuera de horario",
  high_contact_friction: "Alta fricción de contacto",
  verified_unanswered_calls: "Quejas verificadas de respuesta lenta/llamadas",
  manual_booking_only: "Gestión manual de reservas/citas",
  manual_quote_triage: "Presupuestos manuales",
  no_whatsapp_faq_bot: "Sin bot ni respuestas automáticas en WhatsApp",
  no_missed_call_textback: "Sin recuperación por WhatsApp de llamadas perdidas",
  no_review_request_automation: "Sin solicitud automática de reseñas",
  below_median_web_conversion: "Web por debajo de la mediana local",
  far_behind_leader_reviews: "Muy por detrás del líder en reseñas",
};

/** mzm-02 gaps about a field any map listing has; the source is appended unless it is the Google profile. */
const LISTING_GAP_LABELS: Record<ReportLanguage, Record<string, string>> = {
  en: {
    missing_gbp_listing: "No Google Maps listing",
    missing_secondary_categories: "No secondary categories listed",
    missing_opening_hours: "No opening hours listed",
    missing_phone: "No phone number listed",
  },
  es: {
    missing_gbp_listing: "Sin ficha de Google Maps",
    missing_secondary_categories: "Sin categorías secundarias indicadas",
    missing_opening_hours: "Sin horario indicado",
    missing_phone: "Sin teléfono indicado",
  },
};

const AD_ACTIVITY_UNCHECKED: Record<ReportLanguage, string> = {
  en: "Ad activity not checked",
  es: "Publicidad sin revisar",
};

/** mzm-09/10 gaps inferred from the website: only as reliable as the website evidence itself. */
const WEBSITE_DERIVED_GAPS = new Set([
  "no_booking_system",
  "no_crm_or_tracking",
  "no_after_hours_capture",
  "manual_booking_only",
  "manual_quote_triage",
  "no_whatsapp_faq_bot",
]);

function isUnverifiedAbsence(absence: WebsiteAbsence | null): boolean {
  return absence === "openstreetmap" || absence === "source_listing";
}

interface GapContext {
  biz: BusinessBase | undefined;
  gbp: AuditRecord | undefined;
  web: AuditRecord | undefined;
  paid: AuditRecord | undefined;
}

/** Localized gap label that names the source actually read, never one that was not consulted. */
function describeGap(gapId: string, fallback: string, ctx: GapContext, lang: ReportLanguage): string {
  const absence = websiteAbsence(ctx.biz, ctx.web);
  if (gapId === "no_website" && absence) return WEBSITE_ABSENCE_LABELS[lang][absence];
  const listing = listingSourceRead(ctx.biz, ctx.gbp);
  if (listing !== "google_profile") {
    if (gapId === "missing_website_on_gbp") return WEBSITE_ABSENCE_LABELS[lang][listing];
    const field = LISTING_GAP_LABELS[lang][gapId];
    if (field) return `${field} ${LISTED_IN[lang][listing]}`;
  }
  if (gapId === "no_active_paid_ads" && !adLibraryChecked(ctx.paid)) return AD_ACTIVITY_UNCHECKED[lang];
  const label = (lang === "es" ? GAP_LABELS_OVERRIDE_ES : GAP_LABELS_EN)[gapId] ?? fallback;
  if (WEBSITE_DERIVED_GAPS.has(gapId) && isUnverifiedAbsence(absence)) {
    return `${label} ${lang === "es" ? "(sin verificar)" : "(unverified)"}`;
  }
  return label;
}

const SOURCE_LABELS: Record<string, string> = {
  tier1_google_places_api: "Google Places API (Tier 1)",
  tier2_serpapi_google_maps: "SerpAPI Google Maps (Tier 2)",
  tier3_osm_overpass_public: "OpenStreetMap Overpass multi-mirror (Tier 3)",
  tier3_osm_nominatim_poi: "OpenStreetMap Nominatim POI fallback (Tier 3)",
};

function tailQuickWin(
  serviceId: ServiceId,
  nicheProfile: NicheProfile,
  lang: ReportLanguage
): string {
  if (nicheProfile.is_nfc_or_reviews && (serviceId === "reputation_reviews" || serviceId === "gbp_local_seo")) {
    return lang === "es"
      ? `Colocar "${nicheProfile.niche}" en mostrador/caja para convertir clientes satisfechos en reseñas verificadas en 5 segundos`
      : `Place "${nicheProfile.niche}" at the counter/checkout to convert happy walk-ins into verified reviews in 5 seconds`;
  }
  if (nicheProfile.is_visual_or_social && serviceId === "social_content") {
    return lang === "es"
      ? `Entregar piloto de "${nicheProfile.niche}" (3 piezas verticales del local/equipo) y enlazar bio a contacto directo`
      : `Deliver a "${nicheProfile.niche}" pilot (3 vertical venue/team clips) with bio linked to direct booking`;
  }
  if (nicheProfile.niche && serviceId === "lead_web_conversion" && nicheProfile.is_web_or_app) {
    return lang === "es"
      ? `Proponer prototipo móvil de "${nicheProfile.niche}" centrado en llamada, WhatsApp y reserva en <7 días`
      : `Pitch a mobile prototype for "${nicheProfile.niche}" focused on call, WhatsApp, and booking within 7 days`;
  }
  if (nicheProfile.niche && nicheProfile.niche_type === "non_tech" && serviceId === "ai_whatsapp_automation") {
    return lang === "es"
      ? `Ofrecer una acción rápida de "${nicheProfile.niche}" sobre el punto de mayor fuga comercial detectado`
      : `Pitch a fast "${nicheProfile.niche}" starter targeting the highest-friction customer touchpoint`;
  }
  return lang === "es" ? QUICK_WINS_OVERRIDE_ES[serviceId] : QUICK_WINS_EN[serviceId];
}

/** How the main problem reads: a generic label, or a sentence of its own with an optional step to do first. */
interface Pitch {
  bottleneck: string;
  standalone: boolean;
  step?: string;
}

function buildOutreachAngle(
  biz: BusinessBase,
  ratingVal: number | null,
  reviews: number | null,
  ratingFromGoogle: boolean,
  pitch: Pitch,
  nicheProfile: NicheProfile,
  lang: ReportLanguage,
  absence: WebsiteAbsence | null
): string {
  const bottleneckLowerFirst = pitch.bottleneck.charAt(0).toLowerCase() + pitch.bottleneck.slice(1);
  const nicheClause = nicheProfile.niche
    ? lang === "es"
      ? ` Encaje directo para "${nicheProfile.niche}".`
      : ` Direct fit for "${nicheProfile.niche}".`
    : "";

  if (lang === "es") {
    const strengthText =
      ratingVal !== null && reviews !== null && reviews >= 10 && ratingVal >= 4.2
        ? `su buena ${ratingFromGoogle ? "reputación en Google" : "valoración en la fuente de datos"} (${ratingVal.toFixed(1)}★ y ${reviews} reseñas)`
        : biz.address
          ? `su presencia física local (${biz.primary_category})`
          : `su actividad como ${biz.primary_category}`;
    if (absence) {
      return `Destaca por ${strengthText}. ${WEBSITE_ABSENCE_LABELS.es[absence]}: compruébalo antes de contactar y, si se confirma, propón una web con captura de leads.${nicheClause}`;
    }
    if (pitch.step) return `Destaca por ${strengthText}. ${pitch.bottleneck}. ${pitch.step}.`;
    if (pitch.standalone) return `Destaca por ${strengthText}. ${pitch.bottleneck}.${nicheClause}`;
    return `Destaca por ${strengthText}, aunque tiene margen inmediato de mejora por ${bottleneckLowerFirst}.${nicheClause}`;
  }

  const strengthText =
    ratingVal !== null && reviews !== null && reviews >= 10 && ratingVal >= 4.2
      ? `its strong ${ratingFromGoogle ? "Google reputation" : "rating in the source data"} (${ratingVal.toFixed(1)}★ across ${reviews} reviews)`
      : biz.address
        ? `its established local storefront (${biz.primary_category})`
        : `its active ${biz.primary_category} presence`;
  if (absence) {
    return `Stands out for ${strengthText}. ${WEBSITE_ABSENCE_LABELS.en[absence]}: check this before contact and, if confirmed, offer a lead-capture website.${nicheClause}`;
  }
  if (pitch.step) return `Stands out for ${strengthText}. ${pitch.bottleneck}. ${pitch.step}.`;
  if (pitch.standalone) return `Stands out for ${strengthText}. ${pitch.bottleneck}.${nicheClause}`;
  return `Stands out for ${strengthText}, with immediate upside addressing ${bottleneckLowerFirst}.${nicheClause}`;
}

export interface ScoringOptions {
  /** Businesses that asked not to be contacted, from the contact log. */
  optOuts?: { ids: Set<string>; unknown: boolean };
  niche?: string | null;
  reportLanguage?: ReportLanguage;
}

/**
 * MZM-12: Deterministic multi-niche opportunity scoring, bottleneck service packaging,
 * English-first output (with Spanish override), contact window, and Mermaid attack diagrams.
 */
export function scoreAndPackageOffers(
  zoneId: string,
  runMode: RunMode,
  businesses: BusinessBase[],
  modules: RunModulesBundle,
  options?: ScoringOptions
): OpportunitiesEnvelope {
  const nicheProfile = classifyNiche(options?.niche);
  const lang: ReportLanguage = options?.reportLanguage ?? "en";
  const serviceNames = SERVICE_NAMES_BY_LANG[lang];
  const bottleneckLabels = lang === "es" ? BOTTLENECK_LABELS_OVERRIDE_ES : BOTTLENECK_LABELS_EN;

  const gbpMap = mapById(modules.gbp);
  const webMap = mapById(modules.web);
  const seoMap = mapById(modules.seo);
  const repMap = mapById(modules.reputation);
  const socialMap = mapById(modules.social);
  const visualMap = mapById(modules.visual);
  const paidMap = mapById(modules.paid);
  const funnelMap = mapById(modules.funnel);
  const autoMap = mapById(modules.automation);
  const benchMap = mapById(modules.benchmark);

  const records: OpportunityRecord[] = [];
  const callSheets = new Map<string, () => CallSheet | null>();
  let goldMines = 0;
  const demandCount: Record<string, number> = {};
  let tierA = 0;
  let tierB = 0;
  let tierC = 0;
  let unscorable = 0;
  let verifyFirst = 0;

  for (const biz of businesses) {
    const gbp = gbpMap.get(biz.business_id);
    const web = webMap.get(biz.business_id);
    const seo = seoMap.get(biz.business_id);
    const rep = repMap.get(biz.business_id);
    const social = socialMap.get(biz.business_id);
    const visual = visualMap.get(biz.business_id);
    const paid = paidMap.get(biz.business_id);
    const funnel = funnelMap.get(biz.business_id);
    const auto = autoMap.get(biz.business_id);
    const bench = benchMap.get(biz.business_id);

    const primaryObserved: Array<{ id: string; score: number; weight: number; conf: number }> = [];
    const pushPrimary = (id: string, rec: AuditRecord | undefined, weight: number) => {
      const s = usableScore(rec);
      if (s !== null) primaryObserved.push({ id, score: s, weight, conf: rec?.confidence ?? 0.6 });
    };

    pushPrimary("gbp", gbp, 1.3);
    pushPrimary("web", web, 1.5);
    pushPrimary("seo", seo, 1.1);
    pushPrimary("rep", rep, 1.3);
    pushPrimary("social", social, 0.8);
    pushPrimary("visual", visual, 0.7);
    pushPrimary("paid", paid, 0.7);

    const allObserved = [...primaryObserved];
    const funnelScore = usableScore(funnel);
    const autoScore = usableScore(auto);
    if (funnelScore !== null) {
      allObserved.push({ id: "funnel", score: funnelScore, weight: 0.7, conf: funnel?.confidence ?? 0.6 });
    }
    if (autoScore !== null) {
      allObserved.push({ id: "auto", score: autoScore, weight: 0.6, conf: auto?.confidence ?? 0.6 });
    }

    const limitations: string[] = [];
    for (const [label, r] of [
      ["mzm-02", gbp],
      ["mzm-03", web],
      ["mzm-04", seo],
      ["mzm-05", rep],
      ["mzm-06", social],
      ["mzm-07", visual],
      ["mzm-08", paid],
      ["mzm-09", funnel],
      ["mzm-10", auto],
      ["mzm-11", bench],
    ] as Array<[string, AuditRecord | undefined]>) {
      if (r && (r.status === "blocked" || r.status === "unavailable" || r.status === "error")) {
        limitations.push(`${label}: ${r.status}`);
      }
    }

    if (primaryObserved.length < 3) {
      unscorable++;
      const lead = buildVerifyFirst(biz, gbp, web, nicheProfile, lang);
      if (lead) verifyFirst++;
      const angle =
        lead?.outreach_angle ??
        (lang === "es"
          ? "No hay suficiente evidencia pública verificada para redactar un ángulo de contacto."
          : "Insufficient verified public evidence to draft an outreach angle.");
      records.push({
        business_id: biz.business_id,
        name: biz.name,
        primary_category: biz.primary_category,
        status: "unavailable",
        opportunity_score: null,
        priority_tier: "unscorable",
        digital_maturity_score: null,
        buying_signal_score: null,
        data_confidence: 0.25,
        primary_bottleneck:
          lead?.primary_bottleneck ??
          (lang === "es"
            ? "Datos insuficientes para priorizar con rigor"
            : "Insufficient verified data to prioritize reliably"),
        primary_service_id: null,
        primary_service_name: null,
        secondary_service_ids: [],
        quick_win:
          lead?.verify_first.next_step ??
          (lang === "es"
            ? "Completar auditoría manual o activar conectores API Tier 1/2"
            : "Complete manual review or enable Tier 1/2 API connectors"),
        estimated_impact: "low",
        outreach_angle: angle,
        evidence_gaps_summary: [],
        limitations,
        ...(lead ? { verify_first: lead.verify_first } : {}),
      });
      continue;
    }

    const totalWeight = allObserved.reduce((acc, o) => acc + o.weight, 0);
    const digitalMaturity = Math.round(
      allObserved.reduce((acc, o) => acc + o.score * o.weight, 0) / totalWeight
    );
    const dataConfidence = Number(
      Math.min(
        1,
        (primaryObserved.reduce((acc, o) => acc + o.conf, 0) / primaryObserved.length) *
          Math.min(1, primaryObserved.length / 4)
      ).toFixed(2)
    );

    // Buying signal / business vitality (0–100) + niche-fit adjustment
    let buyingSignal = 35;
    const reviews =
      typeof rep?.signals?.google_review_count === "number"
        ? (rep!.signals.google_review_count as number)
        : biz.review_count_raw ?? null;
    const ratingVal =
      typeof rep?.signals?.google_rating === "number"
        ? (rep!.signals.google_rating as number)
        : biz.rating_raw ?? null;
    if (reviews !== null) {
      if (reviews >= 100) buyingSignal += 30;
      else if (reviews >= 40) buyingSignal += 20;
      else if (reviews >= 10) buyingSignal += 10;
    }
    if (ratingVal !== null && ratingVal >= 4.3 && reviews !== null && reviews >= 30) {
      buyingSignal += 10;
    }
    const hasOwnDomainHint =
      web?.signals?.has_own_domain === true ||
      (Boolean(biz.website_url) && web?.status !== "not_found");
    if (hasOwnDomainHint) buyingSignal += 10;
    if (
      paid?.signals?.has_active_ads === true ||
      (Array.isArray(paid?.signals?.ad_tags_detected) && paid!.signals.ad_tags_detected.length > 0)
    ) {
      buyingSignal += 15;
    }
    if ((biz.secondary_categories?.length ?? 0) >= 2) buyingSignal += 5;

    // Niche-fit vitality bump for storefronts matching physical/non-tech foot-traffic offers
    const catLower = biz.primary_category
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    if (
      nicheProfile.is_nfc_or_reviews &&
      /restaur|cafe|coffee|bar|pub|peluq|barber|bellez|beauty|estet|dent|clin|fisio|hotel|taller/.test(
        catLower
      )
    ) {
      buyingSignal += 10;
    }
    if (nicheProfile.is_visual_or_social && /restaur|cafe|bar|hotel|estet|peluq|gimnas|gym|bellez/.test(catLower)) {
      buyingSignal += 8;
    }
    if (biz.is_chain_suspected) buyingSignal = Math.max(20, buyingSignal - 15);
    buyingSignal = Math.max(0, Math.min(100, buyingSignal));

    // Bottleneck Selection Hierarchy + niche alignment (NEVER allows paid_ads #1 without healthy site & trust)
    const gbpScore = usableScore(gbp);
    const webScore = usableScore(web);
    const seoScore = usableScore(seo);
    const repScore = usableScore(rep);
    const socialScore = usableScore(social);
    const visualScore = usableScore(visual);
    const hasCriticalRep = Boolean(rep?.gaps.some((g) => g.severity === "critical"));
    const noWebsite = web?.status === "not_found" || web?.signals?.has_own_domain === false;
    const hasUnansweredPain = Boolean(funnel?.signals?.verified_response_pain);

    const prefBonus = (sid: ServiceId): number => {
      const idx = nicheProfile.preferred_service_ids.indexOf(sid);
      if (idx === -1) return 0;
      return idx === 0 ? 10 : 5;
    };

    const pitchModules: PitchModules = {
      gbp,
      web,
      seo,
      reputation: rep,
      social,
      visual,
      paid,
      funnel,
      automation: auto,
    };
    // Weak data in another listing is a reason to look at Google, not a problem found there
    const googleUnverified = missingBasis("gbp_local_seo", biz, pitchModules) === "google";

    const rankedCandidates: Array<{ id: ServiceId; weight: number; checkFirst?: boolean }> = [];
    if (hasCriticalRep || (repScore !== null && repScore < 45)) {
      rankedCandidates.push({ id: "reputation_reviews", weight: 95 + prefBonus("reputation_reviews") });
    } else if (nicheProfile.is_nfc_or_reviews && (repScore === null || repScore < 75)) {
      rankedCandidates.push({ id: "reputation_reviews", weight: 88 });
    }

    if (
      gbp?.status === "not_found" ||
      (gbpScore !== null && gbpScore < 55) ||
      (seoScore !== null && seoScore < 50) ||
      // A complete listing elsewhere says nothing about Google, which is what this seller works on
      (googleUnverified && nicheProfile.preferred_service_ids[0] === "gbp_local_seo")
    ) {
      rankedCandidates.push({
        id: "gbp_local_seo",
        weight: (gbp?.status === "not_found" ? 94 : 84) + prefBonus("gbp_local_seo"),
        checkFirst: googleUnverified,
      });
    }
    const sellsWebsites = nicheProfile.is_web_or_app && !nicheProfile.is_nfc_or_reviews;
    const lacksCapture = sellsWebsites && websiteLacksLeadCapture(web);
    if (noWebsite || (webScore !== null && webScore < 55) || lacksCapture) {
      rankedCandidates.push({
        id: "lead_web_conversion",
        weight: (noWebsite ? 92 : 82) + prefBonus("lead_web_conversion"),
      });
    }
    if (
      hasUnansweredPain ||
      (funnelScore !== null && funnelScore < 55) ||
      (autoScore !== null && autoScore < 40)
    ) {
      rankedCandidates.push({
        id: "ai_whatsapp_automation",
        weight: (hasUnansweredPain ? 89 : 74) + prefBonus("ai_whatsapp_automation"),
      });
    }
    if ((socialScore !== null && socialScore < 50) || (visualScore !== null && visualScore < 50)) {
      rankedCandidates.push({ id: "social_content", weight: 64 + prefBonus("social_content") });
    } else if (nicheProfile.is_visual_or_social && (socialScore === null || visualScore === null)) {
      rankedCandidates.push({ id: "social_content", weight: 70 });
    }

    // Hard rule: paid_ads NEVER ranks #1 without verified healthy website AND verified healthy reputation
    const paidChecked = paid?.status === "ok" || paid?.status === "partial";
    const hasHealthyReputation =
      !hasCriticalRep &&
      ((repScore !== null && repScore >= 45) || (ratingVal !== null && ratingVal >= 4.0 && (reviews ?? 0) >= 10));
    const paidEligibleFirst =
      webScore !== null &&
      webScore >= 55 &&
      !noWebsite &&
      hasHealthyReputation;
    if (paidChecked && paid?.signals?.has_active_ads !== true) {
      rankedCandidates.push({
        id: "paid_ads",
        weight: paidEligibleFirst ? 60 + prefBonus("paid_ads") : 30,
      });
    }

    const safeFallbackService: ServiceId =
      nicheProfile.preferred_service_ids.find((s) => s !== "paid_ads") ??
      (noWebsite ? "lead_web_conversion" : "gbp_local_seo");

    if (rankedCandidates.length === 0) {
      rankedCandidates.push({
        id: paidEligibleFirst
          ? (nicheProfile.preferred_service_ids[0] ?? "ai_whatsapp_automation")
          : safeFallbackService,
        weight: 50,
      });
    }
    rankedCandidates.sort((a, b) => b.weight - a.weight);

    // A check-first service leads only when no other candidate may
    const mayLead = rankedCandidates.filter((c) => c.id !== "paid_ads" || paidEligibleFirst);
    const primaryServiceId = (mayLead.find((c) => !c.checkFirst) ?? mayLead[0])?.id ?? safeFallbackService;
    const secondaryServiceIds = rankedCandidates
      .map((c) => c.id)
      .filter((id, idx, arr) => id !== primaryServiceId && arr.indexOf(id) === idx)
      .slice(0, 2);

    const nicheAligned = nicheProfile.preferred_service_ids.includes(primaryServiceId);
    const benchScore = usableScore(bench);
    const lagComponent = benchScore !== null ? 100 - benchScore : 100 - digitalMaturity;
    const rawOppScore = Math.round(
      (100 - digitalMaturity) * 0.55 + buyingSignal * 0.3 + lagComponent * 0.15 + (nicheAligned ? 4 : 0)
    );
    const oppScore = Math.max(0, Math.min(100, rawOppScore));

    let tier: PriorityTier = "C";
    if (oppScore >= 70 && dataConfidence >= 0.55) {
      tier = "A";
      tierA++;
    } else if (oppScore >= 50) {
      tier = "B";
      tierB++;
    } else {
      tierC++;
    }

    demandCount[primaryServiceId] = (demandCount[primaryServiceId] ?? 0) + 1;

    const evidenceSummary: string[] = [];
    for (const [label, rec] of [
      ["mzm-02", gbp],
      ["mzm-03", web],
      ["mzm-04", seo],
      ["mzm-05", rep],
      ["mzm-06", social],
      ["mzm-07", visual],
      ["mzm-08", paid],
      ["mzm-09", funnel],
      ["mzm-10", auto],
      ["mzm-11", bench],
    ] as Array<[string, AuditRecord | undefined]>) {
      const topGap = rec?.gaps?.[0];
      if (topGap) {
        evidenceSummary.push(`${label}: ${describeGap(topGap.gap_id, topGap.summary, { biz, gbp, web, paid }, lang)}`);
      }
      if (evidenceSummary.length >= 4) break;
    }

    const pitchedAbsence = primaryServiceId === "lead_web_conversion" ? websiteAbsence(biz, web) : null;
    const basis = missingBasis(primaryServiceId, biz, pitchModules);
    if (googleUnverified && secondaryServiceIds.includes("gbp_local_seo")) {
      limitations.push(`gbp_local_seo: ${CHECK_FIRST[lang].google.bottleneck}`);
    }
    const citesMissingContact =
      (primaryServiceId === "ai_whatsapp_automation" && !hasUnansweredPain) ||
      (primaryServiceId === "lead_web_conversion" && websiteLacksLeadCapture(web) &&
        ((webScore ?? 0) >= 55 || web?.signals?.mobile_viewport_ok === true));
    const observed = citesMissingContact ? missingWebsiteContact(biz, web, lang) : null;
    const pitch: Pitch = pitchedAbsence
      ? { bottleneck: WEBSITE_ABSENCE_LABELS[lang][pitchedAbsence], standalone: true }
      : basis
        ? { bottleneck: CHECK_FIRST[lang][basis].bottleneck, standalone: true, step: CHECK_FIRST[lang][basis].step }
        : { bottleneck: observed ?? bottleneckLabels[primaryServiceId], standalone: observed !== null };
    const onGoogle = listingSourceRead(biz, rep) === "google_profile";
    const angle = buildOutreachAngle(
      biz,
      ratingVal,
      reviews,
      onGoogle,
      pitch,
      nicheProfile,
      lang,
      pitchedAbsence
    );

    const record: OpportunityRecord = {
      business_id: biz.business_id,
      name: biz.name,
      primary_category: biz.primary_category,
      status: "ok",
      opportunity_score: oppScore,
      priority_tier: tier,
      digital_maturity_score: digitalMaturity,
      buying_signal_score: buyingSignal,
      data_confidence: dataConfidence,
      primary_bottleneck: pitch.bottleneck,
      primary_service_id: primaryServiceId,
      primary_service_name: serviceNames[primaryServiceId],
      secondary_service_ids: secondaryServiceIds,
      quick_win: pitch.step ?? tailQuickWin(primaryServiceId, nicheProfile, lang),
      estimated_impact: oppScore >= 70 ? "high" : oppScore >= 50 ? "medium" : "low",
      outreach_angle: angle,
      evidence_gaps_summary: evidenceSummary,
      limitations,
    };
    const finding = observedFinding({
      serviceId: primaryServiceId,
      biz,
      web,
      googleProfile: googleProfileRead(biz, gbp) ? gbp : undefined,
      googleRating: onGoogle && reviews !== null ? { rating: ratingVal, reviews } : null,
      basis,
      absence: pitchedAbsence,
      lang,
    });
    const goldMine = evaluateGoldMine({
      record,
      biz,
      web,
      paid,
      googleReviews: onGoogle ? reviews : null,
      basis,
      finding,
      niche: nicheProfile,
      lang,
    });
    if (options?.optOuts?.unknown || options?.optOuts?.ids.has(biz.business_id)) {
      records.push(record);
      continue;
    }
    record.gold_mine = goldMine;
    if (goldMine.is_gold_mine) goldMines++;
    callSheets.set(biz.business_id, () =>
      buildCallSheet({
        record,
        biz,
        web,
        finding,
        niche: nicheProfile,
        lang,
      })
    );
    records.push(record);
  }

  // Scored, but never suggested
  for (const record of records) {
    if (!options?.optOuts?.ids.has(record.business_id)) continue;
    record.do_not_contact = true;
    record.quick_win = record.outreach_angle =
      lang === "es" ? "Pidió que no se le contacte." : "Asked not to be contacted.";
    if (record.verify_first) {
      delete record.verify_first;
      verifyFirst--;
    }
  }

  const bizById = new Map(businesses.map((b) => [b.business_id, b]));
  const rankUnscored = (r: OpportunityRecord) =>
    r.priority_tier !== "unscorable" ? 0 : r.do_not_contact ? -1 : unscoredRank(r.verify_first, bizById.get(r.business_id), nicheProfile);
  const tierOrder: Record<PriorityTier, number> = { A: 0, B: 1, C: 2, unscorable: 3 };
  records.sort(
    (a, b) =>
      tierOrder[a.priority_tier] - tierOrder[b.priority_tier] ||
      (b.opportunity_score ?? -1) - (a.opportunity_score ?? -1) ||
      rankUnscored(b) - rankUnscored(a) ||
      a.name.localeCompare(b.name) ||
      a.business_id.localeCompare(b.business_id)
  );

  // Attach verified/heuristic contact_window + Mermaid attack diagram to top targets
  for (const target of options?.optOuts?.unknown ? [] : selectPlaybookTargets(records, 8)) {
    const plan = buildAttackPlan(
      target,
      bizById.get(target.business_id),
      gbpMap.get(target.business_id),
      webMap.get(target.business_id),
      repMap.get(target.business_id),
      nicheProfile,
      lang
    );
    target.contact_window = plan.contact_window;
    target.attack_diagram_mermaid = plan.mermaid;
    const sheet = callSheets.get(target.business_id)?.();
    if (sheet) target.call_sheet = sheet;
  }

  return {
    module_id: "mzm-12-diagnosis-offer-scoring",
    schema_version: "1.0",
    zone_id: zoneId,
    run_mode: runMode,
    report_language: lang,
    niche: nicheProfile.niche,
    niche_type: nicheProfile.niche_type,
    captured_at: isoNow(),
    records,
    summary: {
      total_businesses: businesses.length,
      tier_a: tierA,
      tier_b: tierB,
      tier_c: tierC,
      unscorable,
      verify_first: verifyFirst,
      gold_mines: goldMines,
      top_service_demands: demandCount,
      warnings: [],
    },
  };
}

export interface ReportBundleInput {
  zoneQuery: string;
  zoneId: string;
  countryCode: string;
  locale: string;
  date: string;
  runMode: RunMode;
  reportLanguage?: ReportLanguage;
  niche?: string | null;
  rawCount: number;
  dedupedCount: number;
  discardedCount: number;
  gridCellsCompleted?: number;
  gridCellsPlanned?: number;
  coveragePct?: number;
  emptyCategories?: string[];
  failedCategories?: string[];
  fallbackCategories?: string[];
  sources: string[];
  businesses: BusinessBase[];
  opportunities: OpportunitiesEnvelope;
  modules: RunModulesBundle;
  peerGroups?: Array<{
    category: string;
    peer_count: number;
    leader_name: string | null;
  }>;
  whitespaceLevers?: string[];
  paidSaturationPct?: number | null;
}

function summarizeReportData(params: ReportBundleInput) {
  const lang: ReportLanguage = params.reportLanguage ?? params.opportunities.report_language ?? "en";
  const nicheProfile = classifyNiche(params.niche ?? params.opportunities.niche);
  const { modules, opportunities } = params;
  const bizById = new Map(params.businesses.map((b) => [b.business_id, b]));
  const gbpMap = mapById(modules.gbp);
  const webMap = mapById(modules.web);
  const paidMap = mapById(modules.paid);

  /** One label for a gap shared by many records; mixed sources collapse to a neutral label. */
  const sharedGapLabel = (gapId: string, recs: AuditRecord[]): string => {
    const labels = new Set(
      recs
        .filter((r) => r.gaps.some((g) => g.gap_id === gapId))
        .map((r) =>
          describeGap(
            gapId,
            gapId,
            {
              biz: bizById.get(r.business_id),
              gbp: gbpMap.get(r.business_id),
              web: webMap.get(r.business_id),
              paid: paidMap.get(r.business_id),
            },
            lang
          )
        )
    );
    if (labels.size === 1) return [...labels][0];
    const field = LISTING_GAP_LABELS[lang][gapId];
    if (field) return `${field}, ${lang === "es" ? "en parte sin verificar en Google" : "partly unverified on Google"}`;
    if (gapId === "no_active_paid_ads") {
      return lang === "es" ? "Sin anuncios activos, en parte sin revisar" : "No active ads, partly not checked";
    }
    const neutral = (lang === "es" ? GAP_LABELS_OVERRIDE_ES : GAP_LABELS_EN)[
      gapId === "missing_website_on_gbp" ? "no_website" : gapId
    ];
    if (!WEBSITE_DERIVED_GAPS.has(gapId)) return neutral ?? gapId;
    return `${neutral ?? gapId}${lang === "es" ? ", en parte sin verificar" : ", partly unverified"}`;
  };

  const avgModule = (recs: AuditRecord[] | undefined) => {
    const all = recs ?? [];
    const usable = all.filter(
      (r) =>
        r.status !== "blocked" &&
        r.status !== "unavailable" &&
        r.status !== "error" &&
        typeof r.score === "number" &&
        !isWebsiteUnobserved(r)
    );
    const unobserved = all.filter(isWebsiteUnobserved).length;
    const unavailable = all.filter(
      (r) => r.status === "blocked" || r.status === "unavailable" || r.status === "error"
    ).length;
    if (usable.length === 0) {
      return {
        evaluated: 0,
        unavailable,
        unobserved,
        avg: null as number | null,
        topGap: lang === "es" ? "Sin datos en esta ejecución" : "No verified data in this run",
      };
    }
    const avg = Math.round(usable.reduce((acc, r) => acc + (r.score ?? 0), 0) / usable.length);
    const gapCounts = new Map<string, number>();
    for (const r of usable) {
      for (const g of r.gaps) gapCounts.set(g.gap_id, (gapCounts.get(g.gap_id) ?? 0) + 1);
    }
    const top = Array.from(gapCounts.entries()).sort((a, b) => b[1] - a[1])[0];
    const topGap = top
      ? `${sharedGapLabel(top[0], usable)} (${top[1]})`
      : lang === "es"
        ? "Ninguna crítica"
        : "No critical gaps";
    return { evaluated: usable.length, unavailable, unobserved, avg, topGap };
  };

  const listingSources = new Set(
    (modules.gbp ?? [])
      .filter((r) => usableScore(r) !== null)
      .map((r) => listingSourceRead(bizById.get(r.business_id), r))
  );
  const listingRow = (() => {
    const [only] = listingSources;
    if (listingSources.size === 0 || (listingSources.size === 1 && only === "google_profile")) {
      return "Google Business Profile (02)";
    }
    if (listingSources.size === 1 && only === "openstreetmap") {
      return lang === "es" ? "Ficha en OpenStreetMap (02)" : "OpenStreetMap listing (02)";
    }
    if (!listingSources.has("google_profile")) {
      return lang === "es" ? "Ficha, sin verificar en Google (02)" : "Business listing, unverified on Google (02)";
    }
    return lang === "es" ? "Ficha, en parte sin verificar en Google (02)" : "Business listing, partly unverified on Google (02)";
  })();

  const rows: Array<[string, string, AuditRecord[] | undefined]> =
    lang === "es"
      ? [
          ["mzm-02", listingRow, modules.gbp],
          ["mzm-03", "Web y Conversión (03)", modules.web],
          ["mzm-04", "SEO Local y NAP (04)", modules.seo],
          ["mzm-05", "Reputación y Reseñas (05)", modules.reputation],
          ["mzm-06", "Redes Sociales (06)", modules.social],
          ["mzm-07", "Contenido Visual (07)", modules.visual],
          ["mzm-08", "Publicidad Digital (08)", modules.paid],
          ["mzm-09", "Captación y Seguimiento (09)", modules.funnel],
          ["mzm-10", "Automatización y Palancas (10)", modules.automation],
        ]
      : [
          ["mzm-02", listingRow, modules.gbp],
          ["mzm-03", "Website & Conversion (03)", modules.web],
          ["mzm-04", "Local SEO & NAP (04)", modules.seo],
          ["mzm-05", "Reputation & Reviews (05)", modules.reputation],
          ["mzm-06", "Social Presence (06)", modules.social],
          ["mzm-07", "Visual Content (07)", modules.visual],
          ["mzm-08", "Paid Media (08)", modules.paid],
          ["mzm-09", "Lead Capture & Journey (09)", modules.funnel],
          ["mzm-10", "Ops Leverage & Automation (10)", modules.automation],
        ];

  const moduleAverages = rows.map(([code, label, recs]) => ({
    code,
    label,
    ...avgModule(recs),
  }));

  const pendingModules: string[] = [];
  if (!modules.seo?.length) {
    pendingModules.push(lang === "es" ? "`mzm-04` (SEO local/NAP)" : "`mzm-04` (local SEO/NAP)");
  }
  if (!modules.social?.length) {
    pendingModules.push(lang === "es" ? "`mzm-06` (redes sociales)" : "`mzm-06` (social presence)");
  }
  if (!modules.visual?.length) {
    pendingModules.push(lang === "es" ? "`mzm-07` (contenido visual)" : "`mzm-07` (visual content)");
  }

  const repMap = mapById(modules.reputation);

  const playbooks: ProspectAttackPlan[] = selectPlaybookTargets(contactable(opportunities), 6).map((r) =>
    buildAttackPlan(
      r,
      bizById.get(r.business_id),
      gbpMap.get(r.business_id),
      webMap.get(r.business_id),
      repMap.get(r.business_id),
      nicheProfile,
      lang
    )
  );

  return { lang, nicheProfile, moduleAverages, rows, pendingModules, playbooks, avgModule };
}

const VERIFY_FIRST_MD_LIMIT = 10;

/** Backslash-escape Markdown and HTML syntax so scraped names cannot create links or tags. */
function escapeMdText(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/[\\`*_[\]<>|]/g, "\\$&")
    .replace(/:\/\//g, ":\\//")
    .replace(/\bwww\./gi, "www\\.")
    .trim();
}

function mdLink(text: string, raw: string | undefined): string {
  const href = sanitizeHref(raw);
  if (!href) return "—";
  return `[${text}](${href.replace(/[()|<>\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)})`;
}

function verifyFirstMarkdown(records: OpportunityRecord[], lang: ReportLanguage): string {
  const leads = records.filter((r) => r.verify_first);
  if (leads.length === 0) return "";
  const es = lang === "es";
  const rows = leads.slice(0, VERIFY_FIRST_MD_LIMIT).map((r, i) => {
    const vf = r.verify_first!;
    return `| ${i + 1} | ${escapeMdText(r.name)} | ${escapeMdText(capitalizeFirst(r.primary_category))} | ${escapeMdText(verifyFirstLabel(vf, lang))} | ${mdLink(es ? "Comprobar en Google" : "Check on Google", vf.check_url)}${vf.archived_copy ? ` · ${mdLink(`${es ? "Copia guardada" : "Saved copy"} ${vf.archived_copy.date}`, vf.archived_copy.url)}` : ""} |`;
  });
  const hidden = leads.length - rows.length;
  const more =
    hidden > 0
      ? es
        ? `\n*Hay ${hidden} más: filtra \`report.html\` por "Verificar primero" o \`prospects.csv\` por \`verify_first_reason\`.*\n`
        : `\n*Plus ${hidden} more: filter \`report.html\` by "Verify first" or \`prospects.csv\` by \`verify_first_reason\`.*\n`
      : "";
  const intro = es
    ? `**${leads.length}** negocios sin puntuar que puedes comprobar a mano antes de contactar:`
    : `**${leads.length}** unscored businesses you can check by hand before contact:`;
  const steps = verifyFirstGroups(leads, lang)
    .map((g) => `- **${g.label} (${g.count}).** ${escapeMdText(g.next_step)}`)
    .join("\n");
  const header = es
    ? "| # | Negocio | Rubro | Qué se observó | Enlace |\n|---|---|---|---|---|"
    : "| # | Business | Category | What was found | Link |\n|---|---|---|---|---|";
  return `\n### ${es ? "Verificar primero" : "Verify first"}\n\n${intro}\n\n${steps}\n\n${header}\n${rows.join("\n")}\n${more}`;
}

function goldMineMarkdown(records: OpportunityRecord[], lang: ReportLanguage): string {
  const { found, closest } = goldMineSummary(records);
  const shown = found.length > 0 ? found.slice(0, 3) : closest ? [closest] : [];
  if (shown.length === 0) return "";
  const es = lang === "es";
  const mark = es ? { yes: "Sí", no: "No", unknown: "No se sabe" } : { yes: "Yes", no: "No", unknown: "Unknown" };
  const intro =
    found.length > 0
      ? es
        ? "Llama primero a estos negocios: pasan todas las comprobaciones. Es un buen punto de partida, no una venta segura."
        : "Call these first: they pass every check. This is a good start, not a guaranteed sale."
      : es
        ? "Ningún negocio pasa todas las comprobaciones. Este es el que más se acerca:"
        : "No business passes every check. This one comes closest:";
  const cards = shown.map((r) => {
    const rows = r.gold_mine!.checks
      .map((c) => `| ${GOLD_MINE_LABELS[lang][c.id]} | ${mark[c.result]} | ${escapeMdText(c.evidence)} |`)
      .join("\n");
    const risks = r.gold_mine!.risks.map((risk) => `- ${risk}`).join("\n");
    return `### ${escapeMdText(r.name)}\n\n| ${es ? "Comprobación" : "Check"} | ${es ? "Resultado" : "Result"} | ${es ? "Por qué" : "Why"} |\n|---|---|---|\n${rows}\n\n${es ? "Qué puede fallar:" : "What could go wrong:"}\n\n${risks}\n`;
  });
  return `\n## Gold Mine\n\n${intro}\n\n${cards.join("\n")}`;
}

function callSheetMarkdown(sheet: CallSheet | undefined, lang: ReportLanguage): string {
  if (!sheet) return "";
  const es = lang === "es";
  const e = escapeMdText;
  const line = (en: string, esText: string, value: string) => `- **${es ? esText : en}:** ${e(value)}`;
  return [
    line("Goal", "Objetivo", sheet.goal),
    line("First contact", "Primer contacto", sheet.first_contact.note),
    line("Before you call", "Antes de llamar", sheet.check_before),
    line("If someone else answers", "Si contesta otra persona", sheet.gatekeeper),
    line("Say", "Di", sheet.opener),
    `- **${es ? "Pregunta" : "Ask"}:** ${sheet.questions.map(e).join(" ")}`,
    line("Sell yourself", "Véndete", sheet.sell_yourself),
    line("Next step", "Siguiente paso", sheet.ask),
    ...sheet.objections.map((o) => `- **${es ? "Si dice" : "If they say"} "${e(o.they_say)}"** ${e(o.you_say)}`),
    `- **${es ? "Evita" : "Avoid"}:** ${sheet.avoid.map(e).join(" ")}`,
    "",
    `<details><summary>${es ? "Correo" : "Email"}</summary>\n\n**${e(sheet.email.subject)}**\n\n${sheet.email.body.split("\n\n").map(e).join("\n\n")}\n\n*${e(sheet.email.before_sending)}*\n\n</details>`,
    "",
  ].join("\n");
}

export function generateReports(params: ReportBundleInput): {
  language: ReportLanguage;
  markdown: string;
  html: string;
  playbooks: ProspectAttackPlan[];
} {
  const { lang, nicheProfile, moduleAverages, rows, pendingModules, playbooks, avgModule } =
    summarizeReportData(params);
  const { opportunities, modules } = params;
  const serviceNames = SERVICE_NAMES_BY_LANG[lang];
  const scorableTotal = Math.max(
    1,
    opportunities.records.length - opportunities.summary.unscorable
  );

  const dimTable = moduleAverages
    .map((m) => `| ${escapeMdCell(m.label)} | ${m.evaluated} | ${m.avg ?? "—"} | ${escapeMdCell(m.topGap)} |`)
    .join("\n");

  const serviceRows = (Object.keys(serviceNames) as ServiceId[])
    .map((sid) => {
      const n = opportunities.summary.top_service_demands[sid] ?? 0;
      const pctRaw =
        opportunities.summary.total_businesses > opportunities.summary.unscorable
          ? ((n / scorableTotal) * 100).toFixed(1)
          : "0.0";
      const pct = lang === "es" ? pctRaw.replace(".", ",") : pctRaw;
      return `| ${escapeMdCell(serviceNames[sid])} | ${n} | ${pct}% |`;
    })
    .join("\n");

  const topTierA = contactable(opportunities).filter((r) => r.priority_tier === "A").slice(0, 15);
  const topTierB = contactable(opportunities).filter((r) => r.priority_tier === "B").slice(0, 10);

  const tierATable =
    topTierA.length > 0
      ? topTierA
          .map(
            (r, i) =>
              `| ${i + 1} | ${escapeMdText(r.name)} | ${escapeMdText(capitalizeFirst(r.primary_category))} | ${r.opportunity_score ?? "—"} | ${escapeMdCell(r.primary_bottleneck)} | ${escapeMdCell(r.primary_service_name)} | ${escapeMdCell(r.quick_win)} | ${escapeMdText(r.outreach_angle)} |`
          )
          .join("\n")
      : opportunities.summary.tier_a > 0
        ? lang === "es"
          ? "| — | Hay negocios Tier A, pero ninguno al que se pueda contactar según el registro de contactos | — | — | — | — | — | — |"
          : "| — | There are Tier A businesses, but none to contact according to the contact log | — | — | — | — | — | — |"
      : lang === "es"
        ? "| — | Ningún prospecto alcanzó Tier A con la cobertura actual (revisa Tier B en `prospects.csv`) | — | — | — | — | — | — |"
        : "| — | No prospect reached Tier A with current coverage (see Tier B in `prospects.csv`) | — | — | — | — | — | — |";

  const tierBSection =
    topTierA.length === 0 && topTierB.length > 0
      ? lang === "es"
        ? `\n### Mejores oportunidades Tier B (muestra inicial)\n\n| # | Negocio | Rubro | Puntuación | Servicio #1 recomendado | Quick win (< 7 días) |\n|---|---|---|---:|---|---|\n${topTierB
            .map(
              (r, i) =>
                `| ${i + 1} | ${escapeMdText(r.name)} | ${escapeMdText(capitalizeFirst(r.primary_category))} | ${r.opportunity_score ?? "—"} | ${escapeMdCell(r.primary_service_name)} | ${escapeMdCell(r.quick_win)} |`
            )
            .join("\n")}\n`
        : `\n### Top Tier B opportunities (initial sample)\n\n| # | Business | Category | Score | #1 Offer / Service | Quick win (<7d) |\n|---|---|---|---:|---|---|\n${topTierB
            .map(
              (r, i) =>
                `| ${i + 1} | ${escapeMdText(r.name)} | ${escapeMdText(capitalizeFirst(r.primary_category))} | ${r.opportunity_score ?? "—"} | ${escapeMdCell(r.primary_service_name)} | ${escapeMdCell(r.quick_win)} |`
            )
            .join("\n")}\n`
      : "";

  const verifyFirstSection = verifyFirstMarkdown(opportunities.records, lang);
  const verifyFirstCount = opportunities.records.filter((r) => r.verify_first).length;
  const verifyFirstNote =
    verifyFirstCount > 0
      ? lang === "es"
        ? ` (${verifyFirstCount} para verificar primero)`
        : ` (${verifyFirstCount} to verify first)`
      : "";

  const notes = [contactLogNote(opportunities, lang), categoryNote(params.failedCategories, params.fallbackCategories, lang)].filter((n) => n !== null);
  const goldMineSection = `${notes.map((n) => `\n**${escapeMdText(n)}**\n`).join("")}${goldMineMarkdown(opportunities.records, lang)}`;
  const sheetById = new Map(opportunities.records.map((r) => [r.business_id, r.call_sheet]));
  const giftById = new Map(opportunities.records.map((r) => [r.business_id, r.gift_page]));

  const holidays = holidayNote(opportunities.upcoming_holidays, lang);
  const holidaySection = holidays ? `${escapeMdText(holidays)}\n\n` : "";

  const mermaidSection =
    playbooks.length > 0
      ? playbooks
          .map(
            (p) =>
              `### ${escapeMdText(p.name)} (Tier ${p.tier} · ${p.score ?? "—"}/100)\n\n- **${lang === "es" ? "Ventana de contacto" : "Contact window"}:** ${escapeMdCell(p.contact_window.label)} — *${escapeMdCell(p.contact_window.source_note)}*\n${giftById.get(p.business_id) ? `- **${lang === "es" ? "Página para regalarles" : "Page to give them"}:** [${giftById.get(p.business_id)}](${giftById.get(p.business_id)})\n` : ""}${callSheetMarkdown(sheetById.get(p.business_id), lang)}\n\`\`\`mermaid\n${p.mermaid}\n\`\`\`\n`
          )
          .join("\n")
      : lang === "es"
        ? "_No hay prospectos evaluables para generar diagramas._\n"
        : "_No scorable prospects available for attack diagrams._\n";

  const topServiceEntry = Object.entries(opportunities.summary.top_service_demands).sort(
    (a, b) => b[1] - a[1]
  )[0];
  const topServiceLabel = topServiceEntry
    ? serviceNames[topServiceEntry[0] as ServiceId] ?? topServiceEntry[0]
    : lang === "es"
      ? "sin demanda dominante aún"
      : "no dominant bottleneck yet";

  const leadersText =
    params.peerGroups && params.peerGroups.some((p) => p.leader_name)
      ? params.peerGroups
          .filter((p) => p.leader_name)
          .map(
            (p) =>
              `${escapeMdCell(capitalizeFirst(p.category))}: **${escapeMdText(p.leader_name ?? "—")}** (${p.peer_count})`
          )
          .join(" · ")
      : lang === "es"
        ? "No disponible (muestra insuficiente por categoría)"
        : "Unavailable (insufficient sample per category)";

  const leversRaw = params.whitespaceLevers ?? [];
  const leversList =
    leversRaw.length > 0
      ? leversRaw.map((l) => `- ${l}`).join("\n")
      : lang === "es"
        ? "- Revisa `competitor_benchmark.json` para el detalle por categoría."
        : "- See `competitor_benchmark.json` for category-level detail.";

  const sourcesLabel =
    params.sources.length > 0
      ? params.sources.map((s) => SOURCE_LABELS[s] ?? s).join(", ")
      : "public fallback";

  const unavailBreakdownParts: string[] = [];
  let totalUnavailable = 0;
  for (const [modCode, , recs] of [
    ...rows,
    ["mzm-11", "Benchmark (11)", modules.benchmark] as [string, string, AuditRecord[] | undefined],
  ]) {
    const cnt = avgModule(recs).unavailable;
    if (cnt > 0) {
      totalUnavailable += cnt;
      unavailBreakdownParts.push(`${modCode}: ${cnt}`);
    }
  }
  const unavailDetail =
    unavailBreakdownParts.length > 0
      ? lang === "es"
        ? `${totalUnavailable} (${unavailBreakdownParts.join(", ")}); llevan \`score: null\` y **no penalizan** a ningún negocio.`
        : `${totalUnavailable} (${unavailBreakdownParts.join(", ")}); carry \`score: null\` and **never penalize** a business.`
      : "0.";

  const coverageDetail =
    params.coveragePct !== undefined
      ? params.gridCellsPlanned !== undefined && params.gridCellsCompleted !== undefined
        ? `${params.coveragePct}% (${params.gridCellsCompleted}/${params.gridCellsPlanned})`
        : `${params.coveragePct}%`
      : "N/A";

  const emptyCatNote =
    params.emptyCategories && params.emptyCategories.length > 0
      ? lang === "es"
        ? `\n- **Categorías sin resultados en esta fuente:** ${params.emptyCategories.map((c) => `\`${escapeMdCell(c)}\``).join(", ")}`
        : `\n- **Empty categories in this source:** ${params.emptyCategories.map((c) => `\`${escapeMdCell(c)}\``).join(", ")}`
      : "";

  const nicheLine = nicheProfile.niche
    ? `\`${escapeMdCell(nicheProfile.niche)}\` (\`${nicheProfile.niche_type}\`)`
    : `\`general\``;

  const paidSatText =
    params.paidSaturationPct !== null && params.paidSaturationPct !== undefined
      ? `${lang === "es" ? String(params.paidSaturationPct).replace(".", ",") : String(params.paidSaturationPct)}%`
      : lang === "es"
        ? "No verificada"
        : "Unverified";

  const markdown =
    lang === "es"
      ? `# Informe MZM (Money Zone Maker) — ${escapeMdCell(params.zoneQuery)}

- **Zona analizada:** ${escapeMdCell(params.zoneQuery)} (\`${params.zoneId}\`)
- **Nicho / oferta:** ${nicheLine}
- **País / idioma de búsqueda:** ${params.countryCode} / ${params.locale}
- **Fecha de ejecución:** ${params.date}
- **Modo de ejecución:** ${params.runMode === "deep" ? "Exhaustivo (`deep`)" : "Rápido (`/quick`)"}
- **Negocios detectados (bruto → únicos → descartados):** ${params.rawCount} → ${params.dedupedCount} → ${params.discardedCount}
- **Fuentes / conectores usados:** ${sourcesLabel}

## 1. Resumen ejecutivo

Se analizaron **${params.dedupedCount} negocios únicos** en **${escapeMdCell(params.zoneQuery)}**. Resultado: **${opportunities.summary.tier_a} Tier A**, **${opportunities.summary.tier_b} Tier B**, **${opportunities.summary.tier_c} Tier C** y **${opportunities.summary.unscorable} sin score**${verifyFirstNote}. Cuello de botella dominante: **${topServiceLabel}**.
${goldMineSection}
## 2. Panorama digital de la zona

| Dimensión | Negocios evaluados | Madurez media (0–100) | Brecha más frecuente |
|---|---:|---:|---|
${dimTable}

## 3. Distribución de oportunidades y demanda por servicio

- **Tier A:** ${opportunities.summary.tier_a} · **Tier B:** ${opportunities.summary.tier_b} · **Tier C:** ${opportunities.summary.tier_c} · **Sin score:** ${opportunities.summary.unscorable}

| Servicio prioritario | Nº negocios #1 | % sobre evaluables |
|---|---:|---:|
${serviceRows}

## 4. Top prospectos prioritarios (Tier A)

| # | Negocio | Rubro | Score | Cuello de botella principal | Servicio #1 | Quick win (< 7 días) | Ángulo de contacto |
|---|---|---|---:|---|---|---|---|
${tierATable}
${tierBSection}${verifyFirstSection}
*(Detalle completo en \`opportunities.json\`, tabla filtrable en \`prospects.csv\` y vista visual en \`report.html\`.)*

## 5. Fichas de llamada y diagramas

${holidaySection}${mermaidSection}
## 6. Benchmark competitivo (\`mzm-11\`)

- **Líderes por rubro:** ${leadersText}
- **Saturación publicitaria detectada:** ${paidSatText}
${leversList}

## 7. Limitaciones y calidad de datos

- **Cobertura (\`mzm-01\`):** ${coverageDetail}${emptyCatNote}
- **Registros bloqueados/no disponibles/error (02–11):** ${unavailDetail}
- **Módulos pendientes:** ${pendingModules.length > 0 ? pendingModules.join(", ") : "Ninguno."}

## 8. Siguientes pasos

1. ${topTierA.length > 0 ? "Filtrar `prospects.csv` por `priority_tier = A` y ejecutar los playbooks de la sección 5." : "No hay ningún Tier A al que contactar: revisar Tier B en `prospects.csv` y verificar GBP/reseñas antes de escalar contacto."}
2. Abrir \`report.html\` en navegador (o como Artifact en Claude) para filtrar y revisar las secuencias visuales.
3. Opcional: configurar \`GOOGLE_PLACES_API_KEY\`, \`GOOGLE_PAGESPEED_API_KEY\`, \`META_AD_LIBRARY_TOKEN\` o \`SERPAPI_API_KEY\` para mayor cobertura.
`
      : `# MZM Report (Money Zone Maker) — ${escapeMdCell(params.zoneQuery)}

- **Zone:** ${escapeMdCell(params.zoneQuery)} (\`${params.zoneId}\`)
- **Niche / offer:** ${nicheLine}
- **Country / search locale:** ${params.countryCode} / ${params.locale}
- **Run date:** ${params.date}
- **Run mode:** ${params.runMode === "deep" ? "Exhaustive (`deep`)" : "Quick (`/quick`)"}
- **Businesses (raw → unique → discarded):** ${params.rawCount} → ${params.dedupedCount} → ${params.discardedCount}
- **Sources / connectors:** ${sourcesLabel}

## 1. Executive Summary

Audited **${params.dedupedCount} unique businesses** in **${escapeMdCell(params.zoneQuery)}**: **${opportunities.summary.tier_a} Tier A**, **${opportunities.summary.tier_b} Tier B**, **${opportunities.summary.tier_c} Tier C**, and **${opportunities.summary.unscorable} unscorable**${verifyFirstNote}. Dominant bottleneck: **${topServiceLabel}**.
${goldMineSection}
## 2. Digital Health Overview

| Dimension | Evaluated | Avg maturity (0–100) | Top gap |
|---|---:|---:|---|
${dimTable}

## 3. Opportunity Distribution & Offer Demand

- **Tier A:** ${opportunities.summary.tier_a} · **Tier B:** ${opportunities.summary.tier_b} · **Tier C:** ${opportunities.summary.tier_c} · **Unscorable:** ${opportunities.summary.unscorable}

| Priority offer / service | #1 bottleneck count | % of scorable |
|---|---:|---:|
${serviceRows}

## 4. Top Priority Prospects (Tier A)

| # | Business | Category | Score | Primary bottleneck | #1 Offer / Service | Quick win (<7d) | Outreach angle |
|---|---|---|---:|---|---|---|---|
${tierATable}
${tierBSection}${verifyFirstSection}
*(Full evidence in \`opportunities.json\`, filterable table in \`prospects.csv\`, self-contained interactive report in \`report.html\`.)*

## 5. Call sheets and diagrams

${holidaySection}${mermaidSection}
## 6. Competitive Benchmark (\`mzm-11\`)

- **Category leaders:** ${leadersText}
- **Ad saturation:** ${paidSatText}
${leversList}

## 7. Data Quality & Limitations

- **Extraction coverage (\`mzm-01\`):** ${coverageDetail}${emptyCatNote}
- **Blocked/unavailable/error records (02–11):** ${unavailDetail}
- **Pending enrichment modules:** ${pendingModules.length > 0 ? pendingModules.join(", ") : "None."}

## 8. Next Steps

1. ${topTierA.length > 0 ? "Filter `prospects.csv` by `priority_tier = A` and run the Section 5 playbooks." : "No Tier A business to contact: review Tier B in `prospects.csv` and verify GBP/reviews before outreach."}
2. Open \`report.html\` locally (or render it as an Artifact in Claude) to filter prospects and copy Mermaid blocks.
3. Optional: configure \`GOOGLE_PLACES_API_KEY\`, \`GOOGLE_PAGESPEED_API_KEY\`, \`META_AD_LIBRARY_TOKEN\`, or \`SERPAPI_API_KEY\` for deeper coverage.
`;

  const html = generateHtmlReport({
    zoneQuery: params.zoneQuery,
    zoneId: params.zoneId,
    countryCode: params.countryCode,
    locale: params.locale,
    date: params.date,
    runMode: params.runMode,
    reportLanguage: lang,
    nicheProfile,
    rawCount: params.rawCount,
    dedupedCount: params.dedupedCount,
    discardedCount: params.discardedCount,
    coveragePct: params.coveragePct,
    gridCellsCompleted: params.gridCellsCompleted,
    gridCellsPlanned: params.gridCellsPlanned,
    sources: params.sources,
    opportunities,
    businesses: params.businesses,
    moduleAverages: moduleAverages.map((m) => ({ ...m, unavailable: m.unavailable + m.unobserved })),
    playbooks,
    pendingModules: pendingModules.map((p) => p.replace(/`/g, "")),
    paidSaturationPct: params.paidSaturationPct,
    notes,
  });

  return { language: lang, markdown, html, playbooks };
}
