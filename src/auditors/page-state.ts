import type { CheerioAPI } from "cheerio";
import { isWhatsappContactUrl } from "../utils.js";

/**
 * What a fetched page lets us conclude:
 * - "placeholder": the page itself says it is parked, for sale, unfinished or a server default.
 * - "unreadable": the content is somewhere we did not look (scripts, frames, redirects, images).
 * - "content": there is enough to audit.
 */
export type PageState = "placeholder" | "unreadable" | "content";

function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Text length where one CJK character weighs like the word it often is. */
function textWeight(text: string): number {
  return text.replace(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu, "xxx").length;
}

const PARKING_HOSTS = [
  "sedo.com",
  "sedoparking.com",
  "parkingcrew.net",
  "bodis.com",
  "parklogic.com",
  "afternic.com",
  "hugedomains.com",
  "dan.com",
];
const REGISTRAR_LANDER_RE = /location(?:\.href)?\s*=\s*["']\/lander\b/i;

// The patterns below run on folded text: lower case, no accents
const FOR_SALE_RE =
  /\bdomain(?: name)?(?: \S+)? (?:is|may be) (?:still |now )?for sale\b|\bdomain for sale\b|\bbuy this domain\b|\bdominio(?: \S+)? (?:esta )?(?:en|a la) venta\b|\bdomaine(?: \S+)? (?:est )?a vendre\b|\bdomain(?: \S+)? steht zum verkauf\b|\b(?:domain|web ?page|page|web ?site|site)\b.{0,60}\bparked (?:free|by|at|with|courtesy)\b|\bparked domain\b|\bdominio (?:aparcado|estacionado)\b/;

const SITE = "(?:web ?site|web ?page|web|site|page|pagina web|pagina|sitio web|sitio|webseite|homepage|internetseite|sito web|sito)";
const LINK_WORDS =
  "(?:(?:is|are|will be|currently|temporarily|est|actuellement|esta|estara|se encuentra|actualmente|temporalmente|ist|befindet sich|noch|derzeit|e|encontra-se|temporariamente|attualmente) )*";
const UNFINISHED =
  "(?:under construction|under maintenance|coming soon|launching soon|en construccion|en mantenimiento|en obras|(?:disponible )?(?:proximamente|muy pronto)|en (?:cours de )?construction|en maintenance|bientot disponible|em construcao|em manutencao|em breve|in costruzione|in manutenzione|in arrivo|im aufbau|in bearbeitung|in wartung)";
/** The page talks about the website itself, not about a new menu or homes "under construction". */
const SITE_UNFINISHED_RE = new RegExp(
  // "Our shop page coming soon" is about one page of a live site, "our page is coming soon" is not
  `(?<!\\b(?:shop|store|menu|booking|product|gallery|events?|blog|careers?) )\\b${SITE} ${LINK_WORDS}${UNFINISHED}\\b` +
    `|\\b(?:coming soon|launching soon|proximamente|muy pronto)[ :,!-]+(?:(?:our|the|new|nuestra|nuestro|la|el|nueva|nuevo) )*${SITE}\\b` +
    `|\\b(?:working on|trabajando en|preparando|construyendo) (?:(?:our|the|new|nuestra|nuestro|la|el|nueva|nuevo) )+${SITE}\\b` +
    `|\\bhier entsteht\\b`
);
/** Only meaningful as a whole title or text block: a live site can also mention them in passing. */
const UNFINISHED_NOTICES = new Set(
  [
    "coming soon",
    "launching soon",
    "under construction",
    "under maintenance",
    "próximamente",
    "muy pronto",
    "en construcción",
    "en mantenimiento",
    "em breve",
    "em construção",
    "em manutenção",
    "bientôt disponible",
    "en construction",
    "en maintenance",
    "prossimamente",
    "in costruzione",
    "in arrivo",
    "demnächst",
    "im aufbau",
    "в разработке",
    "сайт в разработке",
    "сайт находится в разработке",
    "工事中",
    "準備中",
    "近日公開",
    "建设中",
    "网站建设中",
    "網站建設中",
    "공사중",
    "준비중",
    "قريبا",
  ].map(fold)
);
const SERVER_DEFAULT_RE =
  /^(?:welcome to nginx|it works!?$|index of \/|iis windows|test page for the (?:apache|nginx|http)|default web site page|domain default page|.{0,20}apache2? (?:\S+ )?default page)/;

const PHONE_CANDIDATE_RE = /\+?\d[\d\s().-]{7,}\d/g;

function hasPhoneInText(text: string): boolean {
  return (text.match(PHONE_CANDIDATE_RE) ?? []).some((m) => {
    const digits = m.replace(/\D/g, "").length;
    return digits >= 9 && digits <= 15;
  });
}

function hostOf(raw: string | undefined, base: string): string {
  try {
    return new URL(raw ?? "", base).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function isParkingHost(host: string): boolean {
  return PARKING_HOSTS.some((p) => host === p || host.endsWith(`.${p}`));
}

function countInternalLinks($: CheerioAPI, pageUrl: string): number {
  const page = new URL(pageUrl);
  const targets = new Set<string>();
  $("a[href]").each((_, el) => {
    try {
      const url = new URL($(el).attr("href") ?? "", page);
      const sameHost = url.hostname.replace(/^www\./, "") === page.hostname.replace(/^www\./, "");
      if (/^https?:$/.test(url.protocol) && sameHost && url.pathname !== page.pathname) targets.add(url.pathname);
    } catch {
      // not a link
    }
  });
  return targets.size;
}

function hasUnfinishedNotice($: CheerioAPI, title: string): boolean {
  // Collapse whitespace first: on a long run of spaces this split would be quadratic
  if (title.replace(/\s+/g, " ").slice(0, 500).split(/ ?[|–—·] ?| - /).some((part) => isNotice(part))) return true;
  // Not "body *": matching ancestors for every node is slow on deeply nested pages
  return $("*")
    .toArray()
    .some((el) => {
      const node = $(el);
      return node.children().length === 0 && !node.is("script, style, noscript, template") && isNotice(node.text());
    });
}

function isNotice(text: string): boolean {
  if (text.length > 80) return false;
  return UNFINISHED_NOTICES.has(fold(text).replace(/^[\s¡!.…]+|[\s!.…]+$/g, ""));
}

const APP_MOUNTS = "#root, #app, #__next, #__nuxt, #___gatsby, app-root, [data-reactroot], [ng-app], [ng-version]";

type DomNode = { type: string; data?: string; name?: string; childNodes?: DomNode[] };

const HIDDEN_TAGS = new Set(["script", "style", "noscript", "template"]);

/** Body text with a space between elements, so "<h1>Coming soon</h1><p>Call us</p>" does not read "Coming soonCall us". */
export function visibleText($: CheerioAPI): string {
  const parts: string[] = [];
  const walk = (node: DomNode): void => {
    if (node.type === "text") parts.push(node.data ?? "");
    else if (!HIDDEN_TAGS.has(node.name ?? "")) node.childNodes?.forEach(walk);
  };
  $("body").toArray().forEach((body) => walk(body as DomNode));
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/** Whether an app container holds almost no text. Mounts inside another mount are skipped, so each node is read once. */
function hasEmptyMount($: CheerioAPI): boolean {
  const mounts = new Set<unknown>($(APP_MOUNTS).toArray());
  const textLength = (node: DomNode): number => {
    if (node.type === "text") return (node.data ?? "").trim().length;
    if (HIDDEN_TAGS.has(node.name ?? "")) return 0;
    return (node.childNodes ?? []).reduce((sum, child) => sum + textLength(child), 0);
  };
  const search = (node: DomNode): boolean =>
    mounts.has(node) ? textLength(node) < 40 : (node.childNodes ?? []).some(search);
  return $.root().toArray().some((root) => search(root as unknown as DomNode));
}

export function classifyPage(
  $: CheerioAPI,
  page: { url: string; html: string; title: string; bodyText: string }
): PageState {
  const text = fold(page.bodyText);
  const weight = textWeight(page.bodyText);

  const loadedHosts = $("script[src], iframe[src], frame[src]")
    .toArray()
    .map((el) => hostOf($(el).attr("src"), page.url));
  if ([hostOf(page.url, page.url), ...loadedHosts].some(isParkingHost)) return "placeholder";
  if (weight < 120 && REGISTRAR_LANDER_RE.test(page.html)) return "placeholder";
  const internalLinks = countInternalLinks($, page.url);
  if (weight < 1500 && internalLinks < 3 && FOR_SALE_RE.test(`${fold(page.title)} ${text}`)) return "placeholder";
  if (weight < 1500 && [page.title, $("h1").first().text()].some((t) => SERVER_DEFAULT_RE.test(fold(t)))) {
    return "placeholder";
  }

  if (weight < 600 && internalLinks < 3 && SITE_UNFINISHED_RE.test(`${fold(page.title)} ${text}`)) {
    return "placeholder";
  }
  if (weight >= 300) return "content";

  const hasContactForm = $("form")
    .toArray()
    .some((f) => $(f).find("input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select").length > 1);
  const looksLive =
    internalLinks >= 3 ||
    hasContactForm ||
    $('a[href^="tel:"]').length > 0 ||
    $("a[href]").toArray().some((el) => isWhatsappContactUrl($(el).attr("href"), page.url)) ||
    hasPhoneInText(page.bodyText);
  if (!looksLive && hasUnfinishedNotice($, page.title)) return "placeholder";

  if (weight < 200 && $("script").length > 0 && hasEmptyMount($)) return "unreadable";
  if (weight >= 120 || looksLive) return "content";

  const contentElsewhere =
    weight === 0 ||
    $('script, noscript, iframe, frame, object, embed, img, svg, video, canvas, a[href], form, meta[http-equiv="refresh" i]').length > 0;
  if (contentElsewhere) return "unreadable";
  return weight < 40 ? "placeholder" : "content";
}
