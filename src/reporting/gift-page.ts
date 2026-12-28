import fs from "node:fs/promises";
import path from "node:path";
import type { MzmEnvConfig } from "../config.js";
import { readJsonIfExists, writeTextAtomic } from "../fs-bridge.js";
import { missingContactPhrase } from "../intelligence/pitch-basis.js";
import { googleProfileRead, listingSourceRead, websiteAbsence } from "../intelligence/website-absence.js";
import type { AuditRecord, BusinessBase, OpportunitiesEnvelope, OpportunityRecord, ReportLanguage, ServiceId } from "../types.js";
import { assertInsideOutputDirReal } from "../utils.js";
import { escapeHtml, sanitizeHref, selectPlaybookTargets } from "./attack-and-html.js";

/**
 * A one-page gift for the owner of a business: up to three things to improve and a sample home page.
 * The seller reviews it, adds their name and saves it as a PDF. MZM never sends it.
 */

export interface GiftIdea {
  service: ServiceId;
  /** What the audit saw, said to the owner. */
  seen: string;
  /** Why it matters in general. Never what this business is losing: that was not measured. */
  why: string;
  fix: string;
}

export interface GiftInput {
  biz: BusinessBase;
  web: AuditRecord | undefined;
  gbp: AuditRecord | undefined;
  rep: AuditRecord | undefined;
  /** What the pitch is about; its ideas come first. */
  service: ServiceId | null;
  lang: ReportLanguage;
}

const MAX_IDEAS = 3;
/** Free page builders and chat links: grouped with social pages for scoring, but wrong to call one to its owner. */
const OWN_PAGE_HOSTS = /\b(sites\.google\.com|carrd\.co|business\.site|wa\.me|whatsapp\.com|t\.me)\b/i;

