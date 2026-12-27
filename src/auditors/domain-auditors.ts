import type { MzmEnvConfig } from "../config.js";
import {
  WEBSITE_ABSENCE_LABELS,
  websiteAbsence,
  websiteListingSource,
} from "../intelligence/website-absence.js";
import type { AuditRecord, BusinessBase, EvidenceItem, GapItem, WebsiteListingSource } from "../types.js";
import { fetchWithTimeout, isoNow, mapWithConcurrency, sanitizeUrlForLog } from "../utils.js";
import { SHARED_SOCIAL_HOSTS } from "./website-auditor.js";

/** Where a listing field was looked up. Only a Google source says anything about the Google profile. */
const LISTED_IN: Record<WebsiteListingSource, string> = {
  openstreetmap: "in OpenStreetMap (unverified on Google)",
  google_profile: "on the Google profile",
  source_listing: "in the source data (unverified on Google)",
};

/**
 * MZM-02: Google Business Profile completeness auditor.
 * Weights sum to exactly 100 and normalize cleanly over observed dimensions
 * when operating in partial (Tier 2/3) mode so absent connector fields never penalize a business.
 */
export async function auditGbpBatch(
  businesses: BusinessBase[],
  config: MzmEnvConfig
): Promise<AuditRecord[]> {
  return mapWithConcurrency(businesses, config.concurrency, async (biz) => {
    const now = isoNow();
    let details: Record<string, unknown> | null = null;
    let source = "mzm_01_baseline_partial";
    let fetchWarning = "";

    if (config.connectors.googlePlacesKey && biz.place_id) {
      try {
        const res = await fetchWithTimeout(
          `https://places.googleapis.com/v1/places/${encodeURIComponent(biz.place_id)}`,
          {
            timeoutMs: config.httpTimeoutMs,
            headers: {
              "X-Goog-Api-Key": config.connectors.googlePlacesKey,
              "X-Goog-FieldMask":
                "id,primaryType,types,regularOpeningHours,websiteUri,internationalPhoneNumber,editorialSummary,accessibilityOptions,paymentOptions,parkingOptions,businessStatus",
            },
          }
        );
        if (res.ok) {
          details = (await res.json()) as Record<string, unknown>;
          source = "tier1_google_places_details";
        } else {
          fetchWarning = `Places Details HTTP ${res.status}; evaluated baseline.`;
        }
      } catch (err) {
        fetchWarning = `Places Details error (${sanitizeUrlForLog((err as Error).message)}); evaluated baseline.`;
      }
    }

    const listingSource = details ? "google_profile" : websiteListingSource(biz.sources);
    const isOsmOnlySource = listingSource === "openstreetmap";
    const listedIn = LISTED_IN[listingSource];
    const hasRealMapsListing = Boolean(biz.place_id || (biz.maps_url && !biz.maps_url_is_synthetic));
    if (!hasRealMapsListing && !biz.address && !biz.phone_e164) {
      if (isOsmOnlySource) {
        return {
          business_id: biz.business_id,
          status: "unavailable",
          score: null,
          confidence: 0.25,
          signals: { has_maps_listing: null, missing_from_osm_only: true },
          gaps: [],
          evidence: [
            {
              evidence_id: "ev_1",
              source,
              observed_at: now,
              note: "OSM-only record lacks address, phone, and Maps listing; cannot infer GBP absence without Tier 1/2 or manual Maps lookup.",
            },
          ],
        };
      }
      return {
        business_id: biz.business_id,
        status: "not_found",
        score: 0,
        confidence: 0.75,
        signals: { has_maps_listing: false },
        gaps: [
          {
            gap_id: "missing_gbp_listing",
            severity: "critical",
            summary:
              listingSource === "google_profile"
                ? "No verified Google Business Profile / Maps listing detected."
                : `No Google Business Profile / Maps listing found ${listedIn}.`,
            evidence_ref: "ev_1",
          },
        ],
        evidence: [
          {
            evidence_id: "ev_1",
            source,
            observed_at: now,
            note: "No place_id or verified maps_url in businesses_base.json",
          },
        ],
      };
    }

    const secondaryCats = Array.isArray(details?.types)
      ? (details.types as string[]).filter((t) => t !== details?.primaryType)
      : biz.secondary_categories ?? [];
    const hasHours = Boolean(
      (details?.regularOpeningHours && Object.keys(details.regularOpeningHours as object).length > 0) ||
        (biz.opening_hours &&
          typeof biz.opening_hours === "object" &&
          Object.keys(biz.opening_hours).length > 0)
    );
    const hasWebsite = Boolean(details?.websiteUri ?? biz.website_url);
    const hasPhone = Boolean(details?.internationalPhoneNumber ?? biz.phone_e164);
    const rawDesc = details?.editorialSummary;
    const hasDescription = Boolean(
      rawDesc &&
        ((typeof rawDesc === "string" && rawDesc.trim().length > 0) ||
          (typeof rawDesc === "object" && Object.keys(rawDesc as object).length > 0))
    );
    const hasAttributes = Boolean(
      details?.accessibilityOptions || details?.paymentOptions || details?.parkingOptions
    );
    const websiteUsesUtm = details?.websiteUri
      ? /[?&]utm_/i.test(String(details.websiteUri))
      : typeof biz.website_has_utm_raw === "boolean"
        ? biz.website_has_utm_raw
        : null;
    const hasWhatsappLink = Boolean(biz.whatsapp_url);

    // Exact 100-pt rubric: 15+15+15+10+15+10+10+5+5 = 100
    let earned = 0;
    let observable = 0;
    const gaps: GapItem[] = [];

    // Always observable baseline fields (70 pts)
    observable += 15;
    if (biz.primary_category && biz.primary_category !== "unknown") earned += 15;

    observable += 15;
    if (secondaryCats.length >= 2) earned += 15;
    else {
      gaps.push({
        gap_id: "missing_secondary_categories",
        severity: "medium",
        summary: `Only ${secondaryCats.length} secondary categories listed ${listedIn}.`,
        evidence_ref: "ev_1",
      });
    }

    observable += 15;
    if (hasHours) earned += 15;
    else {
      gaps.push({
        gap_id: "missing_opening_hours",
        severity: "high",
        summary: `No opening hours listed ${listedIn}.`,
        evidence_ref: "ev_1",
      });
    }

    observable += 10;
    if (hasPhone) earned += 10;
    else {
      gaps.push({
        gap_id: "missing_phone",
        severity: "high",
        summary: `No phone number listed ${listedIn}.`,
        evidence_ref: "ev_1",
      });
    }

    observable += 15;
    if (hasWebsite) earned += 15;
    else {
      gaps.push({
        gap_id: "missing_website_on_gbp",
        severity: "high",
        summary: WEBSITE_ABSENCE_LABELS.en[listingSource],
        evidence_ref: "ev_1",
      });
    }

    // Tier-1-only observable fields (20 pts)
    if (details) {
      observable += 10;
      if (hasDescription) earned += 10;
      else {
        gaps.push({
          gap_id: "missing_gbp_description",
          severity: "medium",
          summary: "GBP editorial description is missing.",
          evidence_ref: "ev_1",
        });
      }
      observable += 10;
      if (hasAttributes) earned += 10;
      else {
        gaps.push({
          gap_id: "missing_gbp_attributes",
          severity: "low",
          summary: "Key accessibility/payment/parking attributes are missing.",
          evidence_ref: "ev_1",
        });
      }
    }

    // WhatsApp (5 pts)
    observable += 5;
    if (hasWhatsappLink) earned += 5;

    // UTM tracking (5 pts — only counted when observable before URL normalization)
    if (websiteUsesUtm !== null) {
      observable += 5;
      if (websiteUsesUtm) earned += 5;
      // A link copied from another source says nothing about the one on the Google profile
      else if (hasWebsite && listingSource === "google_profile") {
        gaps.push({
          gap_id: "gbp_website_missing_utm",
          severity: "low",
          summary: "Website link on GBP lacks UTM tracking parameters.",
          evidence_ref: "ev_1",
        });
      }
    }

    const score = observable > 0 ? Math.min(100, Math.round((earned / observable) * 100)) : null;
    // Places Details v1 still does not expose Google Posts or Q&A, so always note partial depth honestly
    const status = "partial" as const;
    return {
      business_id: biz.business_id,
      status,
      score,
      confidence: details ? 0.8 : hasRealMapsListing ? 0.58 : 0.45,
      signals: {
        has_maps_listing: hasRealMapsListing || (listingSource === "google_profile" ? false : null),
        maps_url_is_synthetic: Boolean(biz.maps_url_is_synthetic),
        secondary_category_count: secondaryCats.length,
        hours_complete: hasHours,
        opening_hours: details?.regularOpeningHours ?? (hasHours ? biz.opening_hours : null),
        has_phone: hasPhone,
        has_website: hasWebsite,
        has_description: details ? hasDescription : null,
        has_attributes: details ? hasAttributes : null,
        has_whatsapp_link: hasWhatsappLink,
        website_uses_utm: websiteUsesUtm,
      },
      gaps,
      evidence: [
        {
          evidence_id: "ev_1",
          source,
          url: biz.maps_url ?? undefined,
          observed_at: now,
          note: details
            ? "Checked Google Places Details API (Posts/Q&A/claim status require browser enrichment)."
            : `${fetchWarning ? `${fetchWarning} ` : ""}Evaluated the fields listed ${listedIn}, normalized over ${observable} pts; ${listingSource === "google_profile" ? "Posts/Q&A/attributes require" : "the Google Business Profile was not checked and requires"} Tier 1 or browser enrichment.`,
        },
      ],
    };
  });
}

