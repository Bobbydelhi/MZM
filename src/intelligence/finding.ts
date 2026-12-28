import type { AuditRecord, BusinessBase, ReportLanguage, ServiceId } from "../types.js";
import { missingContactPhrase, missingWebsiteContact, type MissingBasis } from "./pitch-basis.js";
import { OWN_PAGE_HOSTS, type WebsiteAbsence } from "./website-absence.js";

/** One concrete fact the audit saw. The Gold Mine check and the call sheet both use it, so they cannot disagree. */
export interface Finding {
  /** For the user: "Website is not set up for phones". */
  label: string;
  /** For the owner, after "I noticed that": "your website is not set up for phones". */
  spoken: string;
}

export interface FindingInput {
  serviceId: ServiceId | null;
  biz: BusinessBase;
  web: AuditRecord | undefined;
  /** Only when these fields were read on the Google profile itself, see `googleProfileRead`. */
  googleProfile: AuditRecord | undefined;
  /** Rating and count read on Google; null when Google was not read. */
  googleRating: { rating: number | null; reviews: number } | null;
  basis: MissingBasis | null;
  absence: WebsiteAbsence | null;
  lang: ReportLanguage;
}

/** Null when no concrete problem was observed, even if a score is low. */
export function observedFinding(input: FindingInput): Finding | null {
  const { serviceId, biz, web, googleProfile, googleRating, basis, absence, lang } = input;
  if (basis !== null) return null;
  const pick = (en: [string, string], es: [string, string]): Finding => {
    const [label, spoken] = lang === "es" ? es : en;
    return { label, spoken };
  };
  const s = web?.signals ?? {};
  const contact = (): Finding | null => {
    const label = missingWebsiteContact(biz, web, lang);
    const spoken = missingContactPhrase(biz, web, lang);
    return label && spoken ? { label, spoken } : null;
  };

  switch (serviceId) {
    case "lead_web_conversion": {
      if (absence === "social_page") {
        if (OWN_PAGE_HOSTS.test(biz.website_url ?? "")) return null;
        return pick(
          ["Listed website is a social or link page", "the website listed for you is a social or link page"],
          ["La web indicada es una red social o página de enlaces", "la web que figura para vosotros es una red social o página de enlaces"]
        );
      }
      if (absence !== null || !web) return null;
      if (s.is_parked_or_placeholder === true) {
        return pick(
          ["Listed website shows a parked or unfinished page", "the website listed for you shows a parked or unfinished page"],
          ["La web indicada muestra una página aparcada o sin terminar", "la web que figura para vosotros muestra una página aparcada o sin terminar"]
        );
      }
      if (s.http_status === 404 || s.http_status === 410) {
        return pick(
          ["Listed web page was not found on its server", "the web page listed for you gives a \"not found\" error"],
          ["El servidor no encontró la página web indicada", "la página web que figura para vosotros no se encuentra al abrirla"]
        );
      }
      if (web.status !== "ok") return null;
      if (s.mobile_viewport_ok === false) {
        return pick(
          ["Website is not set up for phones", "your website is not set up for phones"],
          ["La web no está adaptada al móvil", "vuestra web no está adaptada al móvil"]
        );
      }
      return contact();
    }
    case "ai_whatsapp_automation":
      return contact();
    case "reputation_reviews": {
      if (!googleRating) return null;
      const { rating, reviews } = googleRating;
      if (reviews === 0) {
        return pick(
          ["No Google reviews yet", "you have no Google reviews yet"],
          ["Aún sin reseñas en Google", "aún no tenéis reseñas en Google"]
        );
      }
      if (reviews === 1) {
        return pick(["1 Google review", "you have only one Google review"], ["1 reseña en Google", "solo tenéis una reseña en Google"]);
      }
      if (rating === null) {
        return pick([`${reviews} Google reviews`, `you have ${reviews} Google reviews`], [`${reviews} reseñas en Google`, `tenéis ${reviews} reseñas en Google`]);
      }
      const average = rating.toFixed(1);
      const media = average.replace(".", ",");
      return pick(
        [`${reviews} Google reviews, average ${average}`, `you have ${reviews} Google reviews, with an average of ${average}`],
        [`${reviews} reseñas en Google, media de ${media}`, `tenéis ${reviews} reseñas en Google, con una media de ${media}`]
      );
    }
    case "gbp_local_seo": {
      const gaps = new Set((googleProfile?.gaps ?? []).map((g) => g.gap_id));
      if (gaps.has("missing_opening_hours")) {
        return pick(
          ["Google profile shows no opening hours", "your Google profile shows no opening hours"],
          ["El perfil de Google no muestra horario", "vuestro perfil de Google no muestra el horario"]
        );
      }
      if (gaps.has("missing_website_on_gbp")) {
        return pick(
          ["Google profile links to no website", "your Google profile links to no website"],
          ["El perfil de Google no enlaza a ninguna web", "vuestro perfil de Google no enlaza a ninguna web"]
        );
      }
      if (gaps.has("missing_phone")) {
        return pick(
          ["Google profile shows no phone number", "your Google profile shows no phone number"],
          ["El perfil de Google no muestra teléfono", "vuestro perfil de Google no muestra ningún teléfono"]
        );
      }
      if (gaps.has("missing_gbp_description")) {
        return pick(
          ["Google profile has no description", "your Google profile has no description"],
          ["El perfil de Google no tiene descripción", "vuestro perfil de Google no tiene descripción"]
        );
      }
      return null;
    }
    default:
      return null;
  }
}
