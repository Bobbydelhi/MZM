import type { NicheProfile } from "../niche.js";
import type {
  AuditRecord,
  BusinessBase,
  GoldMine,
  GoldMineCheck,
  GoldMineCheckId,
  OpportunityRecord,
  ReportLanguage,
  ServiceId,
} from "../types.js";
import { adLibraryChecked, type MissingBasis } from "./pitch-basis.js";
import type { Finding } from "./finding.js";

export const GOLD_MINE_LABELS: Record<ReportLanguage, Record<GoldMineCheckId, string>> = {
  en: {
    strong_score: "Good score",
    confirmed_problem: "Problem seen by the audit",
    fits_offer: "Fits what you sell",
    invests: "Spends on growing",
    reachable: "Can be contacted",
    independent: "Does not look like a chain",
  },
  es: {
    strong_score: "Buena puntuación",
    confirmed_problem: "Problema visto en la auditoría",
    fits_offer: "Encaja con lo que vendes",
    invests: "Invierte en crecer",
    reachable: "Se le puede contactar",
    independent: "No parece una cadena",
  },
};

interface GoldMineInput {
  record: Pick<
    OpportunityRecord,
    "opportunity_score" | "priority_tier" | "primary_bottleneck" | "primary_service_id" | "data_confidence"
  >;
  biz: BusinessBase;
  web: AuditRecord | undefined;
  paid: AuditRecord | undefined;
  /** Reviews counted on Google; null when Google was not read. */
  googleReviews: number | null;
  basis: MissingBasis | null;
  finding: Finding | null;
  niche: NicheProfile;
  lang: ReportLanguage;
}

/** Evidence of spending on customers. Its absence proves nothing, so it is never a "no". */
function investmentEvidence(input: GoldMineInput): string | null {
  const { web, paid, googleReviews, lang } = input;
  const es = lang === "es";
  if (adLibraryChecked(paid) && paid?.signals?.has_active_ads === true) {
    return es ? "Tiene anuncios activos" : "Has active ads";
  }
  const list = (key: string): string[] => {
    const value = web?.signals?.[key];
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  };
  const tools = [...list("ad_tags_detected"), ...list("crm_or_chat_detected"), ...list("booking_tools_detected")];
  if (tools.length > 0) {
    return es ? `Su web usa ${tools.slice(0, 3).join(", ")}` : `Its website uses ${tools.slice(0, 3).join(", ")}`;
  }
  if (googleReviews !== null && googleReviews >= 100) {
    return es ? `${googleReviews} reseñas en Google: tiene clientela` : `${googleReviews} Google reviews: it has customers`;
  }
  return null;
}

/** Problems this kind of offer works on. Empty for offers MZM does not recognize, such as insurance. */
function solvedServices(niche: NicheProfile): ServiceId[] {
  return [
    ...(niche.is_web_or_app ? (["lead_web_conversion"] as const) : []),
    ...(niche.is_automation_or_ai ? (["ai_whatsapp_automation"] as const) : []),
    ...(niche.is_nfc_or_reviews ? (["reputation_reviews"] as const) : []),
    ...(niche.is_visual_or_social ? (["social_content"] as const) : []),
    ...(niche.is_ads_or_marketing ? (["gbp_local_seo", "paid_ads"] as const) : []),
  ];
}

function contactEvidence(biz: BusinessBase, web: AuditRecord | undefined, es: boolean): string | null {
  const s = web?.signals ?? {};
  if (biz.phone_e164) return es ? "Tiene teléfono" : "Phone listed";
  if (s.has_tel_link === true) return es ? "Su web muestra un teléfono" : "Its website shows a phone number";
  if (biz.whatsapp_url || s.whatsapp_url_detected) return es ? "Tiene WhatsApp" : "WhatsApp listed";
  if (biz.public_email || s.public_email_detected) return es ? "Tiene correo público" : "Public email listed";
  return null;
}

