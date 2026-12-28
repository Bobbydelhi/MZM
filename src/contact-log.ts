import fs from "node:fs/promises";
import path from "node:path";
import { SHARED_SOCIAL_HOSTS } from "./auditors/website-auditor.js";
import type { AuditRecord, BusinessBase, OpportunitiesEnvelope, OpportunityRecord } from "./types.js";
import { readJsonIfExists } from "./fs-bridge.js";
import { assertInsideOutputDirReal } from "./utils.js";

/**
 * Who has been contacted, in every run. One JSON object per line in `contact-log.jsonl`, at the top
 * of MZM_OUTPUT_DIR, so that a business that said no stays out of later searches too.
 */
export const CONTACT_LOG_FILE = "contact-log.jsonl";
export const CONTACT_STATUSES = ["contacted", "interested", "meeting", "won", "lost", "do_not_contact"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export interface ContactEntry {
  date: string;
  status: ContactStatus;
  business: string;
  zone_id?: string;
  phone?: string;
  website?: string;
  email?: string;
  channel?: string;
  /** The business agreed to receive email. */
  email_ok?: boolean;
  note?: string;
}

export interface ContactLog {
  path: string;
  entries: ContactEntry[];
  /** Lines that could not be read: one of them may be a "do not contact". */
  unreadable_lines: number[];
}

const MAX_LOG_BYTES = 2 * 1024 * 1024;
const MAX_UNREADABLE_LINES = 200;

/** Directories and booking sites: many businesses share the domain, each with its own page. */
const SHARED_HOSTS = [
  ...SHARED_SOCIAL_HOSTS,
  "instagr.am", "facebook.es", "pinterest.com", "pinterest.es", "g.page", "goo.gl", "bit.ly", "tinyurl.com",
  "booksy.com", "treatwell.com", "treatwell.es", "treatwell.co.uk", "fresha.com", "doctoralia.com", "doctoralia.es", "doctolib.com",
  "thefork.com", "thefork.es", "eltenedor.es", "opentable.com", "just-eat.es", "just-eat.co.uk", "glovoapp.com", "ubereats.com",
  "deliveroo.co.uk", "doordash.com", "booking.com", "tripadvisor.com", "tripadvisor.es", "tripadvisor.co.uk", "yelp.com", "yelp.es",
  "yelp.co.uk", "paginasamarillas.es", "yell.com", "yellowpages.com", "etsy.com", "amazon.com", "ebay.com",
  "vk.com", "line.me", "idealista.com", "linkr.bio", "linkbio.co", "milkshake.app",
];
/** Free sites where each business has its own subdomain. */
const SUBDOMAIN_HOSTS = ["business.site", "carrd.co"];

const plain = (v: unknown) =>
  typeof v === "string"
    ? v.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()
    : "";

const emailKey = (v: unknown) => (typeof v === "string" && v.includes("@") ? v.trim().toLowerCase().replace(/^mailto:/, "") : "");

/** Digits without the trunk zero, so "0163 296 0151" and "+44 163 296 0151" end the same. */
const phoneKey = (v: unknown) =>
  typeof v === "string" ? v.replace(/(?:ext\.?|x|#)\s*\d+\s*$/i, "").replace(/\(0\)/g, "").replace(/\D/g, "").replace(/^0+/, "") : "";

const whatsappKey = (v: unknown) =>
  typeof v === "string" ? (v.match(/(?:wa\.me\/|phone=)(?:\+|%2B)?(\d{8,})/i)?.[1] ?? "") : "";

function samePhone(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 8 && long.endsWith(short);
}

/** The domain, or the whole page address on a site that many businesses share. */
function websiteKey(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(v.trim()) ? v.trim() : `https://${v.trim()}`);
    const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
    if (!host.includes(".")) return "";
    if (SUBDOMAIN_HOSTS.some((s) => host.endsWith(`.${s}`))) return host;
    if (!SHARED_HOSTS.some((s) => host === s || host.endsWith(`.${s}`))) return host;
    // Only these keep the business in the query; elsewhere it is tracking, such as ?igsh=
    const id = ["id", "cid", "query_place_id", "place_id"].map((k) => url.searchParams.get(k)).find(Boolean);
    const page = `${url.pathname.replace(/\/+$/, "")}${id ? `?${id}` : ""}`.toLowerCase();
    return page ? host + page : "";
  } catch {
    return "";
  }
}

/** The entry with known fields only, or null if it cannot be trusted to name a business. */
function parseEntry(line: string): ContactEntry | null {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || !CONTACT_STATUSES.includes(raw.status as ContactStatus)) return null;
  if (typeof raw.phone === "number") raw.phone = String(raw.phone);
  const entry: Record<string, unknown> = { status: raw.status };
  for (const key of ["date", "business", "zone_id", "phone", "website", "email", "channel", "note"]) {
    const value = raw[key];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value !== "string") return null;
    entry[key] = value;
  }
  if (typeof raw.email_ok === "boolean") entry.email_ok = raw.email_ok;
  // A contact detail that says nothing would lose a "no" without a word
  // Two numbers in one field match neither
  if (entry.phone && (phoneKey(entry.phone).length < 8 || phoneKey(entry.phone).length > 15)) return null;
  if (entry.website && !websiteKey(entry.website)) return null;
  if (entry.email && !emailKey(entry.email)) return null;
  return plain(entry.business) ? (entry as unknown as ContactEntry) : null;
}

