import * as cheerio from "cheerio";
import { adapter as htmlTreeAdapter } from "parse5-htmlparser2-tree-adapter";
import type { MzmEnvConfig } from "../config.js";
import { WEBSITE_ABSENCE_LABELS, websiteListingSource } from "../intelligence/website-absence.js";
import type { AuditRecord, BusinessBase, EvidenceItem, GapItem } from "../types.js";
import {
  isoNow,
  isWhatsappContactUrl,
  mapWithConcurrency,
  safePublicFetchText,
  sanitizeUrlForLog,
  trimSlashes,
} from "../utils.js";
import { isDomainMissing } from "./domain-check.js";
import { hasLocalBusinessSchema } from "./local-schema.js";
import { classifyPage, visibleText } from "./page-state.js";

export const SHARED_SOCIAL_HOSTS = [
  "instagram.com",
  "facebook.com",
  "fb.com",
  "linktr.ee",
  "linkin.bio",
  "beacons.ai",
  "carrd.co",
  "taplink.cc",
  "tiktok.com",
  "twitter.com",
  "x.com",
  "youtube.com",
  "youtu.be",
  "linkedin.com",
  "t.me",
  "google.com",
  "maps.google.com",
  "business.site",
  "wa.me",
  "whatsapp.com",
];

function normalizeCandidateUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  return `https://${trimmed}`;
}

