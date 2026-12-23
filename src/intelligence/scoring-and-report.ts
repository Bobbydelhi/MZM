import { SERVICE_NAMES_ES } from "../types.js";
import type {
  AuditRecord,
  BusinessBase,
  OpportunitiesEnvelope,
  OpportunityRecord,
  PriorityTier,
  RunMode,
  ServiceId,
} from "../types.js";
import { isoNow } from "../utils.js";

function mapById(records: AuditRecord[] | undefined): Map<string, AuditRecord> {
  return new Map((records ?? []).map((r) => [r.business_id, r]));
}

function usableScore(r: AuditRecord | undefined): number | null {
  if (!r || r.status === "blocked" || r.status === "unavailable" || r.status === "error") {
    return null;
  }
  return typeof r.score === "number" ? r.score : null;
}

function escapeMdCell(value: string | number | null | undefined): string {
  return String(value ?? "—")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim();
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

const BOTTLENECK_LABELS_ES: Record<ServiceId, string> = {
  reputation_reviews: "Reputación o volumen de reseñas insuficiente para generar confianza",
  gbp_local_seo: "Baja visibilidad en Google Maps / ficha incompleta frente a su zona",
  lead_web_conversion: "Web inexistente, sin versión móvil clara o sin captura de leads/cita",
  ai_whatsapp_automation: "Gestión manual de consultas, reservas o seguimiento con fuga de leads",
  social_content: "Redes inactivas o activos visuales pobres frente a competidores locales",
  paid_ads: "Ausencia de captación pagada teniendo ya bases digitales sólidas",
};

const QUICK_WINS_ES: Record<ServiceId, string> = {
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

const GAP_LABELS_ES: Record<string, string> = {
  no_website: "Sin sitio web propio",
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

const SOURCE_LABELS_ES: Record<string, string> = {
  tier1_google_places_api: "Google Places API (Tier 1)",
  tier2_serpapi_google_maps: "SerpAPI Google Maps (Tier 2)",
  tier3_osm_overpass_public: "OpenStreetMap Overpass multi-mirror (Tier 3)",
  tier3_osm_nominatim_poi: "OpenStreetMap Nominatim POI fallback (Tier 3)",
};

/**
 * MZM-12: Deterministic opportunity scoring, bottleneck service packaging,
 * and tailored Spanish outreach copy.
 */
export function scoreAndPackageOffers(
  zoneId: string,
  runMode: RunMode,
  businesses: BusinessBase[],
  modules: RunModulesBundle
): OpportunitiesEnvelope {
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
  const demandCount: Record<string, number> = {};
  let tierA = 0;
  let tierB = 0;
  let tierC = 0;
  let unscorable = 0;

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

    // Derived modules (09, 10) contribute lightly to maturity without masking missing primary sources
    const allObserved = [...primaryObserved];
    const funnelScore = usableScore(funnel);
    const autoScore = usableScore(auto);
    if (funnelScore !== null) {
      allObserved.push({ id: "funnel", score: funnelScore, weight: 0.7, conf: funnel?.confidence ?? 0.6 });
    }
    if (autoScore !== null) {
      // mzm-10 score is automation maturity (higher = more automated), same polarity as other modules
      allObserved.push({ id: "auto", score: autoScore, weight: 0.6, conf: auto?.confidence ?? 0.6 });
    }

    const limitations: string[] = [];
    const checkLim = (label: string, r: AuditRecord | undefined) => {
      if (r && (r.status === "blocked" || r.status === "unavailable" || r.status === "error")) {
        limitations.push(`${label}: ${r.status}`);
      }
    };
    checkLim("mzm-02", gbp);
    checkLim("mzm-03", web);
    checkLim("mzm-04", seo);
    checkLim("mzm-05", rep);
    checkLim("mzm-06", social);
    checkLim("mzm-07", visual);
    checkLim("mzm-08", paid);
    checkLim("mzm-09", funnel);
    checkLim("mzm-10", auto);
    checkLim("mzm-11", bench);

    // Require at least 3 usable PRIMARY audit modules (02–08) to score reliably
    if (primaryObserved.length < 3) {
      unscorable++;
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
        primary_bottleneck: "Datos insuficientes para priorizar con rigor",
        primary_service_id: null,
        primary_service_name: null,
        secondary_service_ids: [],
        quick_win: "Completar auditoría manual o activar conectores API Tier 1/2",
        estimated_impact: "low",
        outreach_angle_es:
          "No hay suficiente evidencia pública verificada para redactar un ángulo de contacto.",
        evidence_gaps_summary: [],
        limitations,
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

    // Buying signal / business vitality (0–100)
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
    if (biz.is_chain_suspected) buyingSignal = Math.max(20, buyingSignal - 15);
    buyingSignal = Math.max(0, Math.min(100, buyingSignal));

    const benchScore = usableScore(bench);
    const lagComponent = benchScore !== null ? 100 - benchScore : 100 - digitalMaturity;
    const oppScore = Math.max(
      0,
      Math.min(
        100,
        Math.round((100 - digitalMaturity) * 0.55 + buyingSignal * 0.3 + lagComponent * 0.15)
      )
    );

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

    // Bottleneck Selection Hierarchy aligned strictly with service-catalog.md
    const gbpScore = usableScore(gbp);
    const webScore = usableScore(web);
    const seoScore = usableScore(seo);
    const repScore = usableScore(rep);
    const socialScore = usableScore(social);
    const visualScore = usableScore(visual);
    const hasCriticalRep = Boolean(rep?.gaps.some((g) => g.severity === "critical"));
    const noWebsite = web?.status === "not_found" || web?.signals?.has_own_domain === false;
    const hasUnansweredPain = Boolean(funnel?.signals?.verified_response_pain);

    const rankedCandidates: Array<{ id: ServiceId; weight: number }> = [];
    // 1. Trust / broken reputation
    if (hasCriticalRep || (repScore !== null && repScore < 45)) {
      rankedCandidates.push({ id: "reputation_reviews", weight: 95 });
    }
    // 2. Discoverability (Maps / Local SEO)
    if (
      gbp?.status === "not_found" ||
      (gbpScore !== null && gbpScore < 55) ||
      (seoScore !== null && seoScore < 50)
    ) {
      rankedCandidates.push({ id: "gbp_local_seo", weight: gbp?.status === "not_found" ? 94 : 84 });
    }
    // 3. Leaky bucket (no website or weak conversion)
    if (noWebsite || (webScore !== null && webScore < 55)) {
      rankedCandidates.push({ id: "lead_web_conversion", weight: noWebsite ? 92 : 82 });
    }
    // 4. Manual response / automation bottleneck
    if (
      hasUnansweredPain ||
      (funnelScore !== null && funnelScore < 55) ||
      (autoScore !== null && autoScore < 40)
    ) {
      rankedCandidates.push({ id: "ai_whatsapp_automation", weight: hasUnansweredPain ? 89 : 74 });
    }
    // 5. Visual differentiation & social cadence
    if ((socialScore !== null && socialScore < 50) || (visualScore !== null && visualScore < 50)) {
      rankedCandidates.push({ id: "social_content", weight: 64 });
    }
    // 6. Ready to scale via paid ads — NEVER #1 without verified healthy website and trust
    const paidChecked = paid?.status === "ok" || paid?.status === "partial";
    const paidEligibleFirst =
      webScore !== null &&
      webScore >= 55 &&
      !noWebsite &&
      !hasCriticalRep &&
      (repScore === null || repScore >= 45);
    if (paidChecked && paid?.signals?.has_active_ads !== true) {
      rankedCandidates.push({
        id: "paid_ads",
        weight: paidEligibleFirst ? 60 : 30,
      });
    }

    if (rankedCandidates.length === 0) {
      rankedCandidates.push({ id: "ai_whatsapp_automation", weight: 50 });
    }
    rankedCandidates.sort((a, b) => b.weight - a.weight);

    const primaryServiceId = rankedCandidates[0].id;
    const secondaryServiceIds = rankedCandidates
      .slice(1)
      .map((c) => c.id)
      .filter((id, idx, arr) => id !== primaryServiceId && arr.indexOf(id) === idx)
      .slice(0, 2);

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
        const esLabel = GAP_LABELS_ES[topGap.gap_id] ?? topGap.summary;
        evidenceSummary.push(`${label}: ${esLabel}`);
      }
      if (evidenceSummary.length >= 4) break;
    }

    const strengthText =
      ratingVal !== null && reviews !== null && reviews >= 10 && ratingVal >= 4.2
        ? `su buena reputación en Google (${ratingVal.toFixed(1)}★ y ${reviews} reseñas)`
        : biz.address
          ? `su presencia física local (${biz.primary_category})`
          : `su actividad como ${biz.primary_category}`;

    // Preserve proper capitalization ("Google Maps") instead of calling .toLowerCase()
    const bottleneckText = BOTTLENECK_LABELS_ES[primaryServiceId];
    const bottleneckLowerFirst =
      bottleneckText.charAt(0).toLowerCase() + bottleneckText.slice(1);
    const outreachAngleEs = `Destaca por ${strengthText}, aunque tiene margen inmediato de mejora por ${bottleneckLowerFirst}.`;

    records.push({
      business_id: biz.business_id,
      name: biz.name,
      primary_category: biz.primary_category,
      status: "ok",
      opportunity_score: oppScore,
      priority_tier: tier,
      digital_maturity_score: digitalMaturity,
      buying_signal_score: buyingSignal,
      data_confidence: dataConfidence,
      primary_bottleneck: bottleneckText,
      primary_service_id: primaryServiceId,
      primary_service_name: SERVICE_NAMES_ES[primaryServiceId],
      secondary_service_ids: secondaryServiceIds,
      quick_win: QUICK_WINS_ES[primaryServiceId],
      estimated_impact: oppScore >= 70 ? "high" : oppScore >= 50 ? "medium" : "low",
      outreach_angle_es: outreachAngleEs,
      evidence_gaps_summary: evidenceSummary,
      limitations,
    });
  }

  const tierOrder: Record<PriorityTier, number> = { A: 0, B: 1, C: 2, unscorable: 3 };
  records.sort(
    (a, b) =>
      tierOrder[a.priority_tier] - tierOrder[b.priority_tier] ||
      (b.opportunity_score ?? -1) - (a.opportunity_score ?? -1) ||
      a.name.localeCompare(b.name)
  );

  return {
    module_id: "mzm-12-diagnosis-offer-scoring",
    schema_version: "1.0",
    zone_id: zoneId,
    run_mode: runMode,
    report_language: "es",
    captured_at: isoNow(),
    records,
    summary: {
      total_businesses: businesses.length,
      tier_a: tierA,
      tier_b: tierB,
      tier_c: tierC,
      unscorable,
      top_service_demands: demandCount,
      warnings: [],
    },
  };
}

function capitalizeFirst(value: string): string {
  const s = value.trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/**
 * Populate the Spanish executive report matching skills/mzm-orchestrator/assets/report-template.md.
 */
export function generateSpanishReport(params: {
  zoneQuery: string;
  zoneId: string;
  countryCode: string;
  locale: string;
  date: string;
  runMode: RunMode;
  rawCount: number;
  dedupedCount: number;
  discardedCount: number;
  gridCellsCompleted?: number;
  gridCellsPlanned?: number;
  coveragePct?: number;
  emptyCategories?: string[];
  sources: string[];
  opportunities: OpportunitiesEnvelope;
  modules: RunModulesBundle;
  peerGroups?: Array<{
    category: string;
    peer_count: number;
    leader_name: string | null;
  }>;
  whitespaceLeversEs?: string[];
  paidSaturationPct?: number | null;
}): string {
  const { opportunities, modules } = params;
  const scorableTotal = Math.max(
    1,
    opportunities.records.length - opportunities.summary.unscorable
  );

  const avgModule = (
    recs: AuditRecord[] | undefined
  ): { count: number; unavailableCount: number; avg: string; topGap: string } => {
    const all = recs ?? [];
    const usable = all.filter(
      (r) =>
        r.status !== "blocked" &&
        r.status !== "unavailable" &&
        r.status !== "error" &&
        typeof r.score === "number"
    );
    const unavailableCount = all.filter(
      (r) => r.status === "blocked" || r.status === "unavailable" || r.status === "error"
    ).length;
    if (usable.length === 0) {
      return { count: 0, unavailableCount, avg: "—", topGap: "Sin datos en esta ejecución" };
    }
    const avg = Math.round(usable.reduce((acc, r) => acc + (r.score ?? 0), 0) / usable.length);
    const gapCounts = new Map<string, number>();
    for (const r of usable) {
      for (const g of r.gaps) {
        gapCounts.set(g.gap_id, (gapCounts.get(g.gap_id) ?? 0) + 1);
      }
    }
    const top = Array.from(gapCounts.entries()).sort((a, b) => b[1] - a[1])[0];
    const topLabel = top ? `${GAP_LABELS_ES[top[0]] ?? top[0]} (${top[1]})` : "Ninguna crítica";
    return { count: usable.length, unavailableCount, avg: `${avg}`, topGap: topLabel };
  };

  const rows: Array<[string, string, AuditRecord[] | undefined]> = [
    ["mzm-02", "Google Business Profile (02)", modules.gbp],
    ["mzm-03", "Web y Conversión (03)", modules.web],
    ["mzm-04", "SEO Local y NAP (04)", modules.seo],
    ["mzm-05", "Reputación y Reseñas (05)", modules.reputation],
    ["mzm-06", "Redes Sociales (06)", modules.social],
    ["mzm-07", "Contenido Visual (07)", modules.visual],
    ["mzm-08", "Publicidad Digital (08)", modules.paid],
    ["mzm-09", "Captación, Leads y Seguimiento (09)", modules.funnel],
    ["mzm-10", "Automatización e IA Operativa (10)", modules.automation],
  ];

  const dimTable = rows
    .map(([, label, recs]) => {
      const s = avgModule(recs);
      return `| ${escapeMdCell(label)} | ${s.count} | ${s.avg} | ${escapeMdCell(s.topGap)} |`;
    })
    .join("\n");

  const serviceRows = (Object.keys(SERVICE_NAMES_ES) as ServiceId[])
    .map((sid) => {
      const n = opportunities.summary.top_service_demands[sid] ?? 0;
      const pct = (
        opportunities.summary.total_businesses > opportunities.summary.unscorable
          ? ((n / scorableTotal) * 100).toFixed(1)
          : "0.0"
      ).replace(".", ",");
      return `| ${escapeMdCell(SERVICE_NAMES_ES[sid])} | ${n} | ${pct}% |`;
    })
    .join("\n");

  const topTierA = opportunities.records.filter((r) => r.priority_tier === "A").slice(0, 15);
  const topTierB = opportunities.records.filter((r) => r.priority_tier === "B").slice(0, 10);
  const tierATable =
    topTierA.length > 0
      ? topTierA
          .map(
            (r, i) =>
              `| ${i + 1} | ${escapeMdCell(r.name)} | ${escapeMdCell(capitalizeFirst(r.primary_category))} | ${r.opportunity_score ?? "—"} | ${escapeMdCell(r.primary_bottleneck)} | ${escapeMdCell(r.primary_service_name)} | ${escapeMdCell(r.quick_win)} | ${escapeMdCell(r.outreach_angle_es)} |`
          )
          .join("\n")
      : "| — | Ningún prospecto alcanzó Tier A con la cobertura actual (revisa Tier B en `prospects.csv`) | — | — | — | — | — | — |";

  const tierBSection =
    topTierA.length === 0 && topTierB.length > 0
      ? `\n### Mejores oportunidades Tier B (muestra para prospección inicial)\n\n| # | Negocio | Rubro | Puntuación | Servicio #1 recomendado | Quick win (< 7 días) |\n|---|---|---|---:|---|---|\n${topTierB
          .map(
            (r, i) =>
              `| ${i + 1} | ${escapeMdCell(r.name)} | ${escapeMdCell(capitalizeFirst(r.primary_category))} | ${r.opportunity_score ?? "—"} | ${escapeMdCell(r.primary_service_name)} | ${escapeMdCell(r.quick_win)} |`
          )
          .join("\n")}\n`
      : "";

  const topServiceEntry = Object.entries(opportunities.summary.top_service_demands).sort(
    (a, b) => b[1] - a[1]
  )[0];
  const topServiceLabel = topServiceEntry
    ? SERVICE_NAMES_ES[topServiceEntry[0] as ServiceId] ?? topServiceEntry[0]
    : "sin demanda dominante aún";

  const leadersText =
    params.peerGroups && params.peerGroups.some((p) => p.leader_name)
      ? params.peerGroups
          .filter((p) => p.leader_name)
          .map(
            (p) =>
              `${escapeMdCell(capitalizeFirst(p.category))}: **${escapeMdCell(p.leader_name)}** (${p.peer_count} ${p.peer_count === 1 ? "negocio" : "negocios"})`
          )
          .join(" · ")
      : "No disponible (muestra insuficiente por categoría)";

  const leversList =
    params.whitespaceLeversEs && params.whitespaceLeversEs.length > 0
      ? params.whitespaceLeversEs.map((l) => `- ${l}`).join("\n")
      : "- Revisa `competitor_benchmark.json` para el detalle por categoría.";

  const sourcesLabel =
    params.sources.length > 0
      ? params.sources.map((s) => SOURCE_LABELS_ES[s] ?? s).join(", ")
      : "fallback público";

  const missingModules: string[] = [];
  if (!modules.seo?.length) missingModules.push("`mzm-04` (SEO local/NAP)");
  if (!modules.social?.length) missingModules.push("`mzm-06` (redes sociales)");
  if (!modules.visual?.length) missingModules.push("`mzm-07` (contenido visual)");

  const unavailBreakdownParts: string[] = [];
  let totalUnavailable = 0;
  for (const [modCode, , recs] of [...rows, ["mzm-11", "Benchmark (11)", modules.benchmark] as [string, string, AuditRecord[] | undefined]]) {
    const cnt = avgModule(recs).unavailableCount;
    if (cnt > 0) {
      totalUnavailable += cnt;
      unavailBreakdownParts.push(`${modCode}: ${cnt}`);
    }
  }
  const unavailDetail =
    unavailBreakdownParts.length > 0
      ? `${totalUnavailable} (${unavailBreakdownParts.join(", ")}); llevan \`score: null\` y **no penalizan** a ningún negocio.`
      : "0.";

  const coverageDetail =
    params.coveragePct !== undefined
      ? params.gridCellsPlanned !== undefined && params.gridCellsCompleted !== undefined
        ? `${params.coveragePct}% (${params.gridCellsCompleted}/${params.gridCellsPlanned} consultas/celdas)`
        : `${params.coveragePct}%`
      : "N/A";

  const emptyCatNote =
    params.emptyCategories && params.emptyCategories.length > 0
      ? `\n- **Categorías sin resultados en esta fuente:** ${params.emptyCategories.map((c) => `\`${escapeMdCell(c)}\``).join(", ")}`
      : "";

  const firstStepText =
    opportunities.summary.tier_a > 0
      ? "Filtrar `prospects.csv` por `priority_tier = A` y contactar empezando por los casos con `quick_win` más directo."
      : "Ningún negocio alcanzó Tier A (requiere confianza ≥ 0,55): filtrar `prospects.csv` por `priority_tier = B` (y verificar reseñas/GBP manualmente o con `GOOGLE_PLACES_API_KEY`) antes de contactar.";

  return `# Informe MZM (Money Zone Maker) — ${escapeMdCell(params.zoneQuery)}

- **Zona analizada:** ${escapeMdCell(params.zoneQuery)} (\`${params.zoneId}\`)
- **País / idioma de búsqueda:** ${params.countryCode} / ${params.locale}
- **Fecha de ejecución:** ${params.date}
- **Modo de ejecución:** ${params.runMode === "deep" ? "Exhaustivo (`deep`)" : "Rápido (`/quick`)"}
- **Negocios detectados (bruto → únicos → descartados):** ${params.rawCount} → ${params.dedupedCount} → ${params.discardedCount}
- **Fuentes / conectores usados:** ${sourcesLabel}

## 1. Resumen ejecutivo

Se analizaron **${params.dedupedCount} negocios únicos** en **${escapeMdCell(params.zoneQuery)}**. Se identificaron **${opportunities.summary.tier_a} prospectos Tier A** (alta oportunidad con evidencia verificada), **${opportunities.summary.tier_b} Tier B**, **${opportunities.summary.tier_c} Tier C** y **${opportunities.summary.unscorable} sin datos suficientes**. El cuello de botella comercial más frecuente en la zona apunta a **${topServiceLabel}**.

## 2. Panorama digital de la zona

| Dimensión | Negocios evaluados | Madurez media (0–100) | Brecha más frecuente |
|---|---:|---:|---|
${dimTable}

## 3. Distribución de oportunidades y demanda por servicio

- **Prioridad A (Alta / listo para contactar):** ${opportunities.summary.tier_a} negocios
- **Prioridad B (Media):** ${opportunities.summary.tier_b} negocios
- **Prioridad C (Baja / maduro o bajo potencial):** ${opportunities.summary.tier_c} negocios
- **Sin datos suficientes / bloqueados:** ${opportunities.summary.unscorable} negocios

| Servicio digital prioritario | Nº negocios donde es cuello de botella #1 | % sobre evaluables |
|---|---:|---:|
${serviceRows}

## 4. Top prospectos prioritarios (Tier A)

| # | Negocio | Rubro | Puntuación | Cuello de botella principal | Servicio #1 recomendado | Quick win (< 7 días) | Ángulo de contacto |
|---|---|---|---:|---|---|---|---|
${tierATable}
${tierBSection}
*(El listado completo filtrable se entrega en \`prospects.csv\` y el detalle con evidencias en \`opportunities.json\`.)*

## 5. Benchmark competitivo de la zona (\`mzm-11\`)

- **Líderes digitales por rubro:** ${leadersText}
- **Saturación publicitaria detectada:** ${params.paidSaturationPct !== null && params.paidSaturationPct !== undefined ? `${String(params.paidSaturationPct).replace(".", ",")}%` : "No verificada"}
${leversList}

## 6. Limitaciones, cobertura y calidad de datos

- **Cobertura de extracción (\`mzm-01\`):** ${coverageDetail}${emptyCatNote}
- **Registros bloqueados/no disponibles/error (suma en módulos 02–11):** ${unavailDetail}
- **Módulos opcionales pendientes de enriquecimiento:** ${missingModules.length > 0 ? missingModules.join(", ") : "Ninguno — los 10 módulos de auditoría están presentes."}

## 7. Siguientes pasos recomendados

1. ${firstStepText}
2. Usar **${topServiceLabel}** como oferta gancho principal para la prospección en ${escapeMdCell(params.zoneQuery)}.
3. Para mayor profundidad en futuras ejecuciones, configura opcionalmente \`GOOGLE_PLACES_API_KEY\`, \`GOOGLE_PAGESPEED_API_KEY\`, \`META_AD_LIBRARY_TOKEN\` o \`SERPAPI_API_KEY\`.
`;
}
