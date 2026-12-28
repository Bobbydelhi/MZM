import { createHash } from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";

/**
 * Expand an IPv6 address into 8 numeric 16-bit hextets (supports :: and dotted IPv4 tail).
 */
function parseIpv6Hextets(raw: string): number[] | null {
  let addr = raw.split("%")[0].toLowerCase();
  if (!addr) return null;

  // Handle dotted IPv4 tail (e.g. ::ffff:127.0.0.1)
  const lastColon = addr.lastIndexOf(":");
  const tail = lastColon >= 0 ? addr.slice(lastColon + 1) : "";
  if (tail.includes(".")) {
    if (!net.isIPv4(tail)) return null;
    const octets = tail.split(".").map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const parts = addr.split("::");
  if (parts.length > 2) return null;
  const left = parts[0] ? parts[0].split(":") : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  const missing = 8 - (left.length + right.length);
  if (parts.length === 1 && missing !== 0) return null;
  if (parts.length === 2 && missing < 1) return null;
  const full = [...left, ...Array(Math.max(0, missing)).fill("0"), ...right];
  if (full.length !== 8) return null;
  const nums: number[] = [];
  for (const h of full) {
    if (!/^[0-9a-f]{1,4}$/.test(h)) return null;
    nums.push(parseInt(h, 16));
  }
  return nums;
}

function isPrivateIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast / reserved
  return false;
}

/**
 * Check whether an IPv4 or IPv6 address belongs to a private, loopback,
 * link-local, documentation, transition, multicast, or cloud metadata range.
 */
export function isPrivateIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  if (net.isIPv4(clean)) {
    const [a, b, c, d] = clean.split(".").map(Number);
    return isPrivateIpv4Octets(a, b, c, d);
  }
  if (net.isIPv6(clean)) {
    const h = parseIpv6Hextets(clean);
    if (!h) return true;
    const isPrivateEmbedded = (hi: number, lo: number) =>
      isPrivateIpv4Octets(hi >> 8, hi & 0xff, lo >> 8, lo & 0xff);
    const startsWith = (...prefix: number[]) => prefix.every((v, i) => h[i] === v);
    // IPv4-mapped ::ffff:0:0/96 (both dotted and hex forms)
    if (startsWith(0, 0, 0, 0, 0, 0xffff)) return isPrivateEmbedded(h[6], h[7]);
    // NAT64 64:ff9b::/96 (well-known)
    if (startsWith(0x0064, 0xff9b, 0, 0, 0, 0)) return isPrivateEmbedded(h[6], h[7]);
    // Everything else outside 2000::/3 is not global unicast: ::, ::1, IPv4-compatible ::/96,
    // IPv4-translated ::ffff:0:0:0/96, local NAT64 64:ff9b:1::/48, discard-only, ULA, link-local,
    // site-local, multicast and unallocated space
    if ((h[0] & 0xe000) !== 0x2000) return true;
    // Teredo 2001:0000::/32 & Benchmarking 2001:0002::/48
    if (startsWith(0x2001, 0x0000) || startsWith(0x2001, 0x0002, 0x0000)) return true;
    // Documentation 2001:db8::/32 & 3fff::/20
    if (startsWith(0x2001, 0x0db8) || (h[0] === 0x3fff && h[1] < 0x1000)) return true;
    // 6to4 2002::/16: block if the embedded IPv4 is private
    if (h[0] === 0x2002 && isPrivateEmbedded(h[1], h[2])) return true;
    // ISATAP interface identifier [0|200]:5efe:a.b.c.d under any prefix
    if ((h[4] === 0 || h[4] === 0x0200) && h[5] === 0x5efe) return isPrivateEmbedded(h[6], h[7]);
    return false;
  }
  return true;
}

/**
 * Strip URL userinfo credentials before logging or persisting error notes.
 */
