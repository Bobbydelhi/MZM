import type {
  AuditRecord,
  BusinessBase,
  OpportunityRecord,
  ReportLanguage,
  VerifyFirst,
  VerifyFirstReason,
  WebsiteListingSource,
} from "../types.js";

/**
 * Why a business is treated as having no own website. A source that lists none only proves
 * "not listed there", so user-visible text names the source instead of asserting absence.
 */
export type WebsiteAbsence = WebsiteListingSource | "social_page" | "not_found_in_audit";

export function websiteListingSource(sources: string[] | undefined): WebsiteListingSource {
  const list = sources ?? [];
  if (list.length > 0 && list.every((s) => s.includes("osm_"))) return "openstreetmap";
  if (list.some((s) => /google_(places|maps)|serpapi/i.test(s))) return "google_profile";
  return "source_listing";
}

/** Where a listing field was looked up. Only a Google source says anything about the Google profile. */
export const LISTED_IN: Record<ReportLanguage, Record<WebsiteListingSource, string>> = {
  en: {
    openstreetmap: "in OpenStreetMap (unverified on Google)",
    google_profile: "on the Google profile",
    source_listing: "in the source data (unverified on Google)",
  },
  es: {
    openstreetmap: "en OpenStreetMap (sin verificar en Google)",
    google_profile: "en el perfil de Google",
    source_listing: "en la fuente de datos (sin verificar en Google)",
  },
};

/**
 * Source an mzm-02 or mzm-05 record was read from. A business found in OpenStreetMap can still be
 * audited on Google, by the API or by hand; copying the discovery data does not count as that.
 */
export function listingSourceRead(
  biz: BusinessBase | undefined,
  audit: AuditRecord | undefined
): WebsiteListingSource {
  if (audit?.status === "ok") return "google_profile";
  const readOnGoogle = (audit?.evidence ?? []).some(
    (e) =>
      !e.source.startsWith("mzm_01_") &&
      (/google|gbp|serpapi/i.test(e.source) || /^https:\/\/(?:(?:www\.|maps\.)?google\.|maps\.app\.goo\.gl\/)/i.test(e.url ?? ""))
  );
  return readOnGoogle ? "google_profile" : websiteListingSource(biz?.sources);
}

/**
 * Whether the fields of the Google profile were read with Google Places or on Google itself. A field
 * missing from a SerpAPI result or an imported list does not show that the profile lacks it.
 */
export function googleProfileRead(biz: BusinessBase, audit: AuditRecord | undefined): boolean {
  if ((biz.sources ?? []).includes("tier1_google_places_api")) return true;
  return listingSourceRead({ ...biz, sources: [] }, audit) === "google_profile";
}

/** Free page builders and chat links: grouped with social pages for scoring, but wrong to call one to its owner. */
export const OWN_PAGE_HOSTS = /\b(sites\.google\.com|carrd\.co|business\.site|wa\.me|whatsapp\.com|t\.me)\b/i;

export function websiteAbsence(
  biz: BusinessBase | undefined,
  web: AuditRecord | undefined
): WebsiteAbsence | null {
  if (web?.status !== "not_found" && web?.signals?.has_own_domain !== false) return null;
  if (web.signals?.website_points_to_social === true) return "social_page";
  if (biz?.website_url?.trim()) return "not_found_in_audit";
  if (web.signals?.missing_from_osm_only === true) return "openstreetmap";
  return websiteListingSource(biz?.sources);
}

/** OpenStreetMap listing no website is not an observation of the business's website. */
export function isWebsiteUnobserved(web: AuditRecord | undefined): boolean {
  return web?.status === "not_found" && web.signals?.missing_from_osm_only === true;
}

export const WEBSITE_ABSENCE_LABELS: Record<ReportLanguage, Record<WebsiteAbsence, string>> = {
  en: {
    openstreetmap: "No website listed in OpenStreetMap (unverified)",
    google_profile: "No website listed on the Google profile",
    source_listing: "No website listed in the source data (unverified)",
    social_page: "Listed website is a social or link page, not an own site",
    not_found_in_audit: "No own website found in the audit",
  },
  es: {
    openstreetmap: "Sin web indicada en OpenStreetMap (sin verificar)",
    google_profile: "Sin web indicada en el perfil de Google",
    source_listing: "Sin web indicada en la fuente de datos (sin verificar)",
    social_page: "La web indicada es una red social o página de enlaces, no un sitio propio",
    not_found_in_audit: "No se encontró web propia en la auditoría",
  },
};

/** Outreach hooks. Kept under ~125 characters so Mermaid label truncation never drops the caveat. */
export const WEBSITE_ABSENCE_HOOKS: Record<ReportLanguage, Record<WebsiteAbsence, string>> = {
  en: {
    openstreetmap: "OpenStreetMap lists no website (unverified): check first, then ask how customers find them.",
    google_profile: "Their Google profile lists no website: check first, then ask how customers find them.",
    source_listing: "The source data lists no website (unverified): check first, then ask how customers find them.",
    social_page: "The website they list is a social or link page, not a site of their own.",
    not_found_in_audit: "The audit found no website of their own: check first, then ask how customers find them.",
  },
  es: {
    openstreetmap: "OpenStreetMap no indica web (sin verificar): compruébalo y pregunta cómo les encuentran.",
    google_profile: "Su perfil de Google no indica web: compruébalo y pregunta cómo les encuentran.",
    source_listing: "La fuente no indica web (sin verificar): compruébalo y pregunta cómo les encuentran.",
    social_page: "La web que indican es una red social o página de enlaces, no un sitio propio.",
    not_found_in_audit: "La auditoría no encontró web propia: compruébalo y pregunta cómo les encuentran.",
  },
};

const VERIFY_FIRST_LABELS: Record<ReportLanguage, Record<VerifyFirstReason, string>> = {
  en: {
    no_website_listed: "No website listed in the source, which does not prove there is none",
    placeholder_website: "Listed website shows a parked or unfinished page",
    domain_not_found: "Listed web address was not found in DNS",
    website_error: "Listed web page was not found on its server",
  },
  es: {
    no_website_listed: "Sin web indicada en la fuente, lo que no prueba que no la tengan",
    placeholder_website: "La web indicada muestra una página aparcada o sin terminar",
    domain_not_found: "El DNS no encuentra la dirección web indicada",
    website_error: "El servidor no encontró la página web indicada",
  },
};

/** What was observed about one lead, naming the source when a website is only not listed. */
export function verifyFirstLabel(vf: Pick<VerifyFirst, "reason" | "source">, lang: ReportLanguage): string {
  if (vf.reason === "no_website_listed") {
    return (WEBSITE_ABSENCE_LABELS[lang] as Record<string, string>)[vf.source] ?? vf.source;
  }
  return VERIFY_FIRST_LABELS[lang][vf.reason] ?? vf.reason;
}

/** One entry per reason present in the records, each with its own next step. */
export function verifyFirstGroups(
  records: OpportunityRecord[],
  lang: ReportLanguage
): Array<{ label: string; count: number; next_step: string }> {
  const groups = new Map<string, { label: string; count: number; next_step: string }>();
  for (const { verify_first: vf } of records) {
    if (!vf) continue;
    const group = groups.get(vf.reason);
    if (group) group.count++;
    else {
      groups.set(vf.reason, {
        label: VERIFY_FIRST_LABELS[lang][vf.reason] ?? vf.reason,
        count: 1,
        next_step: vf.next_step,
      });
    }
  }
  return [...groups.values()];
}