const COMPLAINT_PATTERNS: Array<{ theme: string; regex: RegExp; operational: boolean }> = [
  {
    theme: "unanswered_phone",
    regex:
      /no (cogen|contestan|atienden|responden).{0,20}(tel[eé]fono|m[oó]vil|celular|llama)|nadie contesta|contestador|never (answer|pick up)|voicemail/i,
    operational: true,
  },
  {
    theme: "slow_reply",
    regex:
      /tardan (en|mucho).{0,20}(contestar|responder)|slow (response|reply)|sin respuesta|days to reply/i,
    operational: true,
  },
  {
    theme: "booking_friction",
    regex:
      /dif[ií]cil.{0,20}(cita|reserv)|cita.{0,15}error|hard to book|me cancelaron (la )?cita|cancelled my appointment/i,
    operational: true,
  },
  {
    theme: "wrong_hours",
    regex:
      /google (pone|dice) abierto.{0,25}cerrado|estaba cerrado.{0,25}(pone|dice) abierto|wrong hours/i,
    operational: true,
  },
  {
    theme: "wait_time",
    regex: /(?<!no )espera.{0,15}(larga|hora|mucho)|(?<!no )long wait|(?<!no )major delay/i,
    operational: false,
  },
  {
    theme: "pricing_transparency",
    regex: /\bcar[oa]s?\b|precio.{0,15}(sorpresa|alto|abusivo)|\boverpriced\b|hidden fee/i,
    operational: false,
  },
];

