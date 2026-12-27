import type { NicheProfile } from "../niche.js";
import { sanitizeHref } from "../reporting/attack-and-html.js";
import type { AuditRecord, BusinessBase, ReportLanguage, VerifyFirst } from "../types.js";
import { WEBSITE_ABSENCE_LABELS, websiteListingSource } from "./website-absence.js";

export interface VerifyFirstLead {
  verify_first: VerifyFirst;
  primary_bottleneck: string;
  outreach_angle: string;
}

/** Accept only Google Maps links, so a record's maps_url cannot send the user to an arbitrary site. */
function googleMapsUrl(raw: string | null | undefined): string | null {
  const href = sanitizeHref(raw);
  if (!href || /^(tel|mailto):/i.test(href)) return null;
  const url = new URL(href);
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (url.hostname === "maps.app.goo.gl") return href;
  const google = /^(?:(maps|www)\.)?google\.(?:com?\.)?[a-z]{2,3}$/.exec(url.hostname);
  return google && (google[1] === "maps" || /^\/maps(\/|$)/.test(url.pathname)) ? href : null;
}

export function buildCheckUrl(biz: BusinessBase): string {
  const maps = googleMapsUrl(biz.maps_url);
  if (maps) return maps;
  const search = new URL("https://www.google.com/search");
  search.searchParams.set("q", [biz.name, biz.address].filter(Boolean).join(" "));
  return search.toString();
}

function nextStep(niche: NicheProfile, lang: ReportLanguage): { text: string; websiteIsThePitch: boolean } {
  const es = lang === "es";
  const offer = niche.niche ? `"${niche.niche}"` : null;
  if (offer && niche.is_nfc_or_reviews) {
    return {
      websiteIsThePitch: false,
      text: es
        ? `Abre el enlace y mira sus reseñas en Google (nota, cantidad y fechas) antes de ofrecer ${offer}.`
        : `Open the check link and look at its Google reviews (rating, number, dates) before pitching ${offer}.`,
    };
  }
  if (!offer || niche.is_web_or_app) {
    const ifNone = es
      ? offer
        ? `encaja con ${offer}`
        : "una web puede ser tu primera oferta"
      : offer
        ? `it is a good fit for ${offer}`
        : "a website could be your opening offer";
    return {
      websiteIsThePitch: true,
      text: es
        ? `Abre el enlace y busca su web oficial. Si no la hay, ${ifNone}; si existe, revísala antes de contactar.`
        : `Open the check link and look for an official website. If there is none, ${ifNone}; if there is one, review it before contact.`,
    };
  }
  if (niche.is_visual_or_social) {
    return {
      websiteIsThePitch: false,
      text: es
        ? `Abre el enlace y mira sus fotos y redes sociales antes de ofrecer ${offer}.`
        : `Open the check link and look at its photos and social profiles before pitching ${offer}.`,
    };
  }
  return {
    websiteIsThePitch: false,
    text: es
      ? `Abre el enlace y confirma que sigue abierto y cómo se le contacta antes de ofrecer ${offer}.`
      : `Open the check link and confirm it is still open and how to contact it before pitching ${offer}.`,
  };
}

/**
 * Turn an unscorable record with no listed website into something the user can act on.
 * Returns null when a website is known, the business is not operating, or it looks like a chain.
 */
export function buildVerifyFirst(
  biz: BusinessBase,
  gbp: AuditRecord | undefined,
  web: AuditRecord | undefined,
  niche: NicheProfile,
  lang: ReportLanguage
): VerifyFirstLead | null {
  const websiteKnown =
    Boolean(biz.website_url?.trim()) ||
    gbp?.signals?.has_website === true ||
    web?.signals?.has_own_domain === true ||
    (web !== undefined && web.status !== "not_found" && web.status !== "unavailable");
  if (websiteKnown || biz.is_chain_suspected) return null;
  if ((biz.business_status || "OPERATIONAL").toUpperCase() !== "OPERATIONAL") return null;

  const source = websiteListingSource(biz.sources);
  const label = WEBSITE_ABSENCE_LABELS[lang][source];
  const step = nextStep(niche, lang);
  const es = lang === "es";
  return {
    verify_first: {
      reason: "no_website_listed",
      source,
      next_step: step.text,
      check_url: buildCheckUrl(biz),
    },
    primary_bottleneck: step.websiteIsThePitch
      ? `${label}${es ? "; aún sin puntuar" : "; not scored yet"}`
      : `${es ? "Faltan datos públicos para puntuar" : "Too little public data to score yet"}. ${label}`,
    outreach_angle: es
      ? "Todavía no hay argumento de venta: es una pista sin verificar. Compruébala y escribe el mensaje con lo que confirmes."
      : "No pitch yet: this is an unverified lead. Check it first, then write the message around what you confirm.",
  };
}