export async function readContactLog(outputDir: string): Promise<ContactLog> {
  const file = path.join(outputDir, CONTACT_LOG_FILE);
  const log: ContactLog = { path: file, entries: [], unreadable_lines: [] };
  const link = await fs.lstat(file).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });
  if (!link) return log;
  const real = await assertInsideOutputDirReal(outputDir, file);
  const stat = await fs.stat(real);
  if (!stat.isFile()) throw new Error(`${file} is not a file`);
  if (stat.size > MAX_LOG_BYTES) throw new Error(`${file} is larger than 2 MB`);
  const lines = (await fs.readFile(real, "utf-8")).replace(/^\uFEFF/, "").split(/\r?\n/);
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    const entry = parseEntry(line);
    if (entry) log.entries.push(entry);
    else if (log.unreadable_lines.push(i + 1) > MAX_UNREADABLE_LINES) throw new Error(`most of ${file} is not a contact log`);
  }
  return log;
}

/** Entries about this business, oldest first. Ids change between runs, so they are matched by contact details. */
export function contactsWith(biz: BusinessBase, web: AuditRecord | undefined, log: ContactLog, zoneId: string): ContactEntry[] {
  const s = web?.signals ?? {};
  const phones = [...[biz.phone_e164, ...(biz.other_phones ?? [])].map(phoneKey), whatsappKey(biz.whatsapp_url), whatsappKey(s.whatsapp_url_detected)].filter(Boolean);
  const emails = [emailKey(biz.public_email), emailKey(s.public_email_detected)].filter(Boolean);
  const detected = s.social_links_detected && typeof s.social_links_detected === "object" ? Object.values(s.social_links_detected) : [];
  const sites = [biz.website_url, ...Object.values(biz.social_links_raw ?? {}), ...detected].map(websiteKey).filter(Boolean);
  const name = plain(biz.name);
  return log.entries.filter(
    (e) =>
      phones.some((p) => samePhone(p, phoneKey(e.phone))) ||
      emails.includes(emailKey(e.email)) ||
      sites.includes(websiteKey(e.website)) ||
      (name !== "" && name === plain(e.business) && (!e.zone_id || e.zone_id.toLowerCase() === zoneId.toLowerCase()))
  );
}

/** Once a business says no, a later entry does not undo it: the user has to delete the line. */
export function saidNo(entries: ContactEntry[]): boolean {
  return entries.some((e) => e.status === "do_not_contact");
}

const NOT_OPENED = `${CONTACT_LOG_FILE} could not be read`;

/** The businesses that a report or a tool may suggest contacting. */
export function contactable(opportunities: OpportunitiesEnvelope): OpportunityRecord[] {
  if (opportunities.summary.warnings.some((w) => w.startsWith(NOT_OPENED))) return [];
  return opportunities.records.filter((r) => !r.do_not_contact);
}

export interface OptOuts {
  ids: Set<string>;
  /** The log exists but could not be opened: anyone may have said no, so nobody is suggested. */
  unknown: boolean;
  warnings: string[];
}

/** Businesses of a run that asked not to be contacted. Never throws. */
export async function doNotContact(
  outputDir: string,
  runDir: string,
  zoneId: string,
  businesses: BusinessBase[],
  web: AuditRecord[] | undefined
): Promise<OptOuts> {
  const result: OptOuts = { ids: new Set(), unknown: false, warnings: [] };
  try {
    const log = await readContactLog(outputDir);
    const webById = new Map((web ?? []).map((r) => [r.business_id, r]));
    for (const b of businesses) {
      if (saidNo(contactsWith(b, webById.get(b.business_id), log, zoneId))) result.ids.add(b.business_id);
    }
    result.warnings = unreadableWarning(log);
  } catch (err) {
    result.unknown = true;
    result.warnings = [
      `${NOT_OPENED} (${(err as NodeJS.ErrnoException).code ?? (err as Error).message}). Someone in this run may have asked not to be contacted, so there are no Gold Mines or call sheets. Fix the file and score again.`,
    ];
  }
  if (result.warnings.length > 0) {
    // What an earlier scoring of this run knew still holds
    const previous = await readJsonIfExists<OpportunitiesEnvelope>(path.join(runDir, "opportunities.json")).catch(() => null);
    const nameById = new Map(businesses.map((b) => [b.business_id, b.name]));
    for (const r of Array.isArray(previous?.records) ? previous.records : []) {
      if (r?.do_not_contact && nameById.get(r.business_id) === r.name) result.ids.add(r.business_id);
    }
  }
  return result;
}

export function unreadableWarning(log: ContactLog): string[] {
  const lines = log.unreadable_lines;
  if (lines.length === 0) return [];
  return [
    `${CONTACT_LOG_FILE} has lines that could not be read (${lines.slice(0, 10).join(", ")}). One of them may be a business that asked not to be contacted: fix them before contacting anyone.`,
  ];
}