/**
 * MZM-05: Reputation & reviews auditor.
 * Scales score accurately over observable metrics (rating 40, volume 40, recency 20).
 */
export async function auditReputationBatch(
  businesses: BusinessBase[],
  config: MzmEnvConfig
): Promise<AuditRecord[]> {
  return mapWithConcurrency(businesses, config.concurrency, async (biz) => {
    const now = isoNow();
    let rating = typeof biz.rating_raw === "number" ? biz.rating_raw : null;
    let reviewCount = typeof biz.review_count_raw === "number" ? biz.review_count_raw : null;
    let reviews: Array<{ rating?: number; text?: { text?: string }; publishTime?: string }> = [];
    let source = "mzm_01_baseline_metrics";
    let fetchWarning = "";

    if (config.connectors.googlePlacesKey && biz.place_id) {
      try {
        const res = await fetchWithTimeout(
          `https://places.googleapis.com/v1/places/${encodeURIComponent(biz.place_id)}`,
          {
            timeoutMs: config.httpTimeoutMs,
            headers: {
              "X-Goog-Api-Key": config.connectors.googlePlacesKey,
              "X-Goog-FieldMask": "rating,userRatingCount,reviews",
            },
          }
        );
        if (res.ok) {
          const data = (await res.json()) as {
            rating?: number;
            userRatingCount?: number;
            reviews?: Array<{ rating?: number; text?: { text?: string }; publishTime?: string }>;
          };
          rating = typeof data.rating === "number" ? data.rating : rating;
          reviewCount = typeof data.userRatingCount === "number" ? data.userRatingCount : reviewCount;
          reviews = data.reviews ?? [];
          source = "tier1_google_places_reviews";
        } else {
          fetchWarning = `Places Reviews HTTP ${res.status}; evaluated baseline.`;
        }
      } catch (err) {
        fetchWarning = `Places Reviews error (${sanitizeUrlForLog((err as Error).message)}).`;
      }
    }

    if (rating === null && reviewCount === null) {
      return {
        business_id: biz.business_id,
        status: "unavailable",
        score: null,
        confidence: 0.25,
        signals: { google_rating: null, google_review_count: null },
        gaps: [],
        evidence: [
          {
            evidence_id: "ev_1",
            source,
            observed_at: now,
            note: "No rating/review data available from current connector tier (configure GOOGLE_PLACES_API_KEY or enrich via mzm-05 skill).",
          },
        ],
      };
    }

    const ratingFromGoogle =
      source === "tier1_google_places_reviews" || websiteListingSource(biz.sources) === "google_profile";
    const ratingLabel = ratingFromGoogle ? "Google rating" : "rating in the source data";
    const negThemes = new Set<string>();
    const opPainSignals = new Set<string>();
    let daysSinceLastReview: number | null = null;
    if (reviews.length > 0) {
      const timestamps = reviews
        .map((r) => (r.publishTime ? Date.parse(r.publishTime) : NaN))
        .filter((t) => Number.isFinite(t));
      if (timestamps.length > 0) {
        daysSinceLastReview = Math.max(0, Math.round((Date.now() - Math.max(...timestamps)) / 86_400_000));
      }
      for (const r of reviews) {
        if ((r.rating ?? 5) <= 3 && r.text?.text) {
          for (const pat of COMPLAINT_PATTERNS) {
            if (pat.regex.test(r.text.text)) {
              negThemes.add(pat.theme);
              if (pat.operational) opPainSignals.add(pat.theme);
            }
          }
        }
      }
    }

    const gaps: GapItem[] = [];
    let earned = 0;
    let observable = 0;

    if (rating !== null) {
      observable += 40;
      if (rating >= 4.6) earned += 40;
      else if (rating >= 4.3) earned += 32;
      else if (rating >= 4.0) earned += 22;
      else earned += 10;
      if (rating < 4.2) {
        gaps.push({
          gap_id: "rating_below_4_2",
          severity: rating < 3.8 ? "critical" : "high",
          summary: `Average ${ratingLabel} is ${rating.toFixed(1)}/5, hurting click-through and trust.`,
          evidence_ref: "ev_1",
        });
      }
    }

    if (reviewCount !== null) {
      observable += 40;
      if (reviewCount >= 150) earned += 40;
      else if (reviewCount >= 60) earned += 30;
      else if (reviewCount >= 25) earned += 20;
      else if (reviewCount >= 10) earned += 12;
      else earned += 4;
      if (reviewCount < 30) {
        gaps.push({
          gap_id: "low_review_volume",
          severity: reviewCount < 10 ? "high" : "medium",
          summary: `Only ${reviewCount} reviews observed; low social proof vs. competitive local peers.`,
          evidence_ref: "ev_1",
        });
      }
    }

    if (daysSinceLastReview !== null) {
      observable += 20;
      if (daysSinceLastReview <= 21) earned += 20;
      else if (daysSinceLastReview <= 60) earned += 12;
      else {
        earned += 4;
        gaps.push({
          gap_id: "low_review_velocity",
          severity: "medium",
          summary: `Most recent visible review is ~${daysSinceLastReview} days old.`,
          evidence_ref: "ev_1",
        });
      }
    }

    for (const pain of opPainSignals) {
      gaps.push({
        gap_id: `review_pain_${pain}`,
        severity: "high",
        summary: `Negative reviews mention recurring operational issue: ${pain.replace(/_/g, " ")}.`,
        evidence_ref: "ev_1",
      });
    }

    const score = observable > 0 ? Math.max(0, Math.min(100, Math.round((earned / observable) * 100))) : null;
    const isFull = rating !== null && reviewCount !== null && reviews.length > 0;

    return {
      business_id: biz.business_id,
      status: isFull ? "ok" : "partial",
      score,
      confidence: isFull ? 0.8 : observable >= 80 ? 0.6 : 0.4,
      signals: {
        google_rating: rating,
        google_review_count: reviewCount,
        reviews_sampled: reviews.length,
        days_since_last_review: daysSinceLastReview,
        negative_themes: Array.from(negThemes),
        operational_pain_signals: Array.from(opPainSignals),
      },
      gaps,
      evidence: [
        {
          evidence_id: "ev_1",
          source,
          url: biz.maps_url ?? undefined,
          observed_at: now,
          note:
            reviews.length > 0
              ? `Analyzed ${reviews.length} reviews returned by Google Places API (max 5 via Details v1; owner reply rate requires browser/Tier 2 enrichment).`
              : `${fetchWarning ? `${fetchWarning} ` : ""}Scaled over ${observable} observable pts; owner reply rate and review text require Tier 1/2 or browser enrichment.`,
        },
      ],
    };
  });
}

