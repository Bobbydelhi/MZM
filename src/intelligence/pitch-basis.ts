import type { AuditRecord, BusinessBase, ReportLanguage, ServiceId } from "../types.js";
import { listingSourceRead } from "./website-absence.js";

/**
 * Why a suggested service has no finding behind it. The first five name what nobody looked at yet;
 * "nothing_found" means it was looked at and seems fine.
 */
export type MissingBasis = "google" | "reviews" | "social" | "ads" | "website" | "nothing_found";

export interface PitchModules {
  gbp?: AuditRecord;
  web?: AuditRecord;
  seo?: AuditRecord;
  reputation?: AuditRecord;
  social?: AuditRecord;
  visual?: AuditRecord;
  paid?: AuditRecord;
  funnel?: AuditRecord;
  automation?: AuditRecord;
}

export function usableScore(r: AuditRecord | undefined): number | null {
  if (!r || r.status === "blocked" || r.status === "unavailable" || r.status === "error") {
    return null;
  }
  return typeof r.score === "number" ? r.score : null;
}

function below(r: AuditRecord | undefined, limit: number): boolean {
  const score = usableScore(r);
  return score !== null && score < limit;
}

/** The website was read and offers neither a form nor online booking: a problem a web seller can fix. */
export function websiteLacksLeadCapture(web: AuditRecord | undefined): boolean {
  const s = web?.signals ?? {};
  return (
    web?.status === "ok" &&
    s.form_count === 0 &&
    Array.isArray(s.booking_tools_detected) &&
    s.booking_tools_detected.length === 0
  );
}

/** Whether an ad library, not just the website, was consulted. */
export function adLibraryChecked(paid: AuditRecord | undefined): boolean {
  return paid?.signals?.transparency_checked === true || typeof paid?.signals?.has_active_ads === "boolean";
}

/** Null when an audit supports the service; otherwise what to check before pitching it. */
export function missingBasis(serviceId: ServiceId, biz: BusinessBase, m: PitchModules): MissingBasis | null {
  switch (serviceId) {
    case "gbp_local_seo": {
      if (below(m.seo, 50)) return null;
      if (listingSourceRead(biz, m.gbp) !== "google_profile") return "google";
      return m.gbp?.status === "not_found" || below(m.gbp, 55) ? null : "nothing_found";
    }
    case "lead_web_conversion": {
      if (m.web?.status === "not_found" || m.web?.signals?.has_own_domain === false || below(m.web, 55)) return null;
      if (websiteLacksLeadCapture(m.web)) return null;
      return usableScore(m.web) === null ? "website" : "nothing_found";
    }
    case "reputation_reviews": {
      const score = usableScore(m.reputation);
      if (score === null) return "reviews";
      return score < 75 || m.reputation?.gaps.some((g) => g.severity === "critical") ? null : "nothing_found";
    }
    case "social_content": {
      if (below(m.social, 50) || below(m.visual, 50)) return null;
      return usableScore(m.social) === null || usableScore(m.visual) === null ? "social" : "nothing_found";
    }
    case "ai_whatsapp_automation": {
      if (m.funnel?.signals?.verified_response_pain === true) return null;
      if (!below(m.funnel, 55) && !below(m.automation, 40)) return "nothing_found";
      return m.web?.status === "ok" || m.web?.status === "not_found" ? null : "website";
    }
    case "paid_ads":
      return adLibraryChecked(m.paid) ? null : "ads";
  }
}

/** What to say, and what to do first, when no finding supports the pitch. */
export const CHECK_FIRST: Record<ReportLanguage, Record<MissingBasis, { bottleneck: string; step: string }>> = {
  en: {
    google: {
      bottleneck: "Google profile not checked yet, so no problem is confirmed there",
      step: "Check Google first: open its profile, look at categories, hours, website and reviews, and pitch only what you confirm",
    },
    reviews: {
      bottleneck: "Google reviews not checked yet",
      step: "Check its Google reviews first (rating, number and dates) and pitch only what you confirm",
    },
    social: {
      bottleneck: "Social profiles and photos not checked yet",
      step: "Look at its social profiles and photos first and pitch only what you confirm",
    },
    ads: {
      bottleneck: "Website and reputation look solid; ad activity not checked yet",
      step: "Look for its ads in the Meta and Google ad libraries first and pitch only what you confirm",
    },
    website: {
      bottleneck: "Website could not be read, so no problem is confirmed there",
      step: "Open the website first and pitch only what you confirm",
    },
    nothing_found: {
      bottleneck: "No clear problem found in the data checked",
      step: "Do not open with a problem: ask what they want to improve, or start with another lead",
    },
  },
  es: {
    google: {
      bottleneck: "Perfil de Google aún sin revisar: no hay ningún problema confirmado ahí",
      step: "Mira Google primero: abre su perfil, revisa categorías, horario, web y reseñas, y ofrece solo lo que confirmes",
    },
    reviews: {
      bottleneck: "Reseñas de Google aún sin revisar",
      step: "Mira primero sus reseñas en Google (nota, cantidad y fechas) y ofrece solo lo que confirmes",
    },
    social: {
      bottleneck: "Redes sociales y fotos aún sin revisar",
      step: "Mira primero sus redes y fotos y ofrece solo lo que confirmes",
    },
    ads: {
      bottleneck: "Web y reputación sólidas; publicidad aún sin revisar",
      step: "Busca primero sus anuncios en las bibliotecas de Meta y Google y ofrece solo lo que confirmes",
    },
    website: {
      bottleneck: "No se pudo leer la web: no hay ningún problema confirmado ahí",
      step: "Abre primero la web y ofrece solo lo que confirmes",
    },
    nothing_found: {
      bottleneck: "Sin problema claro en los datos revisados",
      step: "No abras con un problema: pregunta qué quieren mejorar o empieza por otro negocio",
    },
  },
};

/** Contact options the website was seen not to have, as a list. Null when there is nothing to cite. */
function missingContactList(biz: BusinessBase, web: AuditRecord | undefined, lang: ReportLanguage): string | null {
  if (web?.status !== "ok") return null;
  const s = web.signals ?? {};
  const es = lang === "es";
  const missing: string[] = [];
  if (Array.isArray(s.booking_tools_detected) && s.booking_tools_detected.length === 0 && s.booking_link_seen !== true) {
    missing.push(es ? "reserva online" : "online booking");
  }
  if (s.form_count === 0 && s.contact_page_link_seen !== true) missing.push(es ? "formulario de contacto" : "contact form");
  if (s.has_whatsapp === false && !biz.whatsapp_url) missing.push("WhatsApp");
  if (missing.length === 0) return null;
  const last = missing.pop()!;
  return missing.length > 0 ? `${missing.join(", ")} ${es ? "ni" : "or"} ${last}` : last;
}

export function missingWebsiteContact(
  biz: BusinessBase,
  web: AuditRecord | undefined,
  lang: ReportLanguage
): string | null {
  const list = missingContactList(biz, web, lang);
  if (!list) return null;
  return lang === "es" ? `La web no muestra ${list}` : `No ${list} found on the website`;
}

/** The same finding, as you would say it to the owner. Only the home page is read. */
export function missingContactPhrase(
  biz: BusinessBase,
  web: AuditRecord | undefined,
  lang: ReportLanguage
): string | null {
  const list = missingContactList(biz, web, lang);
  if (!list) return null;
  return lang === "es" ? `en la página de inicio de vuestra web no aparece ${list}` : `your home page shows no ${list}`;
}
