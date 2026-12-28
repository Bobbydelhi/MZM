import type { MzmEnvConfig } from "./config.js";
import type { BusinessBase, OpportunitiesEnvelope, UpcomingHoliday } from "./types.js";
import { mapWithConcurrency, readBodyWithLimit } from "./utils.js";

/**
 * Free public APIs that need no key. Each one only adds information: when it fails or is turned off
 * (MZM_FREE_APIS=off), the run continues without it and nothing is guessed.
 */

const DAY_MS = 86_400_000;
const HOLIDAY_WINDOW_DAYS = 30;
const MAX_ARCHIVE_LOOKUPS = 10;
const MAX_BYTES = 512 * 1024;
/** Limit for the holidays and saved copies of one run, however many requests that takes. */
const EXTRAS_TIMEOUT_MS = 15_000;

/** Larger than any region; a whole continent means the search went wrong. */
const MAX_ZONE_DEGREES = 15;

const isRealDate = (date: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(`${date}T00:00:00Z`)) &&
  new Date(`${date}T00:00:00Z`).toISOString().startsWith(date);

/** The signal has to cover the body too: a server can answer at once and then send it very slowly. */
async function getJson(url: URL, config: MzmEnvConfig, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url.toString(), {
    signal,
    headers: { "User-Agent": config.userAgent, Accept: "application/json" },
  });
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    if (res.status === 204) return null;
    throw new Error(`HTTP ${res.status}`);
  }
  return JSON.parse(await readBodyWithLimit(res, MAX_BYTES));
}

export interface PhotonPlace {
  /** What was found, so the user can tell whether it is the right place. */
  name: string;
  countryCode: string | null;
  center: [number, number];
  boundingBox: { ne: [number, number]; sw: [number, number] };
}

/** Photon (komoot) searches the same OpenStreetMap data as Nominatim, so it can stand in when that is down. */
export async function geocodeWithPhoton(
  zoneQuery: string,
  countryCode: string | undefined,
  config: MzmEnvConfig
): Promise<PhotonPlace | null> {
  if (!config.freeApis) return null;
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", zoneQuery);
  url.searchParams.set("limit", "1");
  if (countryCode && /^[a-z]{2}$/i.test(countryCode)) url.searchParams.set("countrycode", countryCode.toUpperCase());
  try {
    const data = (await getJson(url, config, AbortSignal.timeout(config.httpTimeoutMs))) as {
      features?: Array<{
        properties?: { extent?: unknown; countrycode?: unknown; osm_key?: unknown; name?: unknown; state?: unknown; country?: unknown };
        geometry?: { coordinates?: unknown };
      }>;
    } | null;
    const place = data?.features?.[0];
    const extent = place?.properties?.extent;
    const point = place?.geometry?.coordinates;
    // A town, district or region, not a shop or street that happens to share the name
    if (place?.properties?.osm_key !== "place" && place?.properties?.osm_key !== "boundary") return null;
    // Without an extent there is no area to search
    if (!Array.isArray(extent) || extent.length !== 4 || !Array.isArray(point)) return null;
    // Order used by Photon: west, north, east, south
    const numbers = [...extent, point[0], point[1]];
    if (!numbers.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
    const [west, north, east, south, lon, lat] = numbers as number[];
    if (west < -180 || east > 180 || south < -90 || north > 90) return null;
    if (lat <= south || lat >= north || lon <= west || lon >= east) return null;
    if (north - south > MAX_ZONE_DEGREES || east - west > MAX_ZONE_DEGREES) return null;
    const cc = place.properties.countrycode;
    const found = typeof cc === "string" && /^[a-z]{2}$/i.test(cc) ? cc.toUpperCase() : null;
    if (countryCode && found !== countryCode.toUpperCase()) return null;
    const { name, state, country } = place.properties;
    const label = [name, state, country].filter((v): v is string => typeof v === "string" && v.trim() !== "");
    return {
      name: label.join(", ").replace(/\s+/g, " ").slice(0, 120) || `${lat}, ${lon}`,
      countryCode: found,
      center: [lat, lon],
      boundingBox: { ne: [north, east], sw: [south, west] },
    };
  } catch {
    return null;
  }
}

/** Public holidays in the next 30 days, from Nager.Date. Empty when the country is not covered. */
export async function fetchUpcomingHolidays(
  countryCode: string,
  today: string,
  config: MzmEnvConfig,
  signal: AbortSignal = AbortSignal.timeout(EXTRAS_TIMEOUT_MS)
): Promise<UpcomingHoliday[] | null> {
  if (!config.freeApis || !/^[A-Z]{2}$/.test(countryCode) || countryCode === "XX") return null;
  const start = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(start)) return null;
  const last = new Date(start + HOLIDAY_WINDOW_DAYS * DAY_MS).toISOString().slice(0, 10);
  const years = [...new Set([today.slice(0, 4), last.slice(0, 4)])];
  try {
    const lists = await Promise.all(
      years.map((year) => getJson(new URL(`https://date.nager.at/api/v3/PublicHolidays/${year}/${countryCode}`), config, signal))
    );
    if (lists.some((l) => l === null)) return null; // 204: country not covered
    const byKey = new Map<string, UpcomingHoliday>();
    for (const h of lists.flat() as Array<Record<string, unknown>>) {
      const date = h?.date;
      if (typeof date !== "string" || !isRealDate(date) || date < today || date > last) continue;
      if (Array.isArray(h.types) && !h.types.includes("Public")) continue;
      const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 80) : "");
      const name = text(h.name);
      if (!name) continue;
      byKey.set(`${date} ${name}`, { date, name, local_name: text(h.localName) || name, nationwide: h.global === true });
    }
    return [...byKey.values()].sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return null;
  }
}