function isSocialOnlyUrl(rawUrl: string): boolean {
  try {
    const host = new URL(normalizeCandidateUrl(rawUrl)).hostname.toLowerCase().replace(/^www\./, "");
    return SHARED_SOCIAL_HOSTS.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

function detectCms(html: string): string | null {
  const lower = html.toLowerCase();
  if (lower.includes("wp-content") || lower.includes("wp-includes")) return "WordPress";
  if (lower.includes("static.wixstatic.com") || lower.includes("wixstatic.com")) return "Wix";
  if (lower.includes("cdn.shopify.com")) return "Shopify";
  if (lower.includes("data-wf-site") || lower.includes("website-files.com")) return "Webflow";
  if (lower.includes("static1.squarespace.com")) return "Squarespace";
  if (lower.includes("/_next/static") || lower.includes("__next_data__")) return "Next.js";
  if (lower.includes("prestashop")) return "PrestaShop";
  if (lower.includes("framerusercontent.com")) return "Framer";
  return null;
}

const BOOKING_LINK_RE = /\b(book|booking|bookings|reserve|reservations?|reservar?|reservas?|appointments?|cita|citas|turnos?)\b/;
const CONTACT_LINK_RE = /\b(contact|contact us|contacto|contactar|contactanos|enquire|enquir(?:y|ies)|inquir(?:e|y))\b/;

/**
 * Links and buttons that offer booking or a contact page, with any provider. They do not change the
 * score, but nobody should be told that something is missing when the page links to it.
 */
function detectContactLinks($: cheerio.CheerioAPI): { booking: boolean; contact: boolean } {
  const texts = $("a[href], button")
    .toArray()
    .filter((el) => !/^\s*(tel|mailto|sms):/i.test($(el).attr("href") ?? ""))
    .map((el) => {
      const href = ($(el).attr("href") ?? "").replace(/^[a-z]+:\/\/[^/]+/i, "");
      return `${$(el).text()} ${href}`.slice(0, 300).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/_/g, " ");
    });
  return { booking: texts.some((t) => BOOKING_LINK_RE.test(t)), contact: texts.some((t) => CONTACT_LINK_RE.test(t)) };
}

function detectBookingTools(html: string): string[] {
  const lower = html.toLowerCase();
  const hits: string[] = [];
  const patterns: Array<[RegExp, string]> = [
    [/(?:\/\/|\.)calendly\.com\//i, "Calendly"],
    [/(?:\/\/|\.)cal\.com\//i, "Cal.com"],
    [/(?:\/\/|\.)doctoralia\.[a-z.]{2,20}\//i, "Doctoralia"],
    [/(?:\/\/|\.)treatwell\.[a-z.]{2,20}\//i, "Treatwell"],
    [/(?:\/\/|\.)fresha\.com\//i, "Fresha"],
    [/(?:\/\/|\.)booksy\.com\//i, "Booksy"],
    [/(?:\/\/|\.)thefork\.[a-z.]{2,20}\//i, "TheFork"],
    [/(?:\/\/|\.)covermanager\.com\//i, "CoverManager"],
    [/(?:\/\/|\.)opentable\.[a-z.]{2,20}\//i, "OpenTable"],
    [/(?:\/\/|\.)acuityscheduling\.com\//i, "Acuity"],
    [/(?:\/\/|\.)simplybook\.[a-z.]{2,20}\//i, "SimplyBook"],
    [/(?:\/\/|\.)agendapro\.com\//i, "AgendaPro"],
    [/(?:\/\/|\.)mirai\.com\//i, "Mirai"],
    [/(?:\/\/|\.)roiback\.com\//i, "Roiback"],
    [/(?:\/\/|\.)paratytech\.com\//i, "ParatyTech"],
    [/(?:\/\/|\.)synxis\.com\//i, "SynXis"],
    [/(?:\/\/|\.)cloudbeds\.com\//i, "Cloudbeds"],
    [/(?:\/\/|\.)siteminder\.com\//i, "SiteMinder"],
    [/(?:\/\/|\.)availpro\.com\//i, "Availpro"],
    [/(?:\/\/|\.)makro\.rest\b/i, "Makro.rest"],
    [/(?:\/\/|\.)dish\.co\//i, "Dish.co"],
    [/(?:\/\/|\.)zenchef\.com\//i, "Zenchef"],
    [/(?:\/\/|\.)reservatio\.[a-z.]{2,20}\//i, "Reservatio"],
    [/(?:\/\/|\.)booking\.com\/hotel\//i, "Booking.com"],
  ];
  for (const [regex, label] of patterns) {
    if (regex.test(lower) && !hits.includes(label)) hits.push(label);
  }
  return hits;
}

export function detectBotChallenge(html: string, title: string, bodyText: string): boolean {
  const t = title.toLowerCase();
  const h = html.toLowerCase();
  const b = bodyText.toLowerCase();
  if (
    /^(just a moment|attention required! \| cloudflare|access denied|verify you are human|ddos-guard|checking your browser)/.test(
      t
    )
  ) {
    return true;
  }
  if (
    (h.includes("cf-browser-verification") ||
      h.includes("/cdn-cgi/challenge-platform/") ||
      h.includes("geo.captcha-delivery.com") ||
      h.includes("perimeterx")) &&
    b.length < 1500
  ) {
    return true;
  }
  if (
    b.length < 600 &&
    /(checking your browser before accessing|enable javascript and cookies to continue|verify you are human|please complete the security check)/.test(
      b
    )
  ) {
    return true;
  }
  return false;
}

function detectCrmAndChat(html: string): string[] {
  const lower = html.toLowerCase();
  const hits: string[] = [];
  const patterns: Array<[string, string]> = [
    ["hs-scripts.com", "HubSpot"],
    ["leadconnectorhq.com", "GoHighLevel"],
    ["tidio.co", "Tidio"],
    ["intercom.io", "Intercom"],
    ["crisp.chat", "Crisp"],
    ["tawk.to", "Tawk.to"],
    ["static.zdassets.com", "Zendesk"],
    ["embed.typeform.com", "Typeform"],
    ["tally.so/embed", "Tally"],
  ];
  for (const [needle, label] of patterns) {
    if (lower.includes(needle.toLowerCase()) && !hits.includes(label)) hits.push(label);
  }
  return hits;
}

function detectTrackingAndAdsTags(html: string): {
  analytics: string[];
  adTags: string[];
} {
  const analytics: string[] = [];
  const adTags: string[] = [];
  if (/googletagmanager\.com\/gtm\.js|\bGTM-[A-Z0-9]{4,}\b/.test(html)) analytics.push("GTM");
  if (/\bG-[A-Z0-9]{10}\b|gtag\(\s*['"]config['"]\s*,\s*['"]G-/.test(html)) analytics.push("GA4");
  if (/static\.hotjar\.com/i.test(html)) analytics.push("Hotjar");
  if (/clarity\.ms\/tag\//i.test(html)) analytics.push("Microsoft Clarity");

  if (/\bfbq\s*\(|connect\.facebook\.net\/[^"']{0,200}fbevents\.js/i.test(html)) adTags.push("Meta Pixel");
  if (/\bAW-[0-9]{6,}\b|googleadservices\.com\/pagead/i.test(html)) adTags.push("Google Ads Tag");
  if (/analytics\.tiktok\.com|ttq\.load\s*\(/i.test(html)) adTags.push("TikTok Pixel");
  if (/snap\.licdn\.com\/li\.lms-analytics|_linkedin_partner_id/i.test(html))
    adTags.push("LinkedIn Insight Tag");
  return { analytics, adTags };
}

function extractSocialLinks($: cheerio.CheerioAPI): Record<string, string> {
  const socials: Record<string, string> = {};
  $("a[href]").each((_, el) => {
    const raw = ($(el).attr("href") ?? "").trim();
    if (!raw) return;
    let parsed: URL;
    try {
      parsed = new URL(raw.startsWith("//") ? `https:${raw}` : raw);
    } catch {
      return;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const p = `/${trimSlashes(parsed.pathname.toLowerCase())}`;
    if (
      p === "/" ||
      p === "/tr" ||
      p.includes("sharer") ||
      p.includes("/share") ||
      p.includes("/sharing") ||
      p.includes("/intent/") ||
      p.includes("/plugins/") ||
      p.includes("/embed/") ||
      p.includes("/dialog/")
    ) {
      return;
    }

    if (!socials.instagram && (host === "instagram.com" || host === "m.instagram.com")) {
      socials.instagram = parsed.toString();
    } else if (!socials.facebook && (host === "facebook.com" || host === "m.facebook.com" || host === "fb.com")) {
      socials.facebook = parsed.toString();
    } else if (!socials.tiktok && host === "tiktok.com" && p.startsWith("/@")) {
      socials.tiktok = parsed.toString();
    } else if (!socials.linkedin && host.endsWith("linkedin.com")) {
      socials.linkedin = parsed.toString();
    } else if (!socials.youtube && (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be")) {
      socials.youtube = parsed.toString();
    } else if (!socials.x && (host === "twitter.com" || host === "x.com" || host === "mobile.twitter.com")) {
      socials.x = parsed.toString();
    }
  });
  return socials;
}

function isExcludedEmail(email: string): boolean {
  return (
    /\.(png|jpg|jpeg|svg|webp|gif|css|js|avif|ico|woff2?|pdf)$/i.test(email) ||
    /(example\.|sentry\.|wixpress|cloudflare|wordpress|noreply@|no-reply@|donotreply@|mailer-daemon@|postmaster@|godaddy|shopify|@wix\.com|@squarespace\.com|@webflow\.com|tudominio|yourdomain)/i.test(
      email
    )
  );
}

export function extractPublicEmail(html: string): string | null {
  const mailtoMatches = html.matchAll(/mailto:([a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]{1,253}\.[a-zA-Z]{2,24})/gi);
  for (const m of mailtoMatches) {
    const email = m[1].toLowerCase();
    if (!isExcludedEmail(email)) return email;
  }
  const matches = html.match(/(?<![a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]{1,253}\.[a-zA-Z]{2,24}/g) ?? [];
  for (const m of matches) {
    const email = m.toLowerCase();
    if (!isExcludedEmail(email)) return email;
  }
  return null;
}

async function fetchPageSpeed(
  url: string,
  apiKey: string,
  timeoutMs: number
): Promise<{
  score: number | null;
  lcpMs: number | null;
  cls: number | null;
} | null> {
  try {
    const psUrl = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
    psUrl.searchParams.set("url", url);
    psUrl.searchParams.set("strategy", "mobile");
    psUrl.searchParams.set("key", apiKey);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(timeoutMs, 20_000));
    try {
      const res = await fetch(psUrl.toString(), { signal: controller.signal });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        lighthouseResult?: {
          categories?: { performance?: { score?: number } };
          audits?: {
            "largest-contentful-paint"?: { numericValue?: number };
            "cumulative-layout-shift"?: { numericValue?: number };
          };
        };
      };
      const perf = data.lighthouseResult?.categories?.performance?.score;
      if (typeof perf !== "number") return null;
      return {
        score: Math.round(perf * 100),
        lcpMs:
          typeof data.lighthouseResult?.audits?.["largest-contentful-paint"]?.numericValue === "number"
            ? Math.round(data.lighthouseResult.audits["largest-contentful-paint"].numericValue)
            : null,
        cls:
          typeof data.lighthouseResult?.audits?.["cumulative-layout-shift"]?.numericValue === "number"
            ? Number(data.lighthouseResult.audits["cumulative-layout-shift"].numericValue.toFixed(3))
            : null,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/** Same depth at which Chromium stops nesting elements. */
const MAX_HTML_DEPTH = 512;
const MAX_LINK_LENGTH = 2_048;

/**
 * Parse third-party HTML. Extremely nested markup makes the parser quadratic and
 * overflows the stack in DOM traversal, so one hostile page could end a whole run.
 * The parser itself reports its open elements: counting tags in the source could be
 * fooled with closing tags that HTML ignores.
 */
function loadUntrustedHtml(html: string): cheerio.CheerioAPI {
  let depth = 0;
  const $ = cheerio.load(html, {
    treeAdapter: {
      ...htmlTreeAdapter,
      onItemPush: () => {
        if (++depth > MAX_HTML_DEPTH) {
          throw new Error(`HTML nested deeper than ${MAX_HTML_DEPTH} levels; page not analyzed.`);
        }
      },
      onItemPop: () => {
        depth--;
      },
    },
  });
  // No real link is this long, and trimming or matching one with thousands of slashes is quadratic
  $("[href], [action]").each((_, el) => {
    for (const name of ["href", "action"]) {
      if (($(el).attr(name)?.length ?? 0) > MAX_LINK_LENGTH) $(el).removeAttr(name);
    }
  });
  return $;
}

export async function auditSingleWebsite(
  biz: BusinessBase,
  config: MzmEnvConfig,
  includePagespeed = true
): Promise<AuditRecord> {
  const now = isoNow();
  const urlRaw = biz.website_url?.trim() ?? "";
  const listingSource = websiteListingSource(biz.sources);
  const isOsmOnlySource = listingSource === "openstreetmap";

  if (!urlRaw) {
    return {
      business_id: biz.business_id,
      status: "not_found",
      score: 0,
      confidence: isOsmOnlySource ? 0.6 : 0.9,
      signals: { has_own_domain: false, missing_from_osm_only: isOsmOnlySource },
      gaps: [
        {
          gap_id: "no_website",
          severity: isOsmOnlySource ? "high" : "critical",
          summary: `${WEBSITE_ABSENCE_LABELS.en[listingSource]}; check with a web search before pitching.`,
          evidence_ref: "ev_1",
        },
      ],
      evidence: [
        {
          evidence_id: "ev_1",
          source: "mzm_01_baseline",
          observed_at: now,
          note: "website_url empty in businesses_base.json; not listed there, which does not prove absence.",
        },
      ],
    };
  }

  const candidateUrl = normalizeCandidateUrl(urlRaw);

  if (isSocialOnlyUrl(candidateUrl)) {
    return {
      business_id: biz.business_id,
      status: "not_found",
      score: 0,
      confidence: 0.9,
      signals: { has_own_domain: false, website_points_to_social: true, url: sanitizeUrlForLog(candidateUrl) },
      gaps: [
        {
          gap_id: "no_website",
          severity: "critical",
          summary: "Website field points to a social/link-tree page instead of an owned conversion website.",
          evidence_ref: "ev_1",
        },
      ],
      evidence: [
        {
          evidence_id: "ev_1",
          source: "mzm_03_url_check",
          url: sanitizeUrlForLog(candidateUrl),
          observed_at: now,
          note: "Shared social host detected instead of owned domain",
        },
      ],
    };
  }

  let fetched: { finalUrl: string; status: number; contentType: string; text: string; ttfbMs: number };
  try {
    fetched = await safePublicFetchText(candidateUrl, {
      timeoutMs: Math.min(config.httpTimeoutMs, 7_000),
      maxRedirects: 5,
      maxBytes: 2 * 1024 * 1024,
      headers: {
        "User-Agent": config.userAgent,
        Accept: "text/html,application/xhtml+xml",
      },
    });
  } catch (err) {
    const domainMissing =
      (err as NodeJS.ErrnoException).code === "ENOTFOUND" && (await isDomainMissing(new URL(candidateUrl).hostname));
    const msg = domainMissing
      ? "The listed web address did not resolve: DNS answered NXDOMAIN. It may have expired or be misspelled in the listing."
      : sanitizeUrlForLog((err as Error).message);
    return {
      business_id: biz.business_id,
      status: "error",
      score: null,
      confidence: 0.25,
      signals: { url: sanitizeUrlForLog(candidateUrl), ...(domainMissing ? { domain_not_found: true } : {}) },
      gaps: [],
      evidence: [
        {
          evidence_id: "ev_1",
          source: "mzm_03_safe_fetch",
          url: sanitizeUrlForLog(candidateUrl),
          observed_at: now,
          note: msg,
        },
      ],
    };
  }

  const safeFinalUrl = sanitizeUrlForLog(fetched.finalUrl);
  if ([401, 403, 406, 429, 451].includes(fetched.status)) {
    return {
      business_id: biz.business_id,
      status: "blocked",
      score: null,
      confidence: 0.3,
      signals: { url: safeFinalUrl, http_status: fetched.status },
      gaps: [],
      evidence: [
        {
          evidence_id: "ev_1",
          source: "mzm_03_http_fetch",
          url: safeFinalUrl,
          observed_at: now,
          note: `HTTP ${fetched.status} (WAF/auth/rate limit/bot check); business not penalized.`,
        },
      ],
    };
  }

  if (fetched.status >= 500) {
    return {
      business_id: biz.business_id,
      status: "error",
      score: null,
      confidence: 0.3,
      signals: { url: safeFinalUrl, http_status: fetched.status },
      gaps: [],
      evidence: [
        {
          evidence_id: "ev_1",
          source: "mzm_03_http_fetch",
          url: safeFinalUrl,
          observed_at: now,
          note: `Server error HTTP ${fetched.status}; transient outage not scored.`,
        },
      ],
    };
  }

  if (fetched.status >= 400) {
    return {
      business_id: biz.business_id,
      status: "partial",
      score: 10,
      confidence: 0.7,
      signals: { has_own_domain: true, url: safeFinalUrl, http_status: fetched.status },
      gaps: [
        {
          gap_id: "http_error_status",
          severity: "critical",
          summary: `Website returned HTTP ${fetched.status}.`,
          evidence_ref: "ev_1",
        },
      ],
      evidence: [
        {
          evidence_id: "ev_1",
          source: "mzm_03_http_fetch",
          url: safeFinalUrl,
          observed_at: now,
          note: `HTTP ${fetched.status} client error; error page HTML not scored as conversion content.`,
        },
      ],
    };
  }

  const html = fetched.text;
  const htmlBytes = Buffer.byteLength(html, "utf-8");
  let $: cheerio.CheerioAPI;
  try {
    $ = loadUntrustedHtml(html);
  } catch (err) {
    return {
      business_id: biz.business_id,
      status: "error",
      score: null,
      confidence: 0.25,
      signals: { url: safeFinalUrl, http_status: fetched.status },
      gaps: [],
      evidence: [
        {
          evidence_id: "ev_1",
          source: "mzm_03_html_parse",
          url: safeFinalUrl,
          observed_at: now,
          note: (err as Error).message,
        },
      ],
    };
  }
  const httpsValid = fetched.finalUrl.startsWith("https://");
  const title = $("title").first().text().trim();
  const bodyText = visibleText($);

  if (detectBotChallenge(html, title, bodyText)) {
    return {
      business_id: biz.business_id,
      status: "blocked",
      score: null,
      confidence: 0.3,
      signals: {
        url: safeFinalUrl,
        http_status: fetched.status,
        bot_challenge_detected: true,
      },
      gaps: [],
      evidence: [
        {
          evidence_id: "ev_1",
          source: "mzm_03_http_html_crawler",
          url: safeFinalUrl,
          observed_at: now,
          note: `HTTP ${fetched.status} served a WAF/bot-check interstitial; business not penalized.`,
        },
      ],
    };
  }

  const pageState = classifyPage($, { url: fetched.finalUrl, html, title, bodyText });
  if (pageState === "unreadable") {
    return {
      business_id: biz.business_id,
      status: "unavailable",
      score: null,
      confidence: 0.3,
      signals: {
        has_own_domain: true,
        content_unreadable: true,
        url: safeFinalUrl,
        http_status: fetched.status,
        https_valid: httpsValid,
        html_bytes: htmlBytes,
        title: title || null,
      },
      gaps: [],
      evidence: [
        {
          evidence_id: "ev_1",
          source: "mzm_03_http_html_crawler",
          url: safeFinalUrl,
          observed_at: now,
          note: `HTTP ${fetched.status}, but the content could not be read from the HTML (visible text ${bodyText.length} chars; the rest needs scripts, frames, images or another page). Open it in a browser; business not penalized.`,
        },
      ],
    };
  }

  if (pageState === "placeholder") {
    return {
      business_id: biz.business_id,
      status: "partial",
      score: httpsValid ? 15 : 8,
      confidence: 0.72,
      signals: {
        has_own_domain: true,
        is_parked_or_placeholder: true,
        url: safeFinalUrl,
        http_status: fetched.status,
        https_valid: httpsValid,
        html_bytes: htmlBytes,
        ttfb_ms: fetched.ttfbMs,
        title: title || null,
      },
      gaps: [
        {
          gap_id: "parked_or_placeholder_site",
          severity: "critical",
          summary: "Domain serves a parked/placeholder/coming-soon stub instead of an active conversion website.",
          evidence_ref: "ev_1",
        },
      ],
      evidence: [
        {
          evidence_id: "ev_1",
          source: "mzm_03_http_html_crawler",
          url: safeFinalUrl,
          observed_at: now,
          note: `HTTP ${fetched.status}, ${htmlBytes} bytes stub/placeholder detected (visible text ${bodyText.length} chars).`,
        },
      ],
    };
  }

  const h1 = $("h1").first().text().trim();
  const metaDesc = ($('meta[name="description"]').attr("content") ?? "").trim();
  const lang = ($("html").attr("lang") ?? "").trim();
  const viewport = ($('meta[name="viewport"]').attr("content") ?? "").trim();
  const mobileViewportOk = /width\s*=\s*device-width/i.test(viewport);
  const hasLocalSchema = hasLocalBusinessSchema($);

  const hasTelLink = $('a[href^="tel:" i]').length > 0;
  const contactLinks = detectContactLinks($);
  const whatsappHref = $("a[href]")
    .toArray()
    .map((el) => $(el).attr("href"))
    .find((href) => isWhatsappContactUrl(href, fetched.finalUrl));
  const whatsappLink = whatsappHref ? new URL(whatsappHref.trim(), fetched.finalUrl).toString() : null;
  const hasWhatsappWidget = /joinchat|qlwapp|ht-ctc-chat|whatsapp-widget/i.test(html);
  const hasWhatsapp = Boolean(whatsappLink) || hasWhatsappWidget;

  // Exclude site search, WooCommerce cart/checkout, and newsletter-only forms from lead-form counts
  const leadForms = $("form").filter((_, el) => {
    const f = $(el);
    const role = (f.attr("role") ?? "").toLowerCase();
    const cls = (f.attr("class") ?? "").toLowerCase();
    const id = (f.attr("id") ?? "").toLowerCase();
    const action = (f.attr("action") ?? "").toLowerCase();
    if (role === "search") return false;
    if (/(search|cart|checkout|woocommerce-cart|wc-ajax|login|lost_password|wp-login|commentform|newsletter)/i.test(`${cls} ${id} ${action}`)) {
      return false;
    }
    if (f.find('input[type="search"], input[name="s"]').length > 0) return false;
    return f.find("input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select").length > 0;
  });
  const formCount = leadForms.length;
  const firstFormFields =
    formCount > 0
      ? leadForms
          .first()
          .find("input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select")
          .length
      : 0;

  const hasLegalLinks = $("a[href]")
    .toArray()
    .some((el) => /privacidad|privacy|aviso legal|cookies|terms|términos|legal/i.test(`${$(el).text()} ${$(el).attr("href") ?? ""}`));
  const cms = detectCms(html);
  const bookingTools = detectBookingTools(html);
  const crmTools = detectCrmAndChat(html);
  const { analytics, adTags } = detectTrackingAndAdsTags(html);
  const socialLinks = extractSocialLinks($);
  const publicEmail = extractPublicEmail(html);
  const unoptimizedImgs = $("img")
    .toArray()
    .filter((img) => !$(img).attr("loading") && !$(img).attr("srcset")).length;

  let psResult: { score: number | null; lcpMs: number | null; cls: number | null } | null = null;
  if (includePagespeed && config.connectors.googlePagespeedKey) {
    psResult = await fetchPageSpeed(fetched.finalUrl, config.connectors.googlePagespeedKey, config.httpTimeoutMs);
  }
  const hasPsScore = psResult !== null && psResult.score !== null;

  const gaps: GapItem[] = [];
  const evidence: EvidenceItem[] = [
    {
      evidence_id: "ev_1",
      source: "mzm_03_http_html_crawler",
      url: safeFinalUrl,
      observed_at: now,
      note: `HTTP ${fetched.status}, ${Math.round(htmlBytes / 1024)} KB, TTFB ${fetched.ttfbMs} ms${hasPsScore ? `, PageSpeed ${psResult!.score}` : ""}`,
    },
  ];

  // Exact 100-pt rubric: Tech/HTTPS (20) + Mobile/Speed (25) + Offer (20) + Conversion (25) + Trust (10)
  let score = 10; // HTTP 2xx/3xx reachable
  if (httpsValid) score += 6;
  else {
    gaps.push({
      gap_id: "no_https",
      severity: "high",
      summary: "Website does not enforce HTTPS.",
      evidence_ref: "ev_1",
    });
  }
  if (hasLegalLinks) score += 4;

  if (mobileViewportOk) score += 10;
  else {
    gaps.push({
      gap_id: "not_mobile_responsive",
      severity: "high",
      summary: "Missing responsive viewport meta tag.",
      evidence_ref: "ev_1",
    });
  }
  if (hasPsScore) {
    score += Math.round((psResult!.score! / 100) * 15);
    if (psResult!.score! < 50) {
      gaps.push({
        gap_id: "slow_mobile_pagespeed",
        severity: "high",
        summary: `Mobile PageSpeed score is ${psResult!.score}/100 (LCP ${psResult!.lcpMs ?? "?"} ms).`,
        evidence_ref: "ev_1",
      });
    }
  } else {
    if (fetched.ttfbMs < 900) score += 10;
    else if (fetched.ttfbMs < 2000) score += 6;
    else {
      gaps.push({
        gap_id: "slow_ttfb",
        severity: "medium",
        summary: `Slow initial HTML response (${fetched.ttfbMs} ms).`,
        evidence_ref: "ev_1",
      });
    }
    if (htmlBytes < 350_000) score += 5;
  }

  if (title.length >= 10) score += 7;
  if (h1.length >= 4) score += 7;
  else {
    gaps.push({
      gap_id: "missing_h1_offer",
      severity: "medium",
      summary: "Missing clear H1 headline describing main offer.",
      evidence_ref: "ev_1",
    });
  }
  if (metaDesc.length >= 40) score += 6;

  if (hasTelLink) score += 5;
  if (hasWhatsapp) score += 7;
  else {
    gaps.push({
      gap_id: "missing_whatsapp_cta",
      severity: "medium",
      summary: "No WhatsApp quick-contact link/widget detected.",
      evidence_ref: "ev_1",
    });
  }
  if (formCount > 0) score += 6;
  else {
    gaps.push({
      gap_id: "missing_contact_form",
      severity: "high",
      summary: "No lead-capture form detected on homepage.",
      evidence_ref: "ev_1",
    });
  }
  if (bookingTools.length > 0) score += 7;
  else {
    gaps.push({
      gap_id: "missing_booking_cta",
      severity: "medium",
      summary: "No online booking/scheduling widget detected.",
      evidence_ref: "ev_1",
    });
  }

  if (hasLocalSchema) score += 5;
  if (Object.keys(socialLinks).length > 0) score += 5;

  if (firstFormFields > 5) {
    gaps.push({
      gap_id: "high_form_friction",
      severity: "medium",
      summary: `Lead form contains ${firstFormFields} fields, increasing mobile drop-off.`,
      evidence_ref: "ev_1",
    });
  }

  return {
    business_id: biz.business_id,
    status: "ok",
    score: Math.max(0, Math.min(100, score)),
    confidence: hasPsScore ? 0.92 : 0.78,
    signals: {
      has_own_domain: true,
      is_parked_or_placeholder: false,
      url: safeFinalUrl,
      http_status: fetched.status,
      https_valid: httpsValid,
      cms_detected: cms,
      html_bytes: htmlBytes,
      ttfb_ms: fetched.ttfbMs,
      measurement_tier: hasPsScore ? "tier1_google_pagespeed_api" : "tier3_html_speed_heuristic",
      mobile_performance_score: hasPsScore ? psResult!.score : null,
      lcp_ms: hasPsScore ? psResult!.lcpMs : null,
      cls: hasPsScore ? psResult!.cls : null,
      mobile_viewport_ok: mobileViewportOk,
      lang: lang || null,
      title: title || null,
      h1: h1 || null,
      meta_description_present: metaDesc.length > 0,
      has_local_schema: hasLocalSchema,
      has_tel_link: hasTelLink,
      has_whatsapp: hasWhatsapp,
      whatsapp_url_detected: whatsappLink,
      form_count: formCount,
      first_form_fields: firstFormFields,
      has_legal_links: hasLegalLinks,
      booking_tools_detected: bookingTools,
      booking_link_seen: contactLinks.booking,
      contact_page_link_seen: contactLinks.contact,
      crm_or_chat_detected: crmTools,
      analytics_detected: analytics,
      ad_tags_detected: adTags,
      social_links_detected: socialLinks,
      public_email_detected: publicEmail,
      unoptimized_images_est: unoptimizedImgs,
    },
    gaps,
    evidence,
  };
}

export async function auditWebsitesBatch(
  businesses: BusinessBase[],
  config: MzmEnvConfig,
  includePagespeed = true
): Promise<AuditRecord[]> {
  return mapWithConcurrency(businesses, config.concurrency, (biz) =>
    auditSingleWebsite(biz, config, includePagespeed)
  );
}
