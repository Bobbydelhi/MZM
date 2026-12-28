import type { NicheProfile } from "../niche.js";
import { sanitizeHref } from "../reporting/attack-and-html.js";
import type { AuditRecord, BusinessBase, ReportLanguage, VerifyFirst, VerifyFirstReason } from "../types.js";
import { verifyFirstLabel, websiteListingSource } from "./website-absence.js";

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
  const google = /^(?:(maps|www)\.)?google\.(?:com?\.[a-z]{2}|com|[a-z]{2})$/.exec(url.hostname);
  return google && (/^\/maps(\/|$)/.test(url.pathname) || (google[1] === "maps" && url.pathname === "/")) ? href : null;
}

export function buildCheckUrl(biz: BusinessBase): string {
  const maps = googleMapsUrl(biz.maps_url);
  if (maps) return maps;
  const search = new URL("https://www.google.com/search");
  search.searchParams.set("q", [biz.name, biz.address].filter(Boolean).join(" "));
  return search.toString();
}

/** Whether a missing or broken website is itself what the user can sell into. */
function websiteIsThePitch(niche: NicheProfile): boolean {
  if (!niche.niche) return true;
  return niche.is_web_or_app && !niche.is_nfc_or_reviews;
}

/**
 * Order among unscorable records. Those with something to verify go first; then, those you can call,
 * those you can write to, and the rest. For a web seller, inside each group an observed website
 * problem beats an unverified absence.
 */
export function unscoredRank(vf: VerifyFirst | undefined, biz: BusinessBase | undefined, niche: NicheProfile): number {
  const hasSocial = Object.values(biz?.social_links_raw ?? {}).some(Boolean);
  const reach = biz?.phone_e164 || biz?.whatsapp_url ? 2 : biz?.public_email || hasSocial ? 1 : 0;
  const problem = vf && vf.reason !== "no_website_listed" && websiteIsThePitch(niche) ? 1 : 0;
  return (vf ? 10 : 0) + reach * 2 + problem;
}

function websiteStep(reason: VerifyFirstReason, ifNone: string, es: boolean): string {
  if (reason === "placeholder_website") {
    return es
      ? `Abre la web indicada para confirmar que sigue aparcada o sin terminar, y mira en el enlace si el negocio está abierto y tiene otra web. Si no la tiene, ${ifNone}.`
      : `Open the listed website to confirm it is still parked or unfinished, then use the check link to see if the business is open and has another site. If it has none, ${ifNone}.`;
  }
  if (reason === "website_error") {
    return es
      ? `Abre la web indicada para confirmar que sigue dando error, y mira en el enlace si el negocio está abierto y tiene otra dirección. Si no la tiene, ${ifNone}.`
      : `Open the listed website to confirm it still fails, then use the check link to see if the business is open and has another address. If it has none, ${ifNone}.`;
  }
  if (reason === "domain_not_found") {
    return es
      ? `Mira en el enlace si el negocio está abierto y tiene otra web: la dirección puede haber caducado o estar mal escrita. Si no la tiene, ${ifNone}.`
      : `Use the check link to see if the business is open and has another site: the address may have expired or be misspelled. If it has none, ${ifNone}.`;
  }
  return es
    ? `Abre el enlace y busca su web oficial. Si no la hay, ${ifNone}; si existe, revísala antes de contactar.`
    : `Open the check link and look for an official website. If there is none, ${ifNone}; if there is one, review it before contact.`;
}

function nextStep(reason: VerifyFirstReason, niche: NicheProfile, lang: ReportLanguage): string {
  const es = lang === "es";
  const offer = niche.niche ? `"${niche.niche}"` : null;
  if (websiteIsThePitch(niche)) {
    const ifNone = es
      ? offer
        ? `encaja con ${offer}`
        : "una web puede ser tu primera oferta"
      : offer
        ? `it is a good fit for ${offer}`
        : "a website could be your opening offer";
    return websiteStep(reason, ifNone, es);
  }
  // For other sellers a dead website is mostly a hint that the business may be closed or not open yet
  const caution =
    reason === "no_website_listed" ? "" : es ? "Puede que no esté abierto. " : "It may not be open. ";
  const step = niche.is_nfc_or_reviews
    ? es
      ? `Abre el enlace y mira sus reseñas en Google (nota, cantidad y fechas) antes de ofrecer ${offer}.`
      : `Open the check link and look at its Google reviews (rating, number, dates) before pitching ${offer}.`
    : niche.is_visual_or_social
      ? es
        ? `Abre el enlace y mira sus fotos y redes sociales antes de ofrecer ${offer}.`
        : `Open the check link and look at its photos and social profiles before pitching ${offer}.`
      : es
        ? `Abre el enlace y confirma que sigue abierto y cómo se le contacta antes de ofrecer ${offer}.`
        : `Open the check link and confirm it is still open and how to contact it before pitching ${offer}.`;
  return caution + step;
}

function observedWebsiteProblem(web: AuditRecord | undefined): Pick<VerifyFirst, "reason" | "source"> | null {
  if (web?.gaps.some((g) => g.gap_id === "parked_or_placeholder_site")) {
    return { reason: "placeholder_website", source: "website_audit" };
  }
  const missingPage = web?.signals?.http_status === 404 || web?.signals?.http_status === 410;
  if (missingPage && web?.gaps.some((g) => g.gap_id === "http_error_status")) {
    return { reason: "website_error", source: "website_audit" };
  }
  return web?.signals?.domain_not_found === true ? { reason: "domain_not_found", source: "dns_lookup" } : null;
}

/**
 * Turn an unscorable record into something the user can act on: no listed website, a listed one that
 * is only a placeholder, or a listed domain that does not exist.
 * Returns null when a website works or could not be read, the business is not operating, or it looks like a chain.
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
  const problem = observedWebsiteProblem(web);
  if ((websiteKnown && !problem) || biz.is_chain_suspected) return null;
  if ((biz.business_status || "OPERATIONAL").toUpperCase() !== "OPERATIONAL") return null;

  const finding = problem ?? ({ reason: "no_website_listed", source: websiteListingSource(biz.sources) } as const);
  const label = verifyFirstLabel(finding, lang);
  const es = lang === "es";
  return {
    verify_first: {
      ...finding,
      next_step: nextStep(finding.reason, niche, lang),
      check_url: buildCheckUrl(biz),
    },
    primary_bottleneck: websiteIsThePitch(niche)
      ? `${label}${es ? "; aún sin puntuar" : "; not scored yet"}`
      : `${es ? "Faltan datos públicos para puntuar" : "Too little public data to score yet"}. ${label}`,
    outreach_angle: problem
      ? es
        ? "Todavía no hay argumento de venta: confirma lo que vio la auditoría y que el negocio sigue abierto, y escribe el mensaje con lo que confirmes."
        : "No pitch yet: confirm what the audit saw and that the business is still open, then write the message around what you confirm."
      : es
        ? "Todavía no hay argumento de venta: es una pista sin verificar. Compruébala y escribe el mensaje con lo que confirmes."
        : "No pitch yet: this is an unverified lead. Check it first, then write the message around what you confirm.",
  };
}