function extractDomain(rawUrl: string | null | undefined): string {
  if (!rawUrl) return "";
  try {
    return new URL(rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`).hostname
      .toLowerCase()
      .replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Domain the business owns, or "" when the listing only links to a shared social/link-tree host. */
function extractOwnDomain(rawUrl: string | null | undefined): string {
  const host = extractDomain(rawUrl);
  return SHARED_SOCIAL_HOSTS.some((s) => host === s || host.endsWith(`.${s}`)) ? "" : host;
}

function nameWords(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Meta Ad Library matches search_terms anywhere in the ad text, so an ad only counts
 * for this business when the advertiser page name matches the business name.
 */
function isAdvertiserPage(pageName: string | undefined, businessName: string): boolean {
  const page = nameWords(pageName ?? "");
  const biz = nameWords(businessName);
  if (!page || !biz) return false;
  if (` ${page} `.includes(` ${biz} `)) return true;
  return page.includes(" ") && ` ${biz} `.includes(` ${page} `);
}

const META_ADS_LIMIT = 50;

/**
 * MZM-08: Paid media detection auditor.
 * Combines website ad-pixel/tag evidence from mzm-03 with Meta Ad Library API
 * (Tier 1) and SerpAPI Google Ads (Tier 2) when keys are available.
 */
export async function auditPaidMediaBatch(
  businesses: BusinessBase[],
  webRecords: AuditRecord[],
  countryCode: string,
  config: MzmEnvConfig
): Promise<AuditRecord[]> {
  const webById = new Map(webRecords.map((r) => [r.business_id, r]));
  const cc = (countryCode || "").toUpperCase();
  const validCc = /^[A-Z]{2}$/.test(cc) && cc !== "XX" ? cc : null;

  return mapWithConcurrency(businesses, config.concurrency, async (biz) => {
    const now = isoNow();
    const web = webById.get(biz.business_id);
    const webOk = web?.status === "ok";
    const noWebsite = web?.status === "not_found";
    const adTags = Array.isArray(web?.signals?.ad_tags_detected)
      ? (web!.signals.ad_tags_detected as string[])
      : [];
    const hasMetaPixel = adTags.includes("Meta Pixel");
    const hasGoogleAdsTag = adTags.includes("Google Ads Tag");
    const hasAnyPixel = adTags.length > 0;
    const bizDomain = extractOwnDomain(biz.website_url);

    let metaActiveCount: number | null = null;
    let googleActiveHint: boolean | null = null;
    const sources: string[] = [];
    if (webOk) sources.push("mzm_03_ad_tag_scan");

    if (config.connectors.metaAdLibraryToken && validCc) {
      try {
        const url = new URL("https://graph.facebook.com/v19.0/ads_archive");
        url.searchParams.set("ad_type", "ALL");
        url.searchParams.set("ad_active_status", "ACTIVE");
        url.searchParams.set("ad_reached_countries", JSON.stringify([validCc]));
        url.searchParams.set("search_terms", `"${biz.name}"`);
        url.searchParams.set("fields", "id,page_name,ad_delivery_start_time");
        url.searchParams.set("limit", String(META_ADS_LIMIT));
        const res = await fetchWithTimeout(url.toString(), {
          timeoutMs: config.httpTimeoutMs,
          headers: { Authorization: `Bearer ${config.connectors.metaAdLibraryToken}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { data?: Array<{ id: string; page_name?: string }> };
          const ads = data.data ?? [];
          const ownAds = ads.filter((ad) => isAdvertiserPage(ad.page_name, biz.name)).length;
          // A full page of other advertisers is inconclusive, not proof of zero ads
          if (ownAds > 0 || ads.length < META_ADS_LIMIT) {
            metaActiveCount = ownAds;
            sources.push("tier1_meta_ad_library_api");
          }
        }
      } catch {
        // leave null
      }
    }

    // Without an owned domain there is nothing to match ad destinations against
    if (config.connectors.serpApiKey && validCc && bizDomain) {
      try {
        const url = new URL("https://serpapi.com/search.json");
        url.searchParams.set("engine", "google");
        url.searchParams.set("q", biz.name);
        url.searchParams.set("gl", validCc.toLowerCase());
        url.searchParams.set("api_key", config.connectors.serpApiKey);
        const res = await fetchWithTimeout(url.toString(), { timeoutMs: config.httpTimeoutMs });
        if (res.ok) {
          const data = (await res.json()) as { ads?: Array<{ link?: string; displayed_link?: string }> };
          // Only count ads whose destination matches the business domain (ignore competitors bidding on brand)
          googleActiveHint = (data.ads ?? []).some((ad) => {
            const target = extractDomain(ad.link ?? ad.displayed_link);
            return target === bizDomain || target.endsWith(`.${bizDomain}`);
          });
          sources.push("tier2_serpapi_ads");
        }
      } catch {
        // leave null
      }
    }

    const verifiedMeta = metaActiveCount !== null;
    const verifiedGoogle = googleActiveHint !== null;
    const verifiedLibrary = verifiedMeta || verifiedGoogle;
    // Tags are known only when the page was read, or when a partial read already found some
    const tagsKnown = webOk || hasAnyPixel;
    const absence = websiteAbsence(biz, web);
    const notScanned = absence
      ? WEBSITE_ABSENCE_LABELS.en[absence]
      : `website audit: ${web?.status ?? "not run"}`;
    const tagSummary = hasAnyPixel ? adTags.join(", ") : tagsKnown ? "none" : `not scanned (${notScanned})`;
    const webMissingOsmOnly = noWebsite && web?.signals?.missing_from_osm_only === true;
    const canScore = verifiedLibrary || webOk || (noWebsite && !webMissingOsmOnly);

    const evidence: EvidenceItem[] = [
      {
        evidence_id: "ev_1",
        source: sources.join("+") || "mzm_08_no_source_available",
        url: biz.website_url ? sanitizeUrlForLog(biz.website_url) : undefined,
        observed_at: now,
        note: `Ad tags: ${tagSummary}. Meta Ad Library active: ${metaActiveCount ?? "not_checked"}. Google Ads domain match: ${googleActiveHint ?? "not_checked"}.`,
      },
    ];

    if (!canScore) {
      return {
        business_id: biz.business_id,
        status: "unavailable",
        score: null,
        confidence: 0.25,
        signals: {
          has_active_ads: null,
          meta_active_ads_count: null,
          google_active_ads_observed: null,
          ad_tags_detected: [],
          has_meta_pixel: null,
          has_google_ads_tag: null,
          transparency_checked: false,
        },
        gaps: [],
        evidence,
      };
    }

    const hasActiveAds =
      (metaActiveCount !== null && metaActiveCount > 0) || googleActiveHint === true;

    let score = 0;
    const gaps: GapItem[] = [];
    if (hasActiveAds) score += 50;
    if (hasMetaPixel) score += 20;
    if (hasGoogleAdsTag) score += 20;
    if (adTags.includes("TikTok Pixel") || adTags.includes("LinkedIn Insight Tag")) score += 10;

    if (hasAnyPixel && !hasActiveAds && verifiedLibrary) {
      gaps.push({
        gap_id: "pixel_installed_but_no_ads",
        severity: "medium",
        summary: `Ad pixel(s) (${adTags.join(", ")}) present on site, but no active ads detected.`,
        evidence_ref: "ev_1",
      });
    } else if (!hasActiveAds && (verifiedLibrary || !hasAnyPixel)) {
      gaps.push({
        gap_id: "no_active_paid_ads",
        severity: "low",
        summary: verifiedLibrary
          ? "No active paid campaigns detected on checked ad libraries."
          : `${tagsKnown ? "No ad tracking pixels detected" : `Ad activity unknown: ${notScanned}`} (ad libraries require Tier 1/2 key or browser verification).`,
        evidence_ref: "ev_1",
      });
    }
    if (!hasAnyPixel && !noWebsite && webOk) {
      gaps.push({
        gap_id: "missing_conversion_pixel",
        severity: "medium",
        summary: "No Meta/Google/TikTok conversion tracking pixels detected on website.",
        evidence_ref: "ev_1",
      });
    }

    const status = verifiedMeta && verifiedGoogle ? "ok" : "partial";
    return {
      business_id: biz.business_id,
      status,
      score: Math.min(100, score),
      confidence: verifiedMeta && verifiedGoogle ? 0.88 : verifiedLibrary ? 0.72 : 0.55,
      signals: {
        has_active_ads: verifiedLibrary ? hasActiveAds : null,
        meta_active_ads_count: metaActiveCount,
        google_active_ads_observed: googleActiveHint,
        ad_tags_detected: adTags,
        has_meta_pixel: hasMetaPixel || (webOk ? false : null),
        has_google_ads_tag: hasGoogleAdsTag || (webOk ? false : null),
        transparency_checked: verifiedLibrary,
      },
      gaps,
      evidence,
    };
  });
}