/** Latest saved copy of a website in the Internet Archive. */
async function fetchLastArchivedCopy(
  website: string,
  config: MzmEnvConfig,
  signal: AbortSignal
): Promise<{ date: string; url: string } | null> {
  let target: URL;
  try {
    target = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`);
  } catch {
    return null;
  }
  const api = new URL("https://archive.org/wayback/available");
  // Host and path only: a listed address can carry tracking or personal parameters
  if (/@|%40/.test(target.pathname)) return null;
  api.searchParams.set("url", `${target.hostname}${target.pathname}`);
  try {
    const data = (await getJson(api, config, signal)) as {
      archived_snapshots?: { closest?: { available?: unknown; status?: unknown; timestamp?: unknown; url?: unknown } };
    } | null;
    const copy = data?.archived_snapshots?.closest;
    const stamp = /^(\d{4})(\d{2})(\d{2})\d{6}$/.exec(String(copy?.timestamp ?? ""));
    if (!copy || copy.available !== true || String(copy.status) !== "200" || !stamp || typeof copy.url !== "string") return null;
    const link = new URL(copy.url);
    const date = `${stamp[1]}-${stamp[2]}-${stamp[3]}`;
    if (link.host !== "web.archive.org" || link.username || link.password || !isRealDate(date)) return null;
    link.protocol = "https:";
    return { date, url: link.toString() };
  } catch {
    return null;
  }
}

/** Add holidays and saved copies of broken websites to scored results, in place. */
export async function addFreeApiData(
  opportunities: OpportunitiesEnvelope,
  businesses: BusinessBase[],
  context: { countryCode: string; date: string },
  config: MzmEnvConfig
): Promise<void> {
  if (!config.freeApis) return;
  const websites = new Map(businesses.map((b) => [b.business_id, b.website_url?.trim()]));
  const broken = opportunities.records
    .filter((r) => r.verify_first && r.verify_first.reason !== "no_website_listed" && websites.get(r.business_id))
    .slice(0, MAX_ARCHIVE_LOOKUPS);
  const signal = AbortSignal.timeout(EXTRAS_TIMEOUT_MS);
  const [holidays] = await Promise.all([
    fetchUpcomingHolidays(context.countryCode, context.date, config, signal),
    mapWithConcurrency(broken, 5, async (rec) => {
      const copy = await fetchLastArchivedCopy(websites.get(rec.business_id)!, config, signal);
      if (copy) rec.verify_first!.archived_copy = copy;
    }),
  ]);
  if (holidays) opportunities.upcoming_holidays = holidays;
}
