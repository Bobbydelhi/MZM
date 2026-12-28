import fs from "node:fs/promises";
import path from "node:path";
import { SHARED_SOCIAL_HOSTS } from "./auditors/website-auditor.js";
import type { BusinessBase } from "./types.js";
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

const MAX_LOG_BYTES = 5 * 1024 * 1024;

export async function readContactLog(outputDir: string): Promise<ContactLog> {
  const file = path.join(outputDir, CONTACT_LOG_FILE);
  const log: ContactLog = { path: file, entries: [], unreadable_lines: [] };
  const stat = await fs.stat(file).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });
  if (!stat) return log;
  if (stat.size > MAX_LOG_BYTES) throw new Error(`${CONTACT_LOG_FILE} is larger than 5 MB.`);
  const text = await fs.readFile(await assertInsideOutputDirReal(outputDir, file), "utf-8");
  text.replace(/^\uFEFF/, "").split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const entry = JSON.parse(line) as ContactEntry;
      if (!CONTACT_STATUSES.includes(entry?.status) || typeof entry.business !== "string") throw new Error("invalid entry");
      log.entries.push(entry);
    } catch {
      log.unreadable_lines.push(i + 1);
    }
  });
  return log;
}

const plain = (v: unknown) =>
  typeof v === "string" ? v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() : "";

/** Digits without the trunk zero, so "0163 296 0151" and "+44 163 296 0151" end the same. */
const phoneDigits = (v: unknown) => (typeof v === "string" ? v.replace(/\(0\)/g, "").replace(/\D/g, "").replace(/^0+/, "") : "");

function samePhone(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 8 && long.endsWith(short);
}

function ownHost(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) return "";
  try {
    const host = new URL(/^https?:\/\//i.test(v.trim()) ? v.trim() : `https://${v.trim()}`).hostname.toLowerCase().replace(/^www\./, "");
    return SHARED_SOCIAL_HOSTS.some((s) => host === s || host.endsWith(`.${s}`)) ? "" : host;
  } catch {
    return "";
  }
}

/** Entries about this business, oldest first. Ids change between runs, so they are matched by contact details. */
export function contactsWith(biz: BusinessBase, log: ContactLog, zoneId: string): ContactEntry[] {
  const phone = phoneDigits(biz.phone_e164);
  const host = ownHost(biz.website_url);
  const email = plain(biz.public_email);
  const name = plain(biz.name);
  return log.entries.filter(
    (e) =>
      (phone !== "" && samePhone(phone, phoneDigits(e.phone))) ||
      (host !== "" && host === ownHost(e.website)) ||
      (email !== "" && email === plain(e.email)) ||
      (name !== "" && name === plain(e.business) && (!e.zone_id || e.zone_id === zoneId))
  );
}

/** Once a business says no, a later entry does not undo it: the user has to delete the line. */
export function saidNo(entries: ContactEntry[]): boolean {
  return entries.some((e) => e.status === "do_not_contact");
}

/** Ids of the businesses in a run that asked not to be contacted, and a warning if part of the log is unreadable. */
export async function doNotContact(
  outputDir: string,
  zoneId: string,
  businesses: BusinessBase[]
): Promise<{ ids: Set<string>; warnings: string[] }> {
  try {
    const log = await readContactLog(outputDir);
    return {
      ids: new Set(businesses.filter((b) => saidNo(contactsWith(b, log, zoneId))).map((b) => b.business_id)),
      warnings: unreadableWarning(log),
    };
  } catch (err) {
    return { ids: new Set(), warnings: [`${CONTACT_LOG_FILE} could not be read, so nobody was left out: ${(err as Error).message}`] };
  }
}

export function unreadableWarning(log: ContactLog): string[] {
  const lines = log.unreadable_lines;
  if (lines.length === 0) return [];
  return [
    `${CONTACT_LOG_FILE} has lines that could not be read (${lines.slice(0, 10).join(", ")}). One of them may be a business that asked not to be contacted: fix them before contacting anyone.`,
  ];
}
