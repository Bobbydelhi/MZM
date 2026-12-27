import { classifyNiche } from "../niche.js";
import type { AuditRecord, BusinessBase, EvidenceItem, GapItem } from "../types.js";
import { isoNow } from "../utils.js";
import { isWebsiteUnobserved } from "./website-absence.js";

function byIdMap(records: AuditRecord[] | undefined): Map<string, AuditRecord> {
  return new Map((records ?? []).map((r) => [r.business_id, r]));
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(1))
    : sorted[mid];
}

function normalizeCategory(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * MZM-09: Lead Capture, Customer Journey & Follow-Up Analyzer (multi-niche)
 * Returns status='unavailable' (score=null) when no real Phase 2 evidence exists
 * so blocked/unavailable businesses are never penalized downstream.
 */
export function analyzeFunnelBatch(
  businesses: BusinessBase[],
  modules: {
    gbp?: AuditRecord[];
    web?: AuditRecord[];
    reputation?: AuditRecord[];
    social?: AuditRecord[];
    paid?: AuditRecord[];
  },
  options?: { niche?: string | null }
): AuditRecord[] {
  const nicheProfile = classifyNiche(options?.niche);
  const gbpMap = byIdMap(modules.gbp);
  const webMap = byIdMap(modules.web);
  const repMap = byIdMap(modules.reputation);
  const socialMap = byIdMap(modules.social);

  return businesses.map((biz) => {
    const now = isoNow();
    const gbp = gbpMap.get(biz.business_id);
    const web = webMap.get(biz.business_id);
    const rep = repMap.get(biz.business_id);
    const social = socialMap.get(biz.business_id);

    const webUsable = web?.status === "ok" || web?.status === "not_found";
    const gbpUsable = gbp?.status === "ok" || gbp?.status === "partial";
    const repUsable = rep?.status === "ok" || rep?.status === "partial";
    const socialUsable = social?.status === "ok" || social?.status === "partial";

    if (!webUsable && !gbpUsable && !repUsable && !socialUsable) {
      return {
        business_id: biz.business_id,
        status: "unavailable",
        score: null,
        confidence: 0.2,
        signals: { contact_channels: [], lead_leakage_risk: null },
        gaps: [],
        evidence: [
          {
            evidence_id: "ev_1",
            source: "mzm_09_cross_signal_synthesis",
            observed_at: now,
            note: "Insufficient verified Phase 2 evidence (web/GBP/reviews/social blocked or unavailable).",
          },
        ],
      };
    }

    const channels: string[] = [];
    if (biz.phone_e164) channels.push("phone");
    if (biz.whatsapp_url || web?.signals?.has_whatsapp || gbp?.signals?.has_whatsapp_link)
      channels.push("whatsapp");
    if (Number(web?.signals?.form_count ?? 0) > 0) channels.push("web_form");
    const bookingTools = Array.isArray(web?.signals?.booking_tools_detected)
      ? (web!.signals.booking_tools_detected as string[])
      : [];
    if (bookingTools.length > 0) channels.push("online_booking");
    if (biz.public_email || web?.signals?.public_email_detected) channels.push("email");

    const mergedSocials = {
      ...(biz.social_links_raw ?? {}),
      ...((web?.signals?.social_links_detected as Record<string, string>) ?? {}),
    };
    if (Object.keys(mergedSocials).length > 0 || socialUsable) {
      channels.push("social_dm");
    }

    const crmTools = Array.isArray(web?.signals?.crm_or_chat_detected)
      ? (web!.signals.crm_or_chat_detected as string[])
      : [];
    const analytics = Array.isArray(web?.signals?.analytics_detected)
      ? (web!.signals.analytics_detected as string[])
      : [];
    const formFields = Number(web?.signals?.first_form_fields ?? 0);
    const hasAfterHoursCapture =
      channels.includes("online_booking") ||
      channels.includes("web_form") ||
      channels.includes("whatsapp") ||
      crmTools.length > 0;

    const painSignals = Array.isArray(rep?.signals?.operational_pain_signals)
      ? (rep!.signals.operational_pain_signals as string[])
      : [];
    const hasUnansweredPain =
      painSignals.includes("unanswered_phone") ||
      painSignals.includes("slow_reply") ||
      painSignals.includes("booking_friction") ||
      painSignals.includes("wrong_hours");

    const gaps: GapItem[] = [];
    let score = 0;

    if (channels.length >= 4) score += 35;
    else if (channels.length >= 2) score += 22;
    else if (channels.length === 1) score += 10;

    if (webUsable) {
      if (bookingTools.length > 0) score += 25;
      else {
        gaps.push({
          gap_id: "no_booking_system",
          severity: "high",
          summary: "No automated online booking/scheduling platform detected.",
          evidence_ref: "ev_1",
        });
      }

      if (crmTools.length > 0 || analytics.length > 0) score += 20;
      else {
        gaps.push({
          gap_id: "no_crm_or_tracking",
          severity: "medium",
          summary: "No visible CRM, live chat widget, or GA4/GTM attribution detected.",
          evidence_ref: "ev_1",
        });
      }

      if (formFields > 5) {
        gaps.push({
          gap_id: "high_contact_friction",
          severity: "medium",
          summary: `Primary contact form requests ${formFields} fields, adding mobile friction.`,
          evidence_ref: "ev_1",
        });
      } else if (channels.includes("web_form") || channels.includes("whatsapp")) {
        score += 10;
      }
    }

    if (!hasAfterHoursCapture) {
      if (webUsable) {
        gaps.push({
          gap_id: "no_after_hours_capture",
          severity: "high",
          summary: "No clear after-hours lead capture path (form, WhatsApp, or online booking).",
          evidence_ref: "ev_1",
        });
      }
    } else {
      score += 10;
    }

    if (hasUnansweredPain) {
      score = Math.max(0, score - 20);
      gaps.push({
        gap_id: "verified_unanswered_calls",
        severity: "critical",
        summary: "Negative reviews confirm unanswered phone calls, slow replies, or booking/hours friction.",
        evidence_ref: "ev_1",
      });
    }

    const webMissingOsmOnly = web?.status === "not_found" && web?.signals?.missing_from_osm_only === true;
    const observableMax = webUsable ? 100 : 45;
    const finalScore = Math.max(
      0,
      Math.min(100, webUsable ? score : Math.round((score / observableMax) * 100))
    );

    const leakageRisk =
      hasUnansweredPain
        ? "critical"
        : webMissingOsmOnly && !gbpUsable && !repUsable
          ? "medium"
          : !hasAfterHoursCapture && webUsable && !webMissingOsmOnly
            ? "critical"
            : !webUsable || webMissingOsmOnly
              ? "medium"
              : channels.length <= 2 || bookingTools.length === 0
                ? "high"
                : "low";

    const evidence: EvidenceItem[] = [
      {
        evidence_id: "ev_1",
        source: "mzm_09_cross_signal_synthesis",
        observed_at: now,
        note: `Channels: ${channels.join(", ") || "none"}. Booking: ${bookingTools.join(", ") || "none"}. CRM/Chat: ${crmTools.join(", ") || "none"}. Web usable: ${webUsable}${webMissingOsmOnly ? " (OSM-only, unverified web absence)" : ""}.`,
      },
    ];

    return {
      business_id: biz.business_id,
      status: webUsable && !webMissingOsmOnly ? "ok" : "partial",
      score: finalScore,
      confidence: webUsable && !webMissingOsmOnly ? 0.82 : webMissingOsmOnly ? 0.42 : 0.48,
      signals: {
        contact_channels: channels,
        has_after_hours_capture: hasAfterHoursCapture,
        form_field_count: formFields,
        booking_tools_detected: bookingTools,
        crm_or_chat_detected: crmTools,
        analytics_detected: analytics,
        verified_response_pain: hasUnansweredPain,
        lead_leakage_risk: leakageRisk,
        niche: nicheProfile.niche,
        niche_type: nicheProfile.niche_type,
      },
      gaps,
      evidence,
    };
  });
}

/**
 * MZM-10: Operational Leverage & Automation Opportunities (multi-niche: tech & non-tech)
 * Note: score = operational/automation maturity (LOW score = manual workflow = HIGH opportunity).
 */
export function analyzeAutomationBatch(
  businesses: BusinessBase[],
  modules: {
    gbp?: AuditRecord[];
    web?: AuditRecord[];
    reputation?: AuditRecord[];
    funnel?: AuditRecord[];
  },
  options?: { niche?: string | null; reportLanguage?: "en" | "es" }
): AuditRecord[] {
  const nicheProfile = classifyNiche(options?.niche);
  const gbpMap = byIdMap(modules.gbp);
  const webMap = byIdMap(modules.web);
  const repMap = byIdMap(modules.reputation);
  const funnelMap = byIdMap(modules.funnel);

  return businesses.map((biz) => {
    const now = isoNow();
    const gbp = gbpMap.get(biz.business_id);
    const web = webMap.get(biz.business_id);
    const rep = repMap.get(biz.business_id);
    const funnel = funnelMap.get(biz.business_id);

    const hasAnySource =
      web?.status === "ok" ||
      web?.status === "not_found" ||
      gbp?.status === "ok" ||
      gbp?.status === "partial" ||
      rep?.status === "ok" ||
      rep?.status === "partial" ||
      funnel?.status === "ok" ||
      funnel?.status === "partial";

    if (!hasAnySource) {
      return {
        business_id: biz.business_id,
        status: "unavailable",
        score: null,
        confidence: 0.2,
        signals: { automation_maturity: null, top_automations: [] },
        gaps: [],
        evidence: [
          {
            evidence_id: "ev_1",
            source: "mzm_10_workflow_synthesis",
            observed_at: now,
            note: "No verified Phase 2/funnel evidence available to assess operational automation.",
          },
        ],
      };
    }

    const catNorm = normalizeCategory(biz.primary_category);
    const isAppointmentVertical =
      /dent|odontol|ortodon|clin|fisio|osteop|physio|medic|doctor|salud|estet|bellez|beauty|peluq|salon|barber|spa|vet|psicol|abogad|law|attorney|gimnas|gym|fitness|hair_care/.test(
        catNorm
      );
    const isQuoteVertical =
      /taller|auto|repair|reform|construc|builder|fontan|plumb|electric|agencia|inmob|real_estate/.test(
        catNorm
      );
    const isHospitality = /restaur|cafe|coffee|bar|hotel|gastro|bakery|panad/.test(catNorm);

    const bookingTools = Array.isArray(funnel?.signals?.booking_tools_detected)
      ? (funnel!.signals.booking_tools_detected as string[])
      : Array.isArray(web?.signals?.booking_tools_detected)
        ? (web!.signals.booking_tools_detected as string[])
        : [];
    const crmTools = Array.isArray(funnel?.signals?.crm_or_chat_detected)
      ? (funnel!.signals.crm_or_chat_detected as string[])
      : Array.isArray(web?.signals?.crm_or_chat_detected)
        ? (web!.signals.crm_or_chat_detected as string[])
        : [];
    const hasWhatsapp = Boolean(
      biz.whatsapp_url || web?.signals?.has_whatsapp || gbp?.signals?.has_whatsapp_link
    );
    const reviewCount =
      typeof rep?.signals?.google_review_count === "number"
        ? (rep!.signals.google_review_count as number)
        : biz.review_count_raw ?? null;
    const lowReviews = reviewCount !== null && reviewCount < 40;
    const hasUnansweredPain = Boolean(funnel?.signals?.verified_response_pain);

    const outLang = options?.reportLanguage ?? "en";
    const candidates: Array<{
      workflow_id: string;
      title: string;
      impact: "high" | "medium" | "low";
      complexity: "low" | "medium" | "high";
      reason: string;
    }> = [];
    const gaps: GapItem[] = [];

    // 100-pt maturity rubric: Booking/Quote (30, web) + FAQ/Chat (25, web) + WhatsApp (20) + Review loop (25, rep)
    const webUsable = web?.status === "ok" || web?.status === "not_found";
    let maturity = 0;
    let observableMax = 20; // WhatsApp channel is always observable via GBP/base/web

    if (webUsable) {
      observableMax += 55; // Booking/Quote (30) + FAQ/Chat (25)
      if (bookingTools.length > 0) {
        maturity += 30;
      } else if (isAppointmentVertical || isHospitality) {
        candidates.push({
          workflow_id: "auto_booking_reminders",
          title:
            outLang === "es"
              ? "Reserva automática y recordatorios por WhatsApp (anti no-show)"
              : "Automated online booking and WhatsApp reminders (anti no-show)",
          impact: "high",
          complexity: "low",
          reason: "Appointment/hospitality vertical with no online booking tool detected.",
        });
        gaps.push({
          gap_id: "manual_booking_only",
          severity: "high",
          summary: "Appointments appear to rely on manual phone/DM coordination.",
          evidence_ref: "ev_1",
        });
      } else if (isQuoteVertical) {
        candidates.push({
          workflow_id: "quote_intake_flow",
          title:
            outLang === "es"
              ? "Cualificación automática de presupuestos por WhatsApp/formulario"
              : "Automated quote qualification via WhatsApp/form",
          impact: "high",
          complexity: "low",
          reason: "Quote-driven vertical benefits from pre-collecting specs/photos before quoting.",
        });
        gaps.push({
          gap_id: "manual_quote_triage",
          severity: "high",
          summary: "No structured quote-intake flow detected.",
          evidence_ref: "ev_1",
        });
      }

      if (crmTools.length > 0) {
        maturity += 25;
      } else {
        candidates.push({
          workflow_id: "whatsapp_faq_ai",
          title:
            outLang === "es"
              ? "Asistente IA en WhatsApp/web para FAQs, horarios y captación 24/7"
              : "24/7 WhatsApp/web FAQ and lead-capture assistant",
          impact: hasUnansweredPain ? "high" : "medium",
          complexity: "low",
          reason: hasUnansweredPain
            ? "Reviews mention slow/unanswered phone inquiries."
            : "No chat or automated FAQ assistant detected.",
        });
        gaps.push({
          gap_id: "no_whatsapp_faq_bot",
          severity: hasUnansweredPain ? "high" : "medium",
          summary: "No automated FAQ/WhatsApp triage assistant detected.",
          evidence_ref: "ev_1",
        });
      }
    }

    if (hasWhatsapp) {
      maturity += 20;
    } else if (biz.phone_e164) {
      candidates.push({
        workflow_id: "missed_call_whatsapp",
        title:
          outLang === "es"
            ? "Respuesta automática por WhatsApp ante llamadas perdidas"
            : "Automated WhatsApp text-back for missed calls",
        impact: hasUnansweredPain ? "high" : "medium",
        complexity: "low",
        reason: "Phone-first business with no visible WhatsApp capture link.",
      });
      gaps.push({
        gap_id: "no_missed_call_textback",
        severity: hasUnansweredPain ? "high" : "medium",
        summary: "No WhatsApp fallback link or missed-call recovery detected.",
        evidence_ref: "ev_1",
      });
    }

    if (reviewCount !== null) {
      observableMax += 25;
    }
    if (lowReviews) {
      candidates.push({
        workflow_id: nicheProfile.is_nfc_or_reviews ? "nfc_review_capture" : "auto_review_loop",
        title: nicheProfile.is_nfc_or_reviews
          ? outLang === "es"
            ? "Tarjetas NFC / QR en mostrador para captar reseñas Google en el acto"
            : "Countertop NFC / QR review cards for instant Google review capture"
          : outLang === "es"
            ? "Flujo automático de solicitud de reseñas en Google tras cada servicio"
            : "Automated post-service Google review request flow",
        impact: "high",
        complexity: "low",
        reason: `Review count (${reviewCount}) indicates manual or absent review generation.`,
      });
      gaps.push({
        gap_id: "no_review_request_automation",
        severity: nicheProfile.is_nfc_or_reviews ? "high" : "medium",
        summary: nicheProfile.is_nfc_or_reviews
          ? "Low review count signals strong fit for point-of-sale NFC/QR review capture."
          : "Low review count suggests missing automated post-service review requests.",
        evidence_ref: "ev_1",
      });
    } else if (reviewCount !== null && reviewCount >= 80) {
      maturity += 25;
    } else if (reviewCount !== null && reviewCount >= 40) {
      maturity += 12;
      candidates.push({
        workflow_id: nicheProfile.is_nfc_or_reviews ? "nfc_review_capture" : "auto_review_loop",
        title: nicheProfile.is_nfc_or_reviews
          ? outLang === "es"
            ? "Reforzar captación presencial con NFC/QR para liderar la zona"
            : "Scale in-store NFC/QR review capture to lead the local area"
          : outLang === "es"
            ? "Sistematizar solicitud de reseñas para alcanzar el liderazgo local"
            : "Systematize review requests to reach local leadership",
        impact: nicheProfile.is_nfc_or_reviews ? "high" : "medium",
        complexity: "low",
        reason: `Moderate review count (${reviewCount}); room to accelerate velocity.`,
      });
    } else if (nicheProfile.is_nfc_or_reviews && reviewCount === null) {
      candidates.push({
        workflow_id: "nfc_review_capture",
        title:
          outLang === "es"
            ? "Evaluar implantación de tarjetas NFC/QR para captación continua de reseñas"
            : "Assess in-store NFC/QR review card rollout for continuous review capture",
        impact: "medium",
        complexity: "low",
        reason: "Review volume unverified in Tier 3; confirm on GBP before pitching volume.",
      });
    }

    const impactRank = { high: 0, medium: 1, low: 2 };
    const compRank = { low: 0, medium: 1, high: 2 };
    candidates.sort(
      (a, b) =>
        impactRank[a.impact] - impactRank[b.impact] || compRank[a.complexity] - compRank[b.complexity]
    );

    const scaledMaturity = Math.max(
      0,
      Math.min(100, Math.round((maturity / observableMax) * 100))
    );
    const status = webUsable ? "ok" : "partial";
    return {
      business_id: biz.business_id,
      status,
      score: scaledMaturity,
      confidence: webUsable && funnel?.status === "ok" ? 0.78 : webUsable ? 0.65 : 0.45,
      signals: {
        automation_maturity: scaledMaturity,
        has_booking_automation: webUsable ? bookingTools.length > 0 : null,
        has_chat_or_crm: webUsable ? crmTools.length > 0 : null,
        has_whatsapp_channel: hasWhatsapp,
        niche: nicheProfile.niche,
        niche_type: nicheProfile.niche_type,
        automation_candidates: candidates.slice(0, 3),
        top_automations: candidates.slice(0, 3),
      },
      gaps,
      evidence: [
        {
          evidence_id: "ev_1",
          source: "mzm_10_workflow_synthesis",
          observed_at: now,
          note: `Vertical=${biz.primary_category}; niche=${nicheProfile.niche ?? "general"} (${nicheProfile.niche_type}); booking=${bookingTools.length}; crm=${crmTools.length}; whatsapp=${hasWhatsapp}; reviews=${reviewCount ?? "unknown"}`,
        },
      ],
    };
  });
}

export interface BenchmarkZoneResult {
  records: AuditRecord[];
  zoneInsights: {
    niche?: string | null;
    niche_type?: string;
    peer_groups: Array<{
      category: string;
      peer_count: number;
      small_peer_group: boolean;
      leader_name: string | null;
      leader_id: string | null;
      medians: Record<string, number | null>;
    }>;
    whitespace_levers: string[];
    paid_saturation_pct: number | null;
  };
}

/** Below this many observed businesses a zone percentage says more about the sample than the zone. */
const MIN_CLAIM_SAMPLE = 10;

/**
 * MZM-11: Zone Competitive Benchmark (multi-niche)
 */
export function benchmarkZone(
  businesses: BusinessBase[],
  modules: {
    gbp?: AuditRecord[];
    web?: AuditRecord[];
    seo?: AuditRecord[];
    reputation?: AuditRecord[];
    social?: AuditRecord[];
    visual?: AuditRecord[];
    paid?: AuditRecord[];
  },
  options?: { niche?: string | null; reportLanguage?: "en" | "es" }
): BenchmarkZoneResult {
  const nicheProfile = classifyNiche(options?.niche);
  const outLang = options?.reportLanguage ?? "en";
  const gbpMap = byIdMap(modules.gbp);
  const webMap = byIdMap(modules.web);
  const seoMap = byIdMap(modules.seo);
  const repMap = byIdMap(modules.reputation);
  const socialMap = byIdMap(modules.social);
  const visualMap = byIdMap(modules.visual);
  const paidMap = byIdMap(modules.paid);

  const validScore = (r: AuditRecord | undefined): number | null => {
    if (!r || r.status === "blocked" || r.status === "unavailable" || r.status === "error") {
      return null;
    }
    return typeof r.score === "number" ? r.score : null;
  };

  const observedWebMap = new Map([...webMap].filter(([, rec]) => !isWebsiteUnobserved(rec)));

  const reviewCountFor = (biz: BusinessBase): number | null => {
    const rc = repMap.get(biz.business_id)?.signals?.google_review_count;
    return typeof rc === "number" ? rc : biz.review_count_raw ?? null;
  };

  const compositeById = new Map<string, number>();
  const isParked = (id: string) => webMap.get(id)?.signals?.is_parked_or_placeholder === true;
  for (const biz of businesses) {
    const weightedDims: Array<[number | null, number]> = [
      [validScore(gbpMap.get(biz.business_id)), 0.9],
      [validScore(webMap.get(biz.business_id)), 1.6],
      [validScore(seoMap.get(biz.business_id)), 1.0],
      [validScore(repMap.get(biz.business_id)), 1.4],
      [validScore(socialMap.get(biz.business_id)), 0.7],
      [validScore(visualMap.get(biz.business_id)), 0.7],
      [validScore(paidMap.get(biz.business_id)), 1.0],
    ];
    const present = weightedDims.filter((entry): entry is [number, number] => entry[0] !== null);
    if (present.length >= 2) {
      const wSum = present.reduce((acc, [, w]) => acc + w, 0);
      const val = present.reduce((acc, [s, w]) => acc + s * w, 0) / wSum;
      compositeById.set(biz.business_id, Math.round(val));
    }
  }

  const groups = new Map<string, { display: string; peers: BusinessBase[] }>();
  for (const biz of businesses) {
    const key = normalizeCategory(biz.primary_category || "general");
    if (!groups.has(key)) groups.set(key, { display: biz.primary_category || "general", peers: [] });
    groups.get(key)!.peers.push(biz);
  }

  const peerGroupSummaries: BenchmarkZoneResult["zoneInsights"]["peer_groups"] = [];
  const records: AuditRecord[] = [];

  for (const { display: category, peers } of groups.values()) {
    const activeScored = peers.filter(
      (p) => compositeById.has(p.business_id) && !isParked(p.business_id)
    );
    const independents = activeScored.filter((p) => !p.is_chain_suspected);
    const pool =
      independents.length > 0
        ? independents
        : activeScored.length > 0
          ? activeScored
          : peers.filter((p) => compositeById.has(p.business_id));
    const scoredPeers = [...peers]
      .filter((p) => compositeById.has(p.business_id))
      .sort((a, b) => (compositeById.get(b.business_id) ?? 0) - (compositeById.get(a.business_id) ?? 0));
    const leaderPool = [...pool].sort(
      (a, b) => (compositeById.get(b.business_id) ?? 0) - (compositeById.get(a.business_id) ?? 0)
    );
    const leader = leaderPool[0] ?? null;

    const collect = (map: Map<string, AuditRecord>) =>
      peers.map((p) => validScore(map.get(p.business_id))).filter((v): v is number => v !== null);
    const revCounts = peers
      .map((p) => reviewCountFor(p))
      .filter((v): v is number => v !== null);

    const medians: Record<string, number | null> = {
      gbp: median(collect(gbpMap)),
      web: median(collect(observedWebMap)),
      seo_local: median(collect(seoMap)),
      reputation: median(collect(repMap)),
      social: median(collect(socialMap)),
      visual: median(collect(visualMap)),
      paid_media: median(collect(paidMap)),
      composite: median(scoredPeers.map((p) => compositeById.get(p.business_id)!)),
      review_count: median(revCounts),
    };

    const smallPeerGroup = peers.length < 3;
    peerGroupSummaries.push({
      category,
      peer_count: peers.length,
      small_peer_group: smallPeerGroup,
      leader_name: leader?.name ?? null,
      leader_id: leader?.business_id ?? null,
      medians,
    });

    const dims: Array<[string, Map<string, AuditRecord>]> = [
      ["gbp", gbpMap],
      ["web", observedWebMap],
      ["seo_local", seoMap],
      ["reputation", repMap],
      ["social", socialMap],
      ["visual", visualMap],
      ["paid_media", paidMap],
    ];

    for (const biz of peers) {
      const now = isoNow();
      const myComposite = compositeById.get(biz.business_id) ?? null;
      const leaderComposite = leader ? compositeById.get(leader.business_id) ?? null : null;
      const rank = scoredPeers.findIndex((p) => p.business_id === biz.business_id) + 1;
      const gaps: GapItem[] = [];

      const deltasVsMedian: Record<string, number | null> = {};
      const deltasVsLeader: Record<string, number | null> = {};
      for (const [key, map] of dims) {
        const mine = validScore(map.get(biz.business_id));
        const med = medians[key];
        const leadVal = leader ? validScore(map.get(leader.business_id)) : null;
        deltasVsMedian[key] = mine !== null && med !== null ? Math.round(mine - med) : null;
        deltasVsLeader[key] = mine !== null && leadVal !== null ? Math.round(mine - leadVal) : null;
      }

      const myRevs = reviewCountFor(biz);
      const medRevs = medians.review_count;
      const leadRevs = leader ? reviewCountFor(leader) : null;
      deltasVsMedian.review_count =
        myRevs !== null && medRevs !== null ? Math.round(myRevs - medRevs) : null;
      deltasVsLeader.review_count =
        myRevs !== null && leadRevs !== null ? Math.round(myRevs - leadRevs) : null;

      const largestDeficits = Object.entries(deltasVsLeader)
        .filter((e): e is [string, number] => e[1] !== null && e[1] < 0)
        .sort((a, b) => a[1] - b[1])
        .slice(0, 3)
        .map(([dim, delta]) => ({ dimension: dim, delta_vs_leader: delta }));

      if (deltasVsMedian.web !== null && deltasVsMedian.web <= -15) {
        gaps.push({
          gap_id: "below_median_web_conversion",
          severity: "high",
          summary: `Website conversion score lags category median by ${Math.abs(deltasVsMedian.web)} pts.`,
          evidence_ref: "ev_1",
        });
      }
      if (leader && biz.business_id !== leader.business_id && deltasVsLeader.review_count !== null && deltasVsLeader.review_count <= -40) {
        gaps.push({
          gap_id: "far_behind_leader_reviews",
          severity: "medium",
          summary: `Trails local leader ${leader.name} by ${Math.abs(deltasVsLeader.review_count)} reviews.`,
          evidence_ref: "ev_1",
        });
      }

      // If peer group has fewer than 2 scored businesses, benchmark standing isn't meaningful
      const standingScore =
        scoredPeers.length >= 2 && myComposite !== null && leaderComposite !== null && leaderComposite > 0
          ? Math.max(0, Math.min(100, Math.round((myComposite / leaderComposite) * 100)))
          : null;

      records.push({
        business_id: biz.business_id,
        status: standingScore !== null ? "ok" : "unavailable",
        score: standingScore,
        confidence: standingScore === null ? 0.25 : smallPeerGroup ? 0.55 : 0.82,
        signals: {
          category,
          peer_rank: rank > 0 ? rank : null,
          peer_count: peers.length,
          small_peer_group: smallPeerGroup,
          closest_leader_id: leader?.business_id ?? null,
          closest_leader_name: leader?.name ?? null,
          deltas_vs_median: deltasVsMedian,
          deltas_vs_leader: deltasVsLeader,
          largest_relative_deficits: largestDeficits,
          composite_score: myComposite,
        },
        gaps,
        evidence: [
          {
            evidence_id: "ev_1",
            source: "mzm_11_zone_benchmark",
            observed_at: now,
            note: smallPeerGroup
              ? `Small peer group (n=${peers.length}); treat medians cautiously.`
              : `Ranked #${rank || "?"} of ${peers.length} in ${category}; leader=${leader?.name ?? "n/a"}.`,
          },
        ],
      });
    }
  }

  // Zone-wide claims: only over businesses actually observed for each signal, and only with enough of them
  const levers: string[] = [];
  const es = outLang === "es";
  const total = businesses.length;
  const share = (n: number, sample: number, verb: { en: string; es: string; none: string }): string => {
    if (n === 0) {
      return es
        ? `Ninguna de las ${sample} webs leídas (${total} negocios en la zona) ${verb.es}`
        : `None of the ${sample} websites read (${total} businesses in the zone) ${verb.none}`;
    }
    const pct = Math.round((n / sample) * 100);
    return es
      ? `Solo el ${pct}% (${n} de ${sample} webs leídas; ${total} negocios en la zona) ${verb.es}`
      : `Only ${pct}% (${n} of ${sample} websites read; ${total} businesses in the zone) ${verb.en}`;
  };

  // A website was read when its audit reports booking tools, even an empty list.
  const readSites = businesses.filter((b) => {
    const web = webMap.get(b.business_id);
    return web?.status === "ok" && Array.isArray(web.signals?.booking_tools_detected);
  });
  if (readSites.length >= MIN_CLAIM_SAMPLE) {
    const bookingCount = readSites.filter(
      (b) => (webMap.get(b.business_id)!.signals.booking_tools_detected as unknown[]).length > 0
    ).length;
    if (bookingCount / readSites.length < 0.25) {
      const claim = share(bookingCount, readSites.length, {
        en: "show online booking",
        es: "tiene reserva online visible",
        none: "shows online booking",
      });
      levers.push(
        es
          ? `${claim}: ventaja rápida para captar clientes desde móvil.`
          : `${claim}: fast mobile-conversion differentiator.`
      );
    }
    const whatsappCount = readSites.filter(
      (b) => b.whatsapp_url || webMap.get(b.business_id)?.signals?.has_whatsapp === true
    ).length;
    if (whatsappCount / readSites.length < 0.35) {
      const claim = share(whatsappCount, readSites.length, {
        en: "show a direct WhatsApp CTA",
        es: "integra WhatsApp visible",
        none: "shows a direct WhatsApp CTA",
      });
      levers.push(
        es
          ? `${claim}: fricción baja y fácil diferenciación.`
          : `${claim}: low-friction quick win.`
      );
    }
  }

  if (nicheProfile.is_nfc_or_reviews && total > 0) {
    const withReviews = businesses.filter((b) => reviewCountFor(b) !== null);
    const lowVol = withReviews.filter((b) => (reviewCountFor(b) ?? 0) < 40).length;
    if (withReviews.length === 0) {
      levers.push(
        es
          ? "El volumen de reseñas no está verificado en Tier 3; revisa GBP manualmente o activa GOOGLE_PLACES_API_KEY antes de estimar ROI."
          : "Review volume is unverified in Tier 3; inspect live GBP listings or set GOOGLE_PLACES_API_KEY before pitching review-volume ROI."
      );
    } else if (withReviews.length >= MIN_CLAIM_SAMPLE && lowVol > 0) {
      levers.push(
        es
          ? `${lowVol} de ${withReviews.length} negocios con número de reseñas conocido (${total} en la zona) tienen <40: candidatos para captación presencial NFC/QR.`
          : `${lowVol} of ${withReviews.length} businesses with a known review count (${total} in the zone) have <40 reviews: candidates for NFC/QR review capture.`
      );
    }
  }

  let paidSatPct: number | null = null;
  const checkedPaid = businesses.filter(
    (b) => paidMap.get(b.business_id)?.signals?.transparency_checked === true
  );
  if (checkedPaid.length >= MIN_CLAIM_SAMPLE) {
    const active = checkedPaid.filter(
      (b) => paidMap.get(b.business_id)?.signals?.has_active_ads === true
    ).length;
    paidSatPct = Number(((active / checkedPaid.length) * 100).toFixed(1));
    if (paidSatPct < 20) {
      levers.push(
        es
          ? `Baja saturación publicitaria (${paidSatPct}% en ${checkedPaid.length} negocios verificados en bibliotecas de anuncios): ventana atractiva para captación pagada en negocios ya maduros.`
          : `Low ad saturation (${paidSatPct}% across ${checkedPaid.length} ad-library-verified businesses): attractive window for already-mature operators.`
      );
    }
  }

  return {
    records,
    zoneInsights: {
      niche: nicheProfile.niche,
      niche_type: nicheProfile.niche_type,
      peer_groups: peerGroupSummaries,
      whitespace_levers: levers,
      paid_saturation_pct: paidSatPct,
    },
  };
}