/** Only facts the audit observed. Can be empty: then there is no page. */
export function giftIdeas({ biz, web, gbp, rep, service, lang }: GiftInput): GiftIdea[] {
  const es = lang === "es";
  const ideas: GiftIdea[] = [];
  const add = (id: ServiceId, en: [string, string, string], esText: [string, string, string]) => {
    const [seen, why, fix] = es ? esText : en;
    ideas.push({ service: id, seen, why, fix });
  };
  const s = web?.signals ?? {};

  const listed = biz.website_url ?? "";
  if (websiteAbsence(biz, web) === "social_page" && !OWN_PAGE_HOSTS.test(listed)) {
    add(
      "lead_web_conversion",
      ["The website listed for your business is a social or link page.", "On a page of your own you decide what people see first.", "Make one simple page with your services, prices, address and a button to call or book."],
      ["La web que figura para vuestro negocio es una red social o una página de enlaces.", "En una página propia decidís vosotros qué se ve primero.", "Haced una página sencilla con servicios, precios, dirección y un botón para llamar o reservar."]
    );
  } else if (s.is_parked_or_placeholder === true) {
    add(
      "lead_web_conversion",
      ["The website listed for your business shows a parked or unfinished page.", "People who open it cannot find out what you offer.", "Publish one simple page with your services, address and phone number."],
      ["La web que figura para vuestro negocio muestra una página aparcada o sin terminar.", "Quien la abre no puede saber qué ofrecéis.", "Publicad una página sencilla con servicios, dirección y teléfono."]
    );
  } else if (s.http_status === 404 || s.http_status === 410) {
    add(
      "lead_web_conversion",
      ["The web page listed for your business is not found when you open it.", "People who follow that link reach an error.", "Fix the link wherever it appears, or redirect it to a page that works."],
      ["La página web que figura para vuestro negocio no se encuentra al abrirla.", "Quien sigue ese enlace llega a un error.", "Corregid el enlace donde aparezca o redirigidlo a una página que funcione."]
    );
  } else if (web?.status === "ok") {
    if (s.mobile_viewport_ok === false) {
      add(
        "lead_web_conversion",
        ["Your website is not set up for phones.", "On a phone the text can look tiny, and people have to zoom in to read it.", "Adapt the page to small screens, starting with the menu, the address and the phone number."],
        ["Vuestra web no está adaptada al móvil.", "En un móvil el texto puede verse muy pequeño y hay que ampliar para leerlo.", "Adaptad la página a pantallas pequeñas, empezando por el menú, la dirección y el teléfono."]
      );
    }
    // Only when there is no other way: one that works is enough
    const noWayIn =
      Array.isArray(s.booking_tools_detected) && s.booking_tools_detected.length === 0 && s.booking_link_seen !== true &&
      s.form_count === 0 && s.contact_page_link_seen !== true &&
      s.has_whatsapp === false && !biz.whatsapp_url &&
      !(Array.isArray(s.crm_or_chat_detected) && s.crm_or_chat_detected.length > 0);
    const contact = noWayIn ? missingContactPhrase(biz, web, lang) : null;
    if (contact) {
      add(
        "ai_whatsapp_automation",
        [`${capitalize(contact)}.`, "People who visit while you are closed may want to book or ask without calling.", "Put one option at the top of the page: a booking button, a short form or WhatsApp. One that you answer every day is enough."],
        [`${capitalize(contact)}.`, "Quien entra cuando estáis cerrados puede querer reservar o preguntar sin llamar.", "Poned una opción al principio de la página: un botón de reserva, un formulario corto o WhatsApp. Basta con una que atendáis a diario."]
      );
    }
    if (s.has_tel_link === false && biz.phone_e164) {
      add(
        "lead_web_conversion",
        ["Your home page has no link that calls you with one tap.", "On a phone, that link saves people from copying the number.", "Put a button with your phone number at the top that starts the call."],
        ["Vuestra página de inicio no tiene un enlace para llamaros con un toque.", "Desde el móvil, ese enlace evita tener que copiar el número.", "Poned arriba del todo un botón con vuestro teléfono que inicie la llamada."]
      );
    }
    if (s.https_valid === false) {
      add(
        "lead_web_conversion",
        ["The web address listed for your business opens without a secure connection (https).", "Many browsers mark such pages as \"not secure\".", "Ask whoever runs your website to send every visit to the https address. If it has no certificate yet, there are free ones."],
        ["La dirección web que figura para vuestro negocio se abre sin conexión segura (https).", "Muchos navegadores marcan esas páginas como «no seguras».", "Pedid a quien lleve vuestra web que envíe todas las visitas a la dirección https. Si aún no tiene certificado, los hay gratuitos."]
      );
    }
    if (s.meta_description_present === false) {
      add(
        "gbp_local_seo",
        ["Your home page has no description for search engines.", "Google then picks a piece of text from the page by itself.", "Write one or two sentences: what you do, where you are and why people choose you."],
        ["Vuestra página de inicio no tiene descripción para los buscadores.", "Entonces Google elige por su cuenta un trozo de texto de la página.", "Escribid una o dos frases: qué hacéis, dónde estáis y por qué os eligen."]
      );
    }
  }

  if (googleProfileRead(biz, gbp)) {
    const gaps = new Set((gbp?.gaps ?? []).map((g) => g.gap_id));
    if (gaps.has("missing_opening_hours")) {
      add(
        "gbp_local_seo",
        ["Your Google profile shows no opening hours.", "People cannot tell whether you are open before they come.", "Add your hours, and the special ones for public holidays."],
        ["Vuestro perfil de Google no muestra el horario.", "La gente no puede saber si estáis abiertos antes de ir.", "Añadid el horario y también el especial de los festivos."]
      );
    }
    if (gaps.has("missing_phone")) {
      add(
        "gbp_local_seo",
        ["Your Google profile shows no phone number.", "People who find you on the map cannot call from there.", "Add the number you answer most often."],
        ["Vuestro perfil de Google no muestra ningún teléfono.", "Quien os encuentra en el mapa no puede llamar desde ahí.", "Añadid el número que más atendéis."]
      );
    }
    if (gaps.has("missing_website_on_gbp")) {
      add(
        "gbp_local_seo",
        ["Your Google profile links to no website.", "People who want to know more have nowhere to go from the map.", "Link your website, or a simple page with services and prices."],
        ["Vuestro perfil de Google no enlaza a ninguna web.", "Quien quiere saber más no tiene adónde ir desde el mapa.", "Enlazad vuestra web o una página sencilla con servicios y precios."]
      );
    }
  }

  const reviews = rep?.signals?.google_review_count ?? biz.review_count_raw;
  if (typeof reviews === "number" && reviews >= 0 && reviews < 10 && listingSourceRead(biz, rep) === "google_profile") {
    const n = reviews === 0 ? 0 : reviews === 1 ? 1 : 2;
    add(
      "reputation_reviews",
      [["You have no Google reviews yet.", "You have one Google review.", `You have ${reviews} Google reviews.`][n], "Many people read a few reviews before they choose.", "Ask happy customers when they pay, with a card or a link that opens the review page."],
      [["Aún no tenéis reseñas en Google.", "Tenéis una reseña en Google.", `Tenéis ${reviews} reseñas en Google.`][n], "Mucha gente lee algunas reseñas antes de elegir.", "Pedidla a los clientes contentos al cobrar, con una tarjeta o un enlace que abra la página de reseñas."]
    );
  }

  // Contact options are part of the website, so they also fit a website pitch
  const fits = (id: ServiceId) =>
    id === service || (service === "lead_web_conversion" && id === "ai_whatsapp_automation");
  const rank = (idea: GiftIdea) => (fits(idea.service) ? 0 : 1);
  return ideas.sort((a, b) => rank(a) - rank(b)).slice(0, MAX_IDEAS);
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Google gives English type names, such as "beauty_salon", and some sources give none. */
function readableCategory(biz: BusinessBase, lang: ReportLanguage): string {
  const category = oneLine(biz.primary_category.replace(/_/g, " "));
  if (!category || /^(unknown|general)$/i.test(category)) return "";
  if (lang === "es" && (biz.sources ?? []).includes("tier1_google_places_api")) return "";
  return capitalize(category);
}

export function renderGiftPage(input: GiftInput & { ideas: GiftIdea[]; date: string }): string {
  const { biz, ideas, date, lang } = input;
  const es = lang === "es";
  const t = (en: string, esText: string) => escapeHtml(es ? esText : en);
  const name = escapeHtml(oneLine(biz.name));
  const day = escapeHtml(
    new Intl.DateTimeFormat(es ? "es-ES" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${date}T00:00:00Z`)
    )
  );
  const site = sanitizeHref(biz.website_url ?? undefined);
  const edit = (label: string) =>
    `<span class="edit" data-empty="${label}" contenteditable="true" spellcheck="false" role="textbox" aria-label="${label}">${label}</span>`;

  // Do not print the page with the sample name still in it
  const printCheck = `var e=[].find.call(document.querySelectorAll('.edit'),function(x){var v=x.textContent.trim();return !v||v===x.dataset.empty});if(e){e.focus();e.scrollIntoView({block:'center'});this.textContent='${t("Fill in the yellow text first", "Rellena antes el texto amarillo")}'}else{this.textContent='${t("Save as PDF", "Guardar como PDF")}';window.print()}`;

  const items = ideas
    .map(
      (idea) => `<li>
      <h2>${escapeHtml(idea.seen)}</h2>
      <p>${escapeHtml(idea.why)}</p>
      <p class="fix"><strong>${t("What to do:", "Qué hacer:")}</strong> ${escapeHtml(idea.fix)}</p>
    </li>`
    )
    .join("\n    ");

  // A sample home page helps only when the website is the subject
  const aboutSite = ideas.some((i) => i.service === "lead_web_conversion" || i.service === "ai_whatsapp_automation");
  const mock = aboutSite
    ? `<figure>
    <div class="phone" aria-hidden="true">
      <div class="screen">
        <div class="hero"><b>${name}</b><span>${escapeHtml(readableCategory(biz, lang))}</span></div>
        <div class="btn">${t("Book now", "Reservar")}</div>
        <div class="btn alt">${t("Call", "Llamar")}${biz.phone_e164 ? ` ${escapeHtml(biz.phone_e164)}` : ""}</div>
        <div class="row"><b>${t("Services and prices", "Servicios y precios")}</b><i></i><i></i><i></i></div>
        <div class="row"><b>${t("Opening hours", "Horario")}</b><i></i></div>
        <div class="row"><b>${t("Where we are", "Dónde estamos")}</b>${biz.address ? `<span>${escapeHtml(oneLine(biz.address))}</span>` : "<i></i>"}</div>
      </div>
    </div>
    <figcaption>${t("An example of how it could look on a phone. This is not your current website.", "Un ejemplo de cómo podría verse en el móvil. No es vuestra web actual.")}</figcaption>
  </figure>`
    : "";

  const count = ideas.length;
  const title = es
    ? count === 1 ? `Una idea para ${name}` : `${count === 2 ? "Dos" : "Tres"} ideas para ${name}`
    : count === 1 ? `One idea for ${name}` : `${count === 2 ? "Two" : "Three"} ideas for ${name}`;

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f4f5f7;color:#0f172a;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
.bar{background:#0f172a;color:#f8fafc;padding:12px 20px;display:flex;gap:16px;align-items:center;justify-content:center;flex-wrap:wrap;font-size:14px}
.bar p{margin:0;max-width:620px}.bar a{color:#fbbf24}
.bar button{font:inherit;font-weight:600;background:#fbbf24;color:#0f172a;border:0;border-radius:6px;padding:8px 14px;cursor:pointer}
main{max-width:820px;margin:24px auto;background:#fff;padding:44px 48px;border-radius:10px;overflow-wrap:anywhere}
h1{font-size:30px;line-height:1.2;margin:0 0 6px}
.sub{color:#475569;margin:0 0 28px}
.cols{display:flex;gap:40px;align-items:flex-start}
ol{list-style:none;margin:0;padding:0;flex:1;counter-reset:n}
li{counter-increment:n;padding:0 0 22px 46px;position:relative;break-inside:avoid}
li::before{content:counter(n);position:absolute;left:0;top:0;width:30px;height:30px;border-radius:50%;background:#0f172a;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center}
h2{font-size:18px;line-height:1.35;margin:2px 0 4px}li p{margin:0 0 6px}
figure{margin:0;width:230px;flex:none;break-inside:avoid}
.phone{border:8px solid #0f172a;border-radius:28px;overflow:hidden}
.screen{padding:0 0 12px;font-size:13px}
.hero{background:#e2e8f0;padding:26px 14px;text-align:center}.hero b{display:block;font-size:17px;line-height:1.25}.hero span{color:#475569}
.btn{margin:10px 14px 0;padding:9px 6px;border-radius:7px;background:#0f172a;color:#fff;text-align:center;font-weight:600}
.btn.alt{background:#fff;color:#0f172a;border:1px solid #0f172a}
.row{margin:14px 14px 0}.row b,.row span{display:block}.row i{display:block;height:7px;border-radius:4px;background:#e2e8f0;margin-top:6px}.row i:last-child{width:65%}
figcaption{color:#475569;font-size:13px;margin-top:10px}
footer{border-top:1px solid #cbd5e1;margin-top:10px;padding-top:18px}footer p{margin:0 0 6px}
.edit{background:#fef3c7;border-bottom:1px dashed #b45309;padding:0 3px}
.note{color:#475569;font-size:13px}
@media(max-width:700px){main{margin:0;border-radius:0;padding:28px 20px}.cols{flex-direction:column}figure{margin:0 auto}}
@media print{body{background:#fff}.bar{display:none}main{margin:0;padding:0;max-width:none}.edit{background:none;border:0;padding:0}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}@page{margin:16mm}}
</style>
</head>
<body>
<div class="bar">
  <p>${t("Only you see this bar. Check that each point is still true", "Esta barra solo la ves tú. Comprueba que cada punto sigue siendo cierto")}${site ? ` <a href="${escapeHtml(site)}" target="_blank" rel="noopener noreferrer">${t("on their website", "en su web")}</a>` : ""}, ${t("fill in the yellow text at the end, then save the page as a PDF.", "rellena el texto amarillo del final y guarda la página como PDF.")}</p>
  <button type="button" onclick="${printCheck}">${t("Save as PDF", "Guardar como PDF")}</button>
</div>
<main>
  <h1>${title}</h1>
  <p class="sub">${t("Things you can improve, with or without help.", "Cosas que podéis mejorar, con ayuda o sin ella.")}</p>
  <div class="cols">
  <ol>
    ${items}
  </ol>
  ${mock}
  </div>
  <footer>
    <p>${t("Prepared by", "Preparado por")} ${edit(t("your name and company", "tu nombre y empresa"))} · ${edit(t("your phone or email", "tu teléfono o correo"))}</p>
    <p>${t("If you want, we can look at it together in 15 minutes. There is no obligation.", "Si queréis, lo vemos juntos en 15 minutos. Sin compromiso.")}</p>
    <p class="note">${t("Based on public information seen on", "Basado en información pública vista el")} ${day}. ${t("Something may have changed since then.", "Puede que algo haya cambiado desde entonces.")}</p>
  </footer>
</main>
</body>
</html>
`;
}

function giftFileName(biz: BusinessBase): string {
  const clean = (value: string) =>
    value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9_]+/g, "-").slice(0, 60).replace(/^-|-$/g, "");
  return [clean(biz.business_id), clean(biz.name)].filter(Boolean).join("-") + ".html";
}

interface GiftContext {
  runDir: string;
  date: string;
  lang: ReportLanguage;
}

/**
 * Write a page for each lead shown in the report whose call sheet states a problem and that has
 * something to improve. Sets `gift_page` in place. The pages are an extra: if they cannot be
 * written, the run goes on without them and says so.
 */
export async function writeGiftPages(
  opportunities: OpportunitiesEnvelope,
  businesses: BusinessBase[],
  mods: { gbp?: AuditRecord[]; web?: AuditRecord[]; reputation?: AuditRecord[] },
  context: GiftContext,
  config: MzmEnvConfig
): Promise<void> {
  for (const rec of opportunities.records) delete rec.gift_page;
  try {
    const pages = await writePages(opportunities, businesses, mods, context, config);
    for (const [rec, file] of pages) rec.gift_page = `gifts/${file}`;
  } catch (err) {
    const reason = (err as NodeJS.ErrnoException).code ?? "unexpected error";
    opportunities.summary.warnings.push(
      context.lang === "es"
        ? `No se pudieron crear las páginas de gifts/ (${reason}). El resto de los resultados está completo.`
        : `The pages in gifts/ could not be written (${reason}). The rest of the results are complete.`
    );
  }
}

async function writePages(
  opportunities: OpportunitiesEnvelope,
  businesses: BusinessBase[],
  mods: { gbp?: AuditRecord[]; web?: AuditRecord[]; reputation?: AuditRecord[] },
  { runDir, date, lang }: GiftContext,
  config: MzmEnvConfig
): Promise<Array<[OpportunityRecord, string]>> {
  const run = await assertInsideOutputDirReal(config.outputDir, runDir);
  const dir = path.join(run, "gifts");
  // A link could lead to another run, whose files are not ours to replace
  const existing = await fs.lstat(dir).catch(() => null);
  if (existing && !existing.isDirectory()) throw Object.assign(new Error("gifts is not a folder"), { code: "ENOTDIR" });

  const previous = await readJsonIfExists<OpportunitiesEnvelope>(path.join(run, "opportunities.json")).catch(() => null);
  const byId = new Map(businesses.map((b) => [b.business_id, b]));
  const find = (records: AuditRecord[] | undefined, id: string) => records?.find((r) => r.business_id === id);
  const pages: Array<[OpportunityRecord, string]> = [];
  for (const rec of selectPlaybookTargets(opportunities.records)) {
    const biz = byId.get(rec.business_id);
    // Without a confirmed problem the call sheet says not to name one, so there is no page either
    if (!biz || !rec.call_sheet?.based_on_finding) continue;
    const input: GiftInput = {
      biz,
      web: find(mods.web, rec.business_id),
      gbp: find(mods.gbp, rec.business_id),
      rep: find(mods.reputation, rec.business_id),
      service: rec.primary_service_id,
      lang,
    };
    const ideas = giftIdeas(input);
    if (ideas.length === 0) continue;
    const file = giftFileName(biz);
    await writeTextAtomic(path.join(dir, file), renderGiftPage({ ...input, ideas, date }));
    pages.push([rec, file]);
  }

  // Remove only pages MZM wrote before and no longer lists. Anything else there belongs to the user
  const current = new Set(pages.map(([, file]) => file));
  for (const rec of Array.isArray(previous?.records) ? previous.records : []) {
    const old = /^gifts\/([a-z0-9_-]+\.html)$/.exec(String(rec?.gift_page ?? ""))?.[1];
    if (old && !current.has(old)) await fs.rm(path.join(dir, old), { force: true }).catch(() => undefined);
  }
  return pages;
}