/**
 * Whether a scored business is worth calling first. Every check must be a "yes" backed by something the
 * run observed; "unknown" is never counted as good news. It changes neither the score nor the tier.
 */
export function evaluateGoldMine(input: GoldMineInput): GoldMine {
  const { record, biz, web, basis, finding, niche, lang } = input;
  const es = lang === "es";
  const checks: GoldMineCheck[] = [];
  const add = (id: GoldMineCheckId, result: GoldMineCheck["result"], evidence: string) =>
    checks.push({ id, result, evidence });

  add(
    "strong_score",
    record.priority_tier === "A" || record.priority_tier === "B" ? "yes" : "no",
    `${record.opportunity_score}/100, tier ${record.priority_tier}`
  );

  add(
    "confirmed_problem",
    finding ? "yes" : basis === "nothing_found" ? "no" : "unknown",
    finding?.label ??
      (basis
        ? record.primary_bottleneck
        : es
          ? "La auditoría no vio un problema concreto que puedas citar"
          : "The audit saw no specific problem you could mention")
  );

  if (!niche.niche) {
    add("fits_offer", "unknown", es ? "No has dicho qué vendes" : "You did not say what you sell");
  } else if (solvedServices(niche).length === 0) {
    add(
      "fits_offer",
      "unknown",
      es
        ? `MZM no sabe si "${niche.niche}" resuelve este problema`
        : `MZM cannot tell whether "${niche.niche}" solves this problem`
    );
  } else {
    const fits = record.primary_service_id !== null && solvedServices(niche).includes(record.primary_service_id);
    add(
      "fits_offer",
      fits ? "yes" : "no",
      fits
        ? es
          ? `El problema se resuelve con "${niche.niche}"`
          : `"${niche.niche}" can solve the problem`
        : es
          ? `Su problema principal es otro que "${niche.niche}"`
          : `Its main problem is not one "${niche.niche}" solves`
    );
  }

  const invests = investmentEvidence(input);
  add(
    "invests",
    invests ? "yes" : "unknown",
    invests ?? (es ? "Sin señales de anuncios ni de herramientas de pago" : "No sign of ads or business tools")
  );

  const contact = contactEvidence(biz, web, es);
  add(
    "reachable",
    contact ? "yes" : "unknown",
    contact ?? (es ? "Sin teléfono, WhatsApp ni correo en los datos" : "No phone, WhatsApp or email in the data")
  );

  add(
    "independent",
    biz.is_chain_suspected ? "no" : "yes",
    biz.is_chain_suspected
      ? es
        ? "Parece parte de una cadena"
        : "It looks like part of a chain"
      : es
        ? "No hay señales de cadena en los datos"
        : "No sign of a chain in the data"
  );

  const risks: string[] = [];
  if (record.data_confidence < 0.6) {
    risks.push(
      es
        ? "Hay pocos datos: comprueba tú el problema antes de llamar."
        : "There is little data: check the problem yourself before you call."
    );
  }
  risks.push(
    es
      ? "MZM no puede saber si ya tiene proveedor ni si tiene presupuesto. Pregúntalo pronto."
      : "MZM cannot see whether they already have a supplier or a budget. Ask early."
  );

  return { is_gold_mine: checks.every((c) => c.result === "yes"), checks, risks };
}

/** Records to show as Gold Mines, or the one that came closest and what it lacks. */
export function goldMineSummary(records: OpportunityRecord[]): {
  found: OpportunityRecord[];
  closest: OpportunityRecord | null;
} {
  const found = records.filter((r) => r.gold_mine?.is_gold_mine);
  if (found.length > 0) return { found, closest: null };
  const passed = (r: OpportunityRecord) => r.gold_mine!.checks.filter((c) => c.result === "yes").length;
  // Records arrive best first, so the earliest one wins a tie
  const closest = records
    .filter((r) => r.gold_mine)
    .reduce<OpportunityRecord | null>((best, r) => (!best || passed(r) > passed(best) ? r : best), null);
  return { found, closest };
}