export function sanitizeUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.username = "";
    parsed.password = "";
    const secretNames = new Set([
      "key",
      "apikey",
      "api_key",
      "x-api-key",
      "access_token",
      "token",
      "secret",
      "password",
      "auth",
      "authorization",
    ]);
    for (const k of Array.from(parsed.searchParams.keys())) {
      if (secretNames.has(k.toLowerCase())) {
        parsed.searchParams.set(k, "REDACTED");
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl
      .replace(/\/\/[^@/]+@/, "//")
      .replace(/([?&](?:key|apikey|api_key|x-api-key|access_token|token|secret|password|auth|authorization)=)[^&#\s]+/gi, "$1REDACTED");
  }
}

/** Same as replace(/^\/+|\/+$/g, ""), which is quadratic on a long run of slashes. */
export function trimSlashes(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value[start] === "/") start++;
  while (end > start && value[end - 1] === "/") end--;
  return value.slice(start, end);
}

/**
 * True when a link opens a WhatsApp chat with somebody. Share buttons
 * (`api.whatsapp.com/send?text=...`) and channels carry no recipient.
 */
export function isWhatsappContactUrl(rawUrl: string | undefined, baseUrl?: string): boolean {
  let url: URL;
  try {
    url = new URL((rawUrl ?? "").trim(), baseUrl);
  } catch {
    return false;
  }
  const isPhone = (value: string | null) => /^\d{7,15}$/.test((value ?? "").replace(/[\s+().-]/g, ""));
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (url.protocol === "whatsapp:") return host === "send" && isPhone(url.searchParams.get("phone"));
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  let path: string;
  try {
    path = trimSlashes(decodeURIComponent(url.pathname));
  } catch {
    return false;
  }
  if (host === "wa.me") return isPhone(path) || /^(?:message|qr)\/\w+$/.test(path) || isPhone(path.replace(/^c\//, ""));
  if (host === "chat.whatsapp.com") return path !== "";
  if (host === "whatsapp.com" || host === "api.whatsapp.com" || host === "web.whatsapp.com") {
    return isPhone(url.searchParams.get("phone")) || /^message\/\w+$/.test(path);
  }
  return false;
}

const NETWORK_CODE_LABELS: Record<string, string> = {
  ENOTFOUND: "DNS lookup failed",
  EAI_AGAIN: "DNS lookup failed",
  ECONNREFUSED: "connection refused",
  ECONNRESET: "connection reset",
  ETIMEDOUT: "connection timed out",
  UND_ERR_CONNECT_TIMEOUT: "connection timed out",
  UND_ERR_SOCKET: "connection closed early",
};

/**
 * Node's fetch throws a bare "fetch failed" and hides the useful part in err.cause.
 * The message names only the host and the cause, never the URL path or query,
 * which may hold API keys.
 */
function toNetworkError(err: unknown, url: string, timedOutAfterMs?: number): Error {
  const fail = (reason: string) => new Error(`Could not reach ${safeHost(url)}: ${reason}`, { cause: err });
  if (timedOutAfterMs !== undefined) return fail(`no response within ${timedOutAfterMs} ms`);

  let code: string | undefined;
  let detail = "";
  let cursor: unknown = err;
  for (let depth = 0; cursor instanceof Error && depth < 5; depth++) {
    const e = cursor as Error & { code?: unknown; errors?: Array<{ code?: unknown }> };
    const found = e.code ?? e.errors?.[0]?.code;
    // UND_ERR_ABORTED is generic; its message (e.g. a proxy refusal) says more.
    if (typeof found === "string" && found !== "UND_ERR_ABORTED") code = found;
    if (e.message) detail = e.message;
    cursor = e.cause;
  }
  if (code) {
    const label = NETWORK_CODE_LABELS[code];
    return fail(label ? `${label} (${code})` : code);
  }
  return fail(detail.replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[url]").replace(/\s+/g, " ").slice(0, 160) || "unknown error");
}

/** Host (and port) of a URL, safe to print: no userinfo, path or query. */
export function safeHost(url: string): string {
  try {
    return new URL(url).host || "invalid-url";
  } catch {
    return "invalid-url";
  }
}

/**
 * Node's fetch ignores HTTPS_PROXY unless told otherwise. Returns null when that
 * cannot be the problem. Never echoes the proxy URL, which may hold credentials.
 */
export function proxyHint(
  env: NodeJS.ProcessEnv = process.env,
  execArgv: string[] = process.execArgv,
  supported = process.allowedNodeEnvironmentFlags.has("--use-env-proxy")
): string | null {
  const flag = "--use-env-proxy";
  if (!env.HTTPS_PROXY && !env.https_proxy) return null;
  if (env.NODE_USE_ENV_PROXY === "1" || env.NODE_OPTIONS?.includes(flag) || execArgv.includes(flag)) return null;
  return supported
    ? "HTTPS_PROXY is set, but Node's fetch ignores it by default: set NODE_USE_ENV_PROXY=1 as well."
    : `HTTPS_PROXY is set, but fetch in Node ${process.version} ignores it: use Node 22.21+ or 24.5+ with NODE_USE_ENV_PROXY=1.`;
}

/** Next step for a host that could not be reached. */
export function connectionHint(): string {
  return ["Check your internet connection, firewall or proxy, then retry.", proxyHint()].filter(Boolean).join(" ");
}

/**
 * Validate a target URL before fetching it from the website auditor.
 * Prevents SSRF against loopback, internal networks, IPv6/mapped forms, and non-HTTP schemes.
 */
export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${sanitizeUrlForLog(rawUrl)}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Blocked URL scheme: ${parsed.protocol}`);
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname === "metadata" ||
    hostname === "metadata.goog" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".home.arpa")
  ) {
    throw new Error(`Blocked internal hostname: ${hostname}`);
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error(`Blocked private IP target: ${hostname}`);
    }
    return parsed;
  }
  const lookups = await dns.lookup(hostname, { all: true, verbatim: true });
  if (lookups.length === 0) {
    throw new Error(`DNS resolution returned no records for ${hostname}`);
  }
  for (const entry of lookups) {
    if (isPrivateIp(entry.address)) {
      throw new Error(`Blocked hostname resolving to private IP: ${hostname}`);
    }
  }
  return parsed;
}

function textDecoderFor(label: string | undefined): TextDecoder | null {
  if (!label) return null;
  try {
    return new TextDecoder(label);
  } catch {
    return null; // unknown charset
  }
}

/** Browsers scan the first 1024 bytes; allow for pages that declare the charset a little later. */
const CHARSET_SCAN_BYTES = 4096;

/** What bytes 0x80-0x9F mean in windows-1252; the five unassigned ones stay as they are. */
const WINDOWS_1252_C1 =
  "\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f" +
  "\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178";

/** Some Node versions (20.20.0 for one) decode windows-1252 as plain Latin-1, which breaks quotes and the euro sign. */
function decodeWindows1252(body: Buffer): string {
  return body.toString("latin1").replace(/[\x80-\x9f]/g, (ch) => WINDOWS_1252_C1[ch.charCodeAt(0) - 0x80]);
}

/**
 * Decode a body like a browser does: byte order mark, Content-Type charset, then (HTML only)
 * the charset declared in the first bytes. Anything unknown falls back to UTF-8.
 */
function decodeBody(body: Buffer, contentType: string): string {
  if (body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) return new TextDecoder("utf-8").decode(body);
  if (body[0] === 0xfe && body[1] === 0xff) return new TextDecoder("utf-16be").decode(body);
  if (body[0] === 0xff && body[1] === 0xfe) return new TextDecoder("utf-16le").decode(body);

  let decoder = textDecoderFor(/;\s*charset\s*=\s*["']?\s*([^\s"';,]+)/i.exec(contentType)?.[1]);
  if (!decoder && (!contentType || /html|xml/i.test(contentType))) {
    const head = body.subarray(0, CHARSET_SCAN_BYTES).toString("latin1").replace(/<!--[\s\S]*?-->/g, "");
    const declared =
      /^\s*<\?xml\b[^>]*\bencoding\s*=\s*["']([^"']+)/i.exec(head) ??
      /<meta\b[^>]*\bcharset\s*=\s*["']?\s*([^\s"'/>;]+)/i.exec(head);
    decoder = textDecoderFor(declared?.[1]);
    // The declaration was readable as ASCII, so the page cannot be UTF-16
    if (decoder?.encoding.startsWith("utf-16")) decoder = null;
  }
  if (decoder?.encoding === "windows-1252") return decodeWindows1252(body);
  return (decoder ?? new TextDecoder("utf-8")).decode(body);
}

/**
 * Read and decode a Response body up to maxBytes while keeping the caller's AbortController active.
 */
export async function readBodyWithLimit(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel("response_too_large").catch(() => undefined);
          throw new Error(`Response exceeded max size of ${maxBytes} bytes`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return decodeBody(Buffer.concat(chunks), res.headers.get("content-type") ?? "");
}

/**
 * Fetch a public URL safely: validates every redirect hop against SSRF guards,
 * keeps timeout active through body streaming, enforces maxBytes, and verifies Content-Type.
 */
export async function safePublicFetchText(
  initialUrl: string,
  options: {
    timeoutMs?: number;
    maxRedirects?: number;
    maxBytes?: number;
    headers?: Record<string, string>;
    allowedContentTypes?: string[];
  } = {}
): Promise<{ finalUrl: string; status: number; contentType: string; text: string; ttfbMs: number }> {
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maxRedirects = options.maxRedirects ?? 5;
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const allowedTypes = options.allowedContentTypes ?? ["text/html", "application/xhtml+xml"];

  let currentUrl = (await assertSafePublicUrl(initialUrl)).toString();
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let ttfbMs = 0;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const res = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: options.headers,
      }).catch((err: unknown) => {
        throw toNetworkError(err, currentUrl, controller.signal.aborted ? timeoutMs : undefined);
      });
      if (hop === 0) ttfbMs = Date.now() - startedAt;

      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get("location");
        await res.body?.cancel().catch(() => undefined);
        if (!location) {
          return { finalUrl: currentUrl, status: res.status, contentType: "", text: "", ttfbMs };
        }
        if (hop === maxRedirects) {
          throw new Error(`Exceeded maximum redirects (${maxRedirects})`);
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = (await assertSafePublicUrl(nextUrl)).toString();
        continue;
      }

      const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
      if (
        res.status >= 200 &&
        res.status < 400 &&
        contentType &&
        !allowedTypes.some((t) => contentType.includes(t))
      ) {
        await res.body?.cancel().catch(() => undefined);
        throw new Error(`Unsupported content-type: ${contentType.split(";")[0]}`);
      }
      const text = await readBodyWithLimit(res, maxBytes);
      return { finalUrl: currentUrl, status: res.status, contentType, text, ttfbMs };
    }
    throw new Error(`Exceeded maximum redirects (${maxRedirects})`);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sanitize a zone slug (lowercase alphanumeric + hyphens).
 * Uses input order prefixed by country code (e.g. "Chamberí, Madrid", "ES" -> "es-chamberi-madrid").
 */
export function slugifyZoneId(input: string, countryCode = ""): string {
  const normalized = input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const cc = countryCode
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .slice(0, 2);
  const slug =
    normalized ||
    (input.trim()
      ? `zone-${createHash("sha256").update(input.trim()).digest("hex").slice(0, 8)}`
      : "zone");
  if (cc && cc !== "xx" && !slug.startsWith(`${cc}-`)) {
    return `${cc}-${slug}`.slice(0, 64).replace(/-+$/, "");
  }
  return slug.slice(0, 64).replace(/-+$/, "");
}

export function isValidIsoDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function isRelativeOutside(baseDir: string, targetDir: string, forbidRoot = false): boolean {
  const rel = path.relative(baseDir, targetDir);
  if (forbidRoot && rel === "") return true;
  return rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
}

/**
 * Assert that a resolved run directory stays strictly inside baseOutputDir.
 */
export function resolveSafeRunDir(
  baseOutputDir: string,
  zoneId: string,
  date: string
): string {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(zoneId)) {
    throw new Error(`Invalid zone_id '${zoneId}'. Use lowercase letters, numbers, and hyphens.`);
  }
  if (!isValidIsoDate(date)) {
    throw new Error(`Invalid date '${date}'. Expected valid calendar date YYYY-MM-DD.`);
  }
  const baseResolved = path.resolve(baseOutputDir);
  const target = path.resolve(baseResolved, zoneId, date);
  if (isRelativeOutside(baseResolved, target, true)) {
    throw new Error("Run path escapes configured MZM_OUTPUT_DIR.");
  }
  return target;
}

/**
 * Validate an arbitrary runDir path passed by an MCP caller (synchronous check).
 */
export function assertInsideOutputDir(baseOutputDir: string, candidate: string): string {
  const baseResolved = path.resolve(baseOutputDir);
  const resolved = path.resolve(candidate);
  if (isRelativeOutside(baseResolved, resolved, true)) {
    throw new Error("Access denied: path must point to a run subfolder inside MZM_OUTPUT_DIR.");
  }
  return resolved;
}

async function realpathNearestExisting(targetPath: string): Promise<string> {
  let cursor = path.resolve(targetPath);
  const suffix: string[] = [];
  while (true) {
    try {
      const real = await fs.realpath(cursor);
      return suffix.length > 0 ? path.join(real, ...suffix.reverse()) : real;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") throw err;
      const parent = path.dirname(cursor);
      if (parent === cursor) return path.resolve(targetPath);
      suffix.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

/**
 * Symlink-safe validation ensuring candidate resolves inside realpath(baseOutputDir).
 */
export async function assertInsideOutputDirReal(
  baseOutputDir: string,
  candidate: string
): Promise<string> {
  const realBase = await realpathNearestExisting(baseOutputDir);
  // Tools return real paths, so accept them back when MZM_OUTPUT_DIR itself sits under a symlink
  const resolved = path.resolve(candidate);
  const lexical = isRelativeOutside(realBase, resolved, true)
    ? assertInsideOutputDir(baseOutputDir, candidate)
    : resolved;
  const realCandidate = await realpathNearestExisting(lexical);
  if (isRelativeOutside(realBase, realCandidate, true)) {
    throw new Error("Access denied: symlink target escapes MZM_OUTPUT_DIR.");
  }
  return realCandidate;
}

/**
 * Run async tasks with bounded concurrency.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  async function worker(): Promise<void> {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) return;
      results[idx] = await fn(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(Math.max(1, concurrency), items.length) }, () =>
    worker()
  );
  await Promise.all(workers);
  return results;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs = 12000, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...rest, signal: controller.signal });
  } catch (err) {
    throw toNetworkError(err, url, controller.signal.aborted ? timeoutMs : undefined);
  } finally {
    clearTimeout(timer);
  }
}

export function isoNow(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function todayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.min(
    1,
    Math.max(
      0,
      Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
    )
  );
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
