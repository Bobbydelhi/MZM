import { CONTACT_LOG_FILE } from "../contact-log.js";
import { GOLD_MINE_LABELS, goldMineSummary } from "../intelligence/gold-mine.js";
import { WEBSITE_ABSENCE_HOOKS, verifyFirstGroups, websiteAbsence } from "../intelligence/website-absence.js";
import type { NicheProfile } from "../niche.js";
import type {
  AuditRecord,
  BusinessBase,
  CallSheet,
  ContactWindow,
  OpportunitiesEnvelope,
  OpportunityRecord,
  ReportLanguage,
  RunMode,
  UpcomingHoliday,
} from "../types.js";
import { SERVICE_NAMES_BY_LANG } from "../types.js";
import { contactSlotLabel, parseOpeningHours } from "./opening-hours.js";

/** Same drawing as docs/icon.svg, inlined because the report is a single file. */
const LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" class="logo" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#0f172a"/><path d="M32 57 19.2 38.2a17 17 0 1 1 25.6 0Z" fill="#fbbf24"/><path d="M23.5 34.5v-13L32 30l8.5-8.5v13" fill="none" stroke="#0f172a" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export interface ProspectAttackPlan {
  business_id: string;
  name: string;
  category: string;
  tier: string;
  score: number | null;
  diagnosis_sell: string;
  diagnosis_bottleneck: string;
  diagnosis_offer: string;
  opener: string;
  hook: string;
  objection: string;
  cta: string;
  contact_window: ContactWindow;
  mermaid: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeHref(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\r\n\t\0]/.test(trimmed)) return null;
  if (/^tel:/i.test(trimmed)) {
    return /^tel:[+0-9().\-\s]{5,25}$/i.test(trimmed) ? trimmed : null;
  }
  if (/^mailto:/i.test(trimmed)) {
    return /^mailto:[^\s@"<>]+@[^\s@"<>]+\.[^\s@"<>]{2,}$/i.test(trimmed) ? trimmed : null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function sanitizeMermaidLabel(value: unknown, maxLen = 78): string {
  const cleaned = String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/["'`[\]{}<>;|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= maxLen) return cleaned || "N/A";
  return `${cleaned.slice(0, maxLen - 1).trim()}…`;
}

const HOURS_DAY_KEYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

function hoursText(h: unknown): string | null {
  if (typeof h === "string") return h.trim() || null;
  if (Array.isArray(h)) {
    const lines = h.filter((x): x is string => typeof x === "string" && x.trim() !== "");
    return lines.length > 0 && lines.length === h.length ? lines.join("; ") : null;
  }
  if (!h || typeof h !== "object") return null;
  const obj = h as Record<string, unknown>;
  // "raw" is OSM, weekdayDescriptions / weekday_text are Google, day keys are SerpAPI.
  const listed = hoursText(obj.raw) ?? hoursText(obj.weekdayDescriptions) ?? hoursText(obj.weekday_text);
  if (listed) return listed;
  const byDay = HOURS_DAY_KEYS.filter((d) => typeof obj[d] === "string").map((d) => `${d}: ${obj[d]}`);
  return byDay.length > 0 ? byDay.join("; ") : null;
}

function isHospitalityCategory(cat: string): boolean {
  return /restaur|cafe|coffee|(?<![a-z])(bar|pub)s?(?![a-z])|tabern|hotel|gastro|bakery|panad/.test(
    cat.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  );
}

/**
 * Derive the outreach window from the listed opening hours.
 * verified=true ONLY when mzm-02 status==='ok' and the hours were read without ambiguity.
 */
export function deriveContactWindow(
  biz: BusinessBase | undefined,
  gbp: AuditRecord | undefined,
  lang: ReportLanguage
): ContactWindow {
  const es = lang === "es";
  const raw = hoursText(gbp?.signals?.opening_hours) ?? hoursText(biz?.opening_hours);
  const hosp = isHospitalityCategory(biz?.primary_category ?? "general");
  const hours = raw ? parseOpeningHours(raw) : null;
  const derived = hours ? contactSlotLabel(hours, hosp, lang) : null;

  if (derived && hours?.daysStated && gbp?.status === "ok") {
    return {
      label: derived,
      verified: true,
      source_note: es ? `Verificado desde mzm-02 (GBP): ${raw}` : `Verified from mzm-02 (GBP): ${raw}`,
      hours_raw: raw,
    };
  }

  const generic = hosp
    ? es ? "Mar-Jue 10:30-12:00 o 16:30-18:00" : "Tue-Thu 10:30-12:00 or 16:30-18:00"
    : es ? "Mar-Jue 10:00-12:00 o 16:00-17:30" : "Tue-Thu 10:00-12:00 or 16:00-17:30";
  const status = gbp?.status ?? "unavailable";
  const note = !raw
    ? es
      ? `Heurística general (no verificada — mzm-02 ${status} sin horarios)`
      : `General heuristic (unverified — mzm-02 ${status} without opening hours)`
    : derived
      ? es
        ? `Heurística a partir del horario publicado (no verificada en GBP — mzm-02 ${status}): ${raw}`
        : `Heuristic from listed hours (unverified in GBP — mzm-02 ${status}): ${raw}`
      : es
        ? `Heurística general (no verificada — el horario publicado no se pudo interpretar con seguridad): ${raw}`
        : `General heuristic (unverified — listed hours could not be read reliably): ${raw}`;
  return { label: derived ?? generic, verified: false, source_note: note, hours_raw: raw };
}

function buildAuditedHook(
  rec: OpportunityRecord,
  biz: BusinessBase | undefined,
  web: AuditRecord | undefined,
  rep: AuditRecord | undefined,
  lang: ReportLanguage
): string {
  const isParked = web?.signals?.is_parked_or_placeholder === true;
  const absence = websiteAbsence(biz, web);
  const hasWhatsapp = Boolean(biz?.whatsapp_url || web?.signals?.has_whatsapp);
  const rating = typeof rep?.signals?.google_rating === "number" ? rep.signals.google_rating : biz?.rating_raw ?? null;
  const reviews = typeof rep?.signals?.google_review_count === "number" ? rep.signals.google_review_count : biz?.review_count_raw ?? null;

  if (lang === "es") {
    if (isParked) return `Su dominio (${biz?.website_url ?? "web"}) carga una página aparcada o en construcción.`;
    if (absence) return WEBSITE_ABSENCE_HOOKS.es[absence];
    if (rating !== null && reviews !== null && reviews < 30) {
      return `Tiene ${rating.toFixed(1)}★ pero solo ${reviews} reseñas registradas.`;
    }
    if (web?.status === "ok" && !hasWhatsapp) {
      return `Su web está activa (score ${web.score ?? "—"}), pero no muestra botón directo de WhatsApp.`;
    }
    if (rec.evidence_gaps_summary[0]) return rec.evidence_gaps_summary[0];
    return rec.primary_bottleneck;
  }

  if (isParked) return `Domain (${biz?.website_url ?? "website"}) resolves to a parked or placeholder page.`;
  if (absence) return WEBSITE_ABSENCE_HOOKS.en[absence];
  if (rating !== null && reviews !== null && reviews < 30) {
    return `Holds ${rating.toFixed(1)}★ rating with only ${reviews} recorded reviews.`;
  }
  if (web?.status === "ok" && !hasWhatsapp) {
    return `Website is live (score ${web.score ?? "—"}), yet shows no direct WhatsApp contact button.`;
  }
  if (rec.evidence_gaps_summary[0]) return rec.evidence_gaps_summary[0];
  return rec.primary_bottleneck;
}

export function buildAttackPlan(
  rec: OpportunityRecord,
  biz: BusinessBase | undefined,
  gbp: AuditRecord | undefined,
  web: AuditRecord | undefined,
  rep: AuditRecord | undefined,
  nicheProfile: NicheProfile,
  lang: ReportLanguage
): ProspectAttackPlan {
  const window = deriveContactWindow(biz, gbp, lang);
  const hook = buildAuditedHook(rec, biz, web, rep, lang);
  const offerName =
    nicheProfile.niche ??
    rec.primary_service_name ??
    (rec.primary_service_id
      ? SERVICE_NAMES_BY_LANG[lang][rec.primary_service_id]
      : lang === "es"
        ? "Mejora comercial local"
        : "Local growth offer");

  const opener =
    lang === "es"
      ? `Hola, soy (Tu nombre). Vi ${rec.name} al revisar negocios de ${rec.primary_category} en la zona — ¿tienes 30 segundos?`
      : `Hi, this is (Your name). I saw ${rec.name} while reviewing local ${rec.primary_category} businesses — got 30 seconds?`;

  const objection =
    nicheProfile.niche_type === "non_tech"
      ? lang === "es"
        ? "Objeción: Ya nos va bien por boca a boca -> Respuesta: Justo por eso funciona: captura al cliente satisfecho en el momento sin cambiar cómo trabajáis."
        : "Objection: We rely on word of mouth -> Reply: That is why it works: turn happy walk-ins into public proof with zero workflow change."
      : lang === "es"
        ? "Objeción: Ahora no tenemos tiempo ni presupuesto -> Respuesta: Empezamos con un quick win de menos de 7 días sin tocar vuestra operativa."
        : "Objection: No time or budget right now -> Reply: Start with a 7-day quick win without disrupting daily operations.";

  const cta =
    lang === "es"
      ? `¿Te paso en 2 minutos una muestra rápida de ${offerName} aplicada a ${rec.name}?`
      : `Can I send a 2-minute sample of ${offerName} tailored to ${rec.name}?`;

  const diagnosisSell =
    lang === "es"
      ? `Negocio local (${rec.primary_category})${biz?.address ? ` en ${biz.address}` : ""}`
      : `Local ${rec.primary_category}${biz?.address ? ` at ${biz.address}` : ""}`;

  const contactTag = window.verified
    ? lang === "es"
      ? `VERIFICADO mzm-02: ${window.label}`
      : `VERIFIED mzm-02: ${window.label}`
    : lang === "es"
      ? `HEURÍSTICA NO VERIFICADA: ${window.label}`
      : `HEURISTIC UNVERIFIED: ${window.label}`;

  const mermaid = [
    "flowchart LR",
    `  subgraph D["${sanitizeMermaidLabel(lang === "es" ? "1. Diagnóstico" : "1. Diagnosis", 32)}"]`,
    `    D1["${sanitizeMermaidLabel(`${rec.name} (${rec.primary_category})`, 80)}"]`,
    `    D2["${sanitizeMermaidLabel(rec.primary_bottleneck, 110)}"]`,
    `    D3["${sanitizeMermaidLabel((lang === "es" ? "Oferta: " : "Offer: ") + offerName, 90)}"]`,
    `    D1 --> D2 --> D3`,
    "  end",
    `  subgraph A["${sanitizeMermaidLabel(lang === "es" ? "2. Secuencia de ataque" : "2. Attack sequence", 32)}"]`,
    `    A1["${sanitizeMermaidLabel((lang === "es" ? "Apertura: " : "Opener: ") + opener, 140)}"]`,
    `    A2["${sanitizeMermaidLabel((lang === "es" ? "Gancho real: " : "Real hook: ") + hook, 140)}"]`,
    `    A3["${sanitizeMermaidLabel(objection, 160)}"]`,
    `    A4["${sanitizeMermaidLabel((lang === "es" ? "CTA: " : "CTA: ") + cta, 120)}"]`,
    `    A1 --> A2 --> A3 --> A4`,
    "  end",
    `  subgraph W["${sanitizeMermaidLabel(lang === "es" ? "3. Ventana de contacto" : "3. Contact window", 32)}"]`,
    `    W1["${sanitizeMermaidLabel(contactTag, 110)}"]`,
    "  end",
    "  D3 --> A1",
    "  A4 --> W1",
  ].join("\n");

  return {
    business_id: rec.business_id,
    name: rec.name,
    category: rec.primary_category,
    tier: rec.priority_tier,
    score: rec.opportunity_score,
    diagnosis_sell: diagnosisSell,
    diagnosis_bottleneck: rec.primary_bottleneck,
    diagnosis_offer: offerName,
    opener,
    hook,
    objection,
    cta,
    contact_window: window,
    mermaid,
  };
}

/** "Public holidays in the next 30 days", or null when there is none or it was not checked. */
export function holidayNote(holidays: UpcomingHoliday[] | undefined, lang: ReportLanguage): string | null {
  if (!holidays || holidays.length === 0) return null;
  const es = lang === "es";
  const day = new Intl.DateTimeFormat(es ? "es-ES" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const known = holidays.filter((h) => Number.isFinite(Date.parse(`${h.date}T00:00:00Z`)));
  if (known.length === 0) return null;
  const list = known.slice(0, 6).map((h) => {
    const label = `${day.format(new Date(`${h.date}T00:00:00Z`))} (${es ? h.local_name : h.name})`;
    return h.nationwide ? label : `${label}, ${es ? "varía según la región" : "depends on the region"}`;
  });
  return `${es ? "Festivos en los próximos 30 días, mejor no llamar" : "Public holidays in the next 30 days, better not to call"}: ${list.join("; ")}.`;
}

/** Categories missing from the results because nobody answered, which is not the same as having none. */
export function categoryNote(failed: string[] | undefined, fallback: string[] | undefined, lang: ReportLanguage): string | null {
  const es = lang === "es";
  const notes: string[] = [];
  if (failed?.length) {
    notes.push(
      es
        ? `No se pudo buscar ${failed.join(", ")}: los servidores de mapas no respondieron. No significa que no haya.`
        : `Could not search for ${failed.join(", ")}: the map servers did not answer. It does not mean there are none.`
    );
  }
  if (fallback?.length) {
    notes.push(
      es
        ? `De ${fallback.join(", ")} faltan negocios: solo respondió la búsqueda de reserva.`
        : `Some businesses are missing for ${fallback.join(", ")}: only the fallback search answered.`
    );
  }
  if (notes.length === 0) return null;
  return `${notes.join(" ")} ${es ? "Repite la búsqueda más tarde." : "Run the search again later."}`;
}

/** The user must see in the report itself that someone in it may have said no. */
export function contactLogNote(opportunities: OpportunitiesEnvelope, lang: ReportLanguage): string | null {
  if (!opportunities.summary.warnings.some((w) => w.startsWith(CONTACT_LOG_FILE))) return null;
  return lang === "es"
    ? `No se pudo leer todo el archivo ${CONTACT_LOG_FILE}. Alguien de este informe puede haber pedido que no se le contacte: arréglalo antes de contactar con nadie.`
    : `Part of ${CONTACT_LOG_FILE} could not be read. Someone in this report may have asked not to be contacted: fix it before you contact anyone.`;
}

export function selectPlaybookTargets(all: OpportunityRecord[], max = 6): OpportunityRecord[] {
  const records = all.filter((r) => !r.do_not_contact);
  const gold = records.filter((r) => r.gold_mine?.is_gold_mine);
  const tierA = records.filter((r) => r.priority_tier === "A");
  const tierB = records.filter((r) => r.priority_tier === "B");
  const best =
    tierA.length > 0 ? tierA : tierB.length > 0 ? tierB : records.filter((r) => r.priority_tier !== "unscorable");
  return [...new Set([...gold, ...best])].slice(0, max);
}

export function generateHtmlReport(params: {
  zoneQuery: string;
  zoneId: string;
  countryCode: string;
  locale: string;
  date: string;
  runMode: RunMode;
  reportLanguage: ReportLanguage;
  nicheProfile: NicheProfile;
  rawCount: number;
  dedupedCount: number;
  discardedCount: number;
  coveragePct?: number;
  gridCellsCompleted?: number;
  gridCellsPlanned?: number;
  sources: string[];
  opportunities: OpportunitiesEnvelope;
  businesses: BusinessBase[];
  moduleAverages: Array<{ label: string; evaluated: number; unavailable: number; avg: number | null; topGap: string }>;
  playbooks: ProspectAttackPlan[];
  pendingModules: string[];
  paidSaturationPct?: number | null;
  notes?: string[];
}): string {
  const lang = params.reportLanguage;
  const t = (en: string, es: string) => (lang === "es" ? es : en);
  const bizById = new Map(params.businesses.map((b) => [b.business_id, b]));
  const playbookById = new Map(params.playbooks.map((p) => [p.business_id, p]));
  const storageKey = `mzm_tracker_${params.zoneId}_${params.date}`.replace(/[^a-zA-Z0-9_-]/g, "_");

  const nicheLabel = params.nicheProfile.niche
    ? `${escapeHtml(params.nicheProfile.niche)} (${escapeHtml(params.nicheProfile.niche_type)})`
    : escapeHtml(t("general", "general"));

  const verifyFirst = params.opportunities.records.filter((r) => r.verify_first);
  const verifyFirstLabel = escapeHtml(t("Verify first", "Verificar primero"));

  const gold = goldMineSummary(params.opportunities.records);
  const goldCards = (gold.found.length > 0 ? gold.found.slice(0, 3) : gold.closest ? [gold.closest] : [])
    .map((r) => {
      const marks = {
        yes: ["gm-yes", "✓", t("Yes", "Sí")],
        no: ["gm-no", "✕", t("No", "No")],
        unknown: ["gm-unk", "?", t("Unknown", "No se sabe")],
      } as const;
      const checks = r
        .gold_mine!.checks.map((c) => {
          const [cls, icon, word] = marks[c.result];
          return `<li><span class="gm-mark ${cls}" role="img" aria-label="${escapeHtml(word)}">${icon}</span><span><strong>${escapeHtml(GOLD_MINE_LABELS[lang][c.id])}</strong><br>${escapeHtml(c.evidence)}</span></li>`;
        })
        .join("");
      return `<div class="gm-card"><h3>${escapeHtml(r.name)} <span class="muted">${escapeHtml(r.primary_category)} · ${r.opportunity_score}/100</span></h3><ul>${checks}</ul><p class="muted">${r.gold_mine!.risks.map((x) => escapeHtml(x)).join(" ")}</p></div>`;
    })
    .join("\n");
  const goldHtml = goldCards
    ? `<section class="gm${gold.found.length > 0 ? "" : " gm-none"}"><h2>Gold Mine</h2><p>${escapeHtml(
        gold.found.length > 0
          ? t(
              "Call first: it passes every check. A good start, not a guaranteed sale.",
              "Llama primero aquí: pasa todas las comprobaciones. Es un buen punto de partida, no una venta segura."
            )
          : t(
              "No business passes every check yet. This one comes closest.",
              "Ningún negocio pasa aún todas las comprobaciones. Este es el que más se acerca."
            )
      )}</p>${goldCards}</section>`
    : "";

  type Priority = "High" | "Medium" | "Low";
  const defaultPriority = (r: OpportunityRecord): Priority => {
    if (r.do_not_contact) return "Low";
    if (r.gold_mine?.is_gold_mine) return "High";
    if (r.priority_tier === "A") return "High";
    if (r.priority_tier === "B") return "Medium";
    // A missing or broken website is exactly what a website or app seller looks for, even before it is checked.
    return r.verify_first && params.nicheProfile.is_web_or_app ? "Medium" : "Low";
  };
  const priorityRank: Record<Priority, number> = { High: 0, Medium: 1, Low: 2 };
  const orderedRecords = [...params.opportunities.records].sort(
    (a, b) => priorityRank[defaultPriority(a)] - priorityRank[defaultPriority(b)]
  );

  const dimRows = params.moduleAverages
    .map(
      (m) => `<tr>
        <td>${escapeHtml(m.label)}</td>
        <td class="num">${m.evaluated}${m.unavailable > 0 ? ` <span class="muted">(${m.unavailable} n/a)</span>` : ""}</td>
        <td class="num"><strong>${m.avg !== null ? m.avg : "—"}</strong></td>
        <td class="muted">${escapeHtml(m.topGap)}</td>
      </tr>`
    )
    .join("\n");

  const keysUsed = new Map<string, number>();
  const tableRows = orderedRecords
    .map((r) => {
      const b = bizById.get(r.business_id);
      const pb = playbookById.get(r.business_id);
      const webHref = sanitizeHref(b?.website_url);
      const waHref = sanitizeHref(b?.whatsapp_url);
      const phones = [b?.phone_e164, ...(b?.other_phones ?? [])].flatMap((p) => (p && sanitizeHref(`tel:${p}`)) || []);
      const links = (r.do_not_contact ? [] : [
        webHref ? `<a href="${escapeHtml(webHref)}" target="_blank" rel="noopener noreferrer">Web</a>` : "",
        waHref ? `<a href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer">WA</a>` : "",
        ...phones.map((href, i) => `<a href="${escapeHtml(href)}">${escapeHtml(t("Call", "Tel"))}${i > 0 ? ` ${i + 1}` : ""}</a>`),
      ])
        .filter(Boolean)
        .join(" ");

      const tierClass =
        r.priority_tier === "A"
          ? "pill-a"
          : r.priority_tier === "B"
            ? "pill-b"
            : r.priority_tier === "C"
              ? "pill-c"
              : "pill-u";

      const prio = defaultPriority(r);
      const prioClass = prio === "High" ? "sel-high" : prio === "Medium" ? "sel-med" : "sel-low";

      const cw = r.contact_window ?? pb?.contact_window;
      const cwStatus = cw
        ? cw.verified
          ? t("Verified mzm-02", "Verificado mzm-02")
          : t("Heuristic", "Heurística")
        : "";
      const cwCsv = cw ? `${cw.label} (${cwStatus})` : "";
      const cwHtml = cw
        ? `<div>${escapeHtml(cw.label)}</div><div class="${cw.verified ? "cw-ok" : "cw-heur"}">${escapeHtml(cwStatus)}</div>`
        : `<span class="muted">—</span>`;

      const copyHref = sanitizeHref(r.verify_first?.archived_copy?.url);
      const vfHref = sanitizeHref(r.verify_first?.check_url);
      const vfHtml = r.verify_first
        ? `<div class="vf"><span class="pill pill-v">${verifyFirstLabel}</span>${vfHref ? ` <a class="vf-link" href="${escapeHtml(vfHref)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(`${t("Check on Google", "Comprobar en Google")}: ${r.name}`)}">${escapeHtml(t("Check on Google", "Comprobar en Google"))}</a>` : ""}${copyHref ? ` <a class="vf-link" href="${escapeHtml(copyHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(`${t("Saved copy", "Copia guardada")} ${r.verify_first.archived_copy!.date}`)}</a>` : ""}</div>`
        : "";

      const bid = escapeHtml(r.business_id);
      // business_id is only a position in this run, so notes are saved under something that names the business
      const place = typeof b?.lat === "number" && typeof b.lng === "number" ? `${b.lat.toFixed(3)},${b.lng.toFixed(3)}` : (b?.address ?? "");
      const named = b?.place_id || `${r.name}|${place}|${b?.phone_e164 ?? b?.address ?? ""}`;
      const repeats = keysUsed.get(named) ?? 0;
      keysUsed.set(named, repeats + 1);
      const saveKey = escapeHtml(repeats > 0 ? `${named}|${repeats + 1}` : named);
      const searchText = escapeHtml(
        `${r.name} ${r.primary_category} ${r.primary_service_name ?? ""} ${r.primary_bottleneck} ${r.quick_win} ${r.outreach_angle ?? ""}${r.gold_mine?.is_gold_mine ? " gold mine" : ""}${r.do_not_contact ? " do not contact no contactar" : ""}`.toLowerCase()
      );

      return `<tr data-id="${bid}" data-tier="${escapeHtml(r.priority_tier)}" data-priority="${prio}" data-status="Not Started" data-key="${saveKey}"${r.verify_first ? ' data-verify="1"' : ""}${r.do_not_contact ? ' data-optout="1"' : ""} data-search="${searchText}">
        <td class="col-biz">
          <div class="biz-name">${escapeHtml(r.name)}</div>
          <div class="biz-meta">${r.priority_tier === "unscorable" ? "" : `<span class="card-tier">Tier ${escapeHtml(r.priority_tier)} · </span>`}${escapeHtml(r.primary_category)} · ${r.opportunity_score !== null ? `${r.opportunity_score}/100` : "n/a"}${links ? ` · <span class="links">${links}</span>` : ""}</div>${r.gold_mine?.is_gold_mine ? '<div class="vf"><span class="pill pill-g">Gold Mine</span></div>' : ""}${r.do_not_contact ? `<div class="vf"><span class="pill pill-n">${escapeHtml(t("Do not contact", "No contactar"))}</span></div>` : ""}${vfHtml}
        </td>
        <td class="col-tier"><span class="pill ${tierClass}">${escapeHtml(r.priority_tier === "unscorable" ? "—" : r.priority_tier)}</span></td>
        <td class="col-niche" data-label="${escapeHtml(t("Niche Fit", "Encaje de Nicho"))}">${escapeHtml(r.primary_service_name ?? "—")}</td>
        <td class="col-gap" data-label="${escapeHtml(t("Top Bottleneck", "Cuello de Botella"))}">${escapeHtml(r.primary_bottleneck)}</td>
        <td class="col-prio" data-label="${escapeHtml(t("Priority", "Prioridad"))}">
          <select class="pill-sel ${prioClass}" data-field="priority" aria-label="${escapeHtml(`${t("Priority for", "Prioridad de")} ${r.name}`)}">
            <option value="High"${prio === "High" ? " selected" : ""}>${escapeHtml(t("High", "Alta"))}</option>
            <option value="Medium"${prio === "Medium" ? " selected" : ""}>${escapeHtml(t("Medium", "Media"))}</option>
            <option value="Low"${prio === "Low" ? " selected" : ""}>${escapeHtml(t("Low", "Baja"))}</option>
          </select>
        </td>
        <td class="col-win" data-label="${escapeHtml(t("Best Contact Window", "Mejor Ventana"))}" data-csv-win="${escapeHtml(cwCsv)}">${cwHtml}</td>
        <td class="col-status" data-label="${escapeHtml(t("Status", "Estado"))}">
          <select class="pill-sel sel-not-started" data-field="status" aria-label="${escapeHtml(`${t("Status for", "Estado de")} ${r.name}`)}">
            <option value="Not Started" selected>${escapeHtml(t("Not Started", "Sin iniciar"))}</option>
            <option value="Ongoing">${escapeHtml(t("Ongoing", "En curso"))}</option>
            <option value="Completed">${escapeHtml(t("Completed", "Completado"))}</option>
            <option value="Closed">${escapeHtml(t("Closed", "Cerrado"))}</option>
          </select>
        </td>
        <td class="col-notes" data-label="${escapeHtml(t("Notes", "Notas"))}">
          <input type="text" class="note-in" data-field="notes" aria-label="${escapeHtml(`${t("Notes for", "Notas de")} ${r.name}`)}" placeholder="${escapeHtml(t("Add note...", "Añadir nota..."))}" value="">
        </td>
      </tr>`;
    })
    .join("\n");

  const callSheetHtml = (sheet: CallSheet): string => {
    const item = (en: string, es: string, body: string) => `<dt>${escapeHtml(t(en, es))}</dt><dd>${body}</dd>`;
    const list = (values: string[]) => `<ul>${values.map((v) => `<li>${v}</li>`).join("")}</ul>`;
    return `<dl class="cs">${[
      item("Goal", "Objetivo", escapeHtml(sheet.goal)),
      item("First contact", "Primer contacto", escapeHtml(sheet.first_contact.note)),
      item("Before you call", "Antes de llamar", escapeHtml(sheet.check_before)),
      item("If someone else answers", "Si contesta otra persona", escapeHtml(sheet.gatekeeper)),
      item("Say", "Di", escapeHtml(sheet.opener)),
      item("Ask", "Pregunta", list(sheet.questions.map((q) => escapeHtml(q)))),
      item("Sell yourself", "Véndete", escapeHtml(sheet.sell_yourself)),
      item("Next step", "Siguiente paso", escapeHtml(sheet.ask)),
      item(
        "If they say no",
        "Si te dice que no",
        list(sheet.objections.map((o) => `<strong>${escapeHtml(o.they_say)}</strong> ${escapeHtml(o.you_say)}`))
      ),
      item("Avoid", "Evita", list(sheet.avoid.map((a) => escapeHtml(a)))),
    ].join("")}</dl>
        <details class="mm-wrap"><summary>${escapeHtml(t("Email", "Correo"))}</summary><div class="cs"><strong>${escapeHtml(sheet.email.subject)}</strong><div class="mail">${escapeHtml(sheet.email.body)}</div><p class="muted">${escapeHtml(sheet.email.before_sending)}</p></div></details>`;
  };
  const holidays = holidayNote(params.opportunities.upcoming_holidays, lang);
  const recordById = new Map(params.opportunities.records.map((r) => [r.business_id, r]));

  const playbookRows = params.playbooks
    .map((p, idx) => {
      const sheet = recordById.get(p.business_id)?.call_sheet;
      const gift = recordById.get(p.business_id)?.gift_page;
      const winClass = p.contact_window.verified ? "cw-ok" : "cw-heur";
      const winText = p.contact_window.verified
        ? t("Verified mzm-02", "Verificado mzm-02")
        : t("Heuristic (unverified)", "Heurística (no verificada)");
      return `<div class="pb-card">
        <div class="pb-head">
          <div><span class="pill ${p.tier === "A" ? "pill-a" : "pill-b"}">Tier ${escapeHtml(p.tier)}</span> <strong>${escapeHtml(p.name)}</strong> <span class="muted">(${escapeHtml(p.category)} · ${p.score ?? "—"}/100)</span></div>
          <span class="${winClass}">${escapeHtml(winText)}</span>
        </div>
        ${
          gift
            ? `<div class="gift"><a href="${escapeHtml(gift)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t("Open the page to give them", "Abrir la página para regalarles"))}</a> <span class="muted">${escapeHtml(t("Check it, add your name and save it as a PDF.", "Revísala, pon tu nombre y guárdala como PDF."))}</span></div>`
            : ""
        }
        ${
          sheet
            ? `<details class="mm-wrap"${idx === 0 ? " open" : ""}><summary>${escapeHtml(t("Call sheet", "Ficha de llamada"))}</summary>${callSheetHtml(sheet)}</details>
        <div class="pb-grid"><div><strong>${escapeHtml(t("Window:", "Ventana:"))}</strong> ${escapeHtml(p.contact_window.label)} <span class="muted">— ${escapeHtml(p.contact_window.source_note)}</span></div></div>`
            : `<div class="pb-grid">
          <div><strong>${escapeHtml(t("Opener:", "Apertura:"))}</strong> ${escapeHtml(p.opener)}</div>
          <div><strong>${escapeHtml(t("Hook:", "Gancho:"))}</strong> ${escapeHtml(p.hook)}</div>
          <div><strong>${escapeHtml(t("Objection:", "Objeción:"))}</strong> ${escapeHtml(p.objection.replace(/^(Objection|Objeción): /, ""))}</div>
          <div><strong>${escapeHtml(t("Window:", "Ventana:"))}</strong> ${escapeHtml(p.contact_window.label)} <span class="muted">— ${escapeHtml(p.contact_window.source_note)}</span></div>
        </div>`
        }
        <details class="mm-wrap">
          <summary>${escapeHtml(t("Mermaid outreach diagram", "Diagrama Mermaid"))} <button type="button" class="btn-sm btn-copy-mm" data-target="mm-${idx}">${escapeHtml(t("Copy Mermaid", "Copiar Mermaid"))}</button></summary>
          <pre class="mermaid" id="mm-${idx}">${escapeHtml(p.mermaid)}</pre>
        </details>
      </div>`;
    })
    .join("\n");

  const totalRows = params.opportunities.records.length;
  const { summary } = params.opportunities;
  const kpi = (value: string | number, label: string, hint: string, tier?: string) => {
    const body = `<div class="v">${escapeHtml(value)}</div><div class="k">${escapeHtml(label)}</div><div class="s">${escapeHtml(hint)}</div>`;
    return tier === undefined
      ? `<div class="kpi">${body}</div>`
      : `<button type="button" class="kpi kpi-btn" data-kpi-tier="${tier}" aria-pressed="${tier === ""}">${body}</button>`;
  };
  const kpis = [
    kpi(
      params.dedupedCount,
      t("Unique Leads", "Negocios"),
      t(`${params.rawCount} found, ${params.discardedCount} discarded`, `${params.rawCount} encontrados, ${params.discardedCount} descartados`),
      ""
    ),
    kpi(summary.tier_a, "Tier A", t("Contact first", "Contactar primero"), "A"),
    kpi(summary.tier_b, "Tier B", t("Good opportunity", "Buena oportunidad"), "B"),
    kpi(summary.tier_c, "Tier C", t("Lower opportunity", "Menor oportunidad"), "C"),
    ...(verifyFirst.length > 0
      ? [
          kpi(
            verifyFirst.length,
            t("Verify first", "Verificar primero"),
            t("Website missing or down, check it", "Sin web o caída, compruébalo"),
            "verify_first"
          ),
        ]
      : []),
    kpi(
      summary.unscorable,
      t("Unscorable", "Sin score"),
      verifyFirst.length > 0
        ? t(`Includes ${verifyFirst.length} to verify first`, `Incluye ${verifyFirst.length} por verificar`)
        : t("Too little public data", "Faltan datos públicos"),
      "unscorable"
    ),
    // Records added by hand have no search grid, so there is no coverage to report.
    ...(typeof params.coveragePct === "number"
      ? [
          kpi(
            `${params.coveragePct}%`,
            t("Search coverage", "Cobertura"),
            params.gridCellsPlanned !== undefined && params.gridCellsCompleted !== undefined
              ? t(
                  `${params.gridCellsCompleted} of ${params.gridCellsPlanned} searches answered`,
                  `${params.gridCellsCompleted} de ${params.gridCellsPlanned} búsquedas con respuesta`
                )
              : t("Searches answered", "Búsquedas con respuesta")
          ),
        ]
      : []),
  ].join("\n    ");
  const showVerifyNote = summary.tier_a + summary.tier_b === 0;
  const htmlLang = lang === "es" ? "es" : "en";
  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>MZM Client Tracker — ${escapeHtml(params.zoneQuery)}</title>
<style>
:root{--bg:#f4f5f7;--surface:#ffffff;--ink:#0f172a;--muted:#475569;--grid:#cbd5e1;--head-bg:#1e293b;--head-ink:#f8fafc;--bar-bg:#0f172a;--bar-ink:#ffffff;--accent:#1d4ed8}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:12.5px/1.35 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;overflow-x:hidden;overflow-wrap:anywhere}
.titlebar{background:var(--bar-bg);color:var(--bar-ink);padding:12px 18px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;border-bottom:2px solid #020617}
.titlebar>*{min-width:0}
.titlebar h1{margin:0;font-size:16px;font-weight:700;letter-spacing:-.01em}
.titlebar .meta{font-size:12px;color:#cbd5e1;margin-top:2px}
.tag{background:#334155;color:#f8fafc;padding:3px 8px;font-size:11px;font-weight:600;border-radius:3px;border:1px solid #475569}
.wrap{max-width:1440px;margin:0 auto;padding:12px 14px;display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.kpi-strip{display:flex;flex-wrap:wrap;gap:1px;background:var(--grid);border:1px solid var(--grid)}
.kpi{flex:1 1 135px;min-width:0;padding:8px 10px;background:var(--surface)}
.kpi-btn{border:0;text-align:left;font:inherit;color:inherit;cursor:pointer;display:block}
.kpi-btn:hover,.kpi-btn:focus-visible{background:#eff6ff;outline:2px solid var(--accent);outline-offset:-2px}
.kpi-btn[aria-pressed="true"]{background:#eff6ff;box-shadow:inset 0 -3px 0 var(--accent)}
.kpi .v{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums}.kpi .k{font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.03em}.kpi .s{font-size:11px;color:var(--muted)}
.panel{background:var(--surface);border:1px solid var(--grid);min-width:0}
.panel-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--grid);background:#f8fafc}
.panel-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.panel-head h2{margin:0;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}
.count-badge{font-size:11px;font-weight:600;color:var(--muted);background:#e2e8f0;padding:2px 7px;border-radius:3px;font-variant-numeric:tabular-nums}
.toolbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.toolbar input,.toolbar select,.btn,.btn-sec{height:28px;padding:0 8px;border:1px solid #94a3b8;background:#ffffff;color:var(--ink);font:inherit;font-size:12px;border-radius:2px}
.toolbar input{width:205px;flex:0 1 205px;min-width:150px}
.btn{cursor:pointer;font-weight:600;background:#0f172a;color:#ffffff;border-color:#0f172a}
.btn:hover{background:#1e293b}
.btn-sec{cursor:pointer;font-weight:600;background:#f1f5f9;color:var(--ink);border-color:#94a3b8}
.btn-sec:hover{background:#e2e8f0}
.btn-sm{margin-left:8px;padding:1px 7px;font-size:11px;font-weight:600;border:1px solid #94a3b8;background:#ffffff;color:var(--ink);border-radius:2px;cursor:pointer}
.btn-sm:hover{background:#f1f5f9}
.tbl-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;}
.tbl-tall{max-height:68vh;overflow-y:auto}
table.grid{width:100%;border-collapse:collapse;table-layout:auto}
table.grid thead th{position:sticky;top:0;z-index:2;background:var(--head-bg);color:var(--head-ink);font-size:11.5px;font-weight:600;text-transform:uppercase;letter-spacing:.03em;padding:7px 8px;text-align:left;border-right:1px solid #334155;border-bottom:2px solid #0f172a;white-space:nowrap}
table.grid thead th.sortable{cursor:pointer;user-select:none}
table.grid thead th.sortable:hover,table.grid thead th.sortable:focus-visible{background:#334155;outline:2px solid #93c5fd;outline-offset:-2px}
table.grid thead th.sortable::after{content:" ⇅";opacity:.55;font-size:10px}
table.grid thead th.sortable[aria-sort="ascending"]::after{content:" ▲";opacity:1}
table.grid thead th.sortable[aria-sort="descending"]::after{content:" ▼";opacity:1}
table.grid thead th:last-child{border-right:0}
table.grid tbody td{padding:6px 8px;border-right:1px solid var(--grid);border-bottom:1px solid var(--grid);vertical-align:top}
table.grid tbody td:last-child{border-right:0}
table.grid tbody tr:nth-child(even){background:#f8fafc}
table.grid tbody tr:hover{background:#eff6ff}
.empty-row td{text-align:center;padding:18px;color:var(--muted);font-style:italic;background:#ffffff}
.empty-row span{position:sticky;left:12px;display:inline-block;max-width:calc(100vw - 48px)}
.num,table.grid thead th.num{text-align:right;font-variant-numeric:tabular-nums}
.card-tier{display:none}.biz-name{font-weight:700;color:var(--ink)}.biz-meta{font-size:11px;color:var(--muted);margin-top:2px}
.links a{color:var(--accent);text-decoration:none;font-weight:600}.links a:hover{text-decoration:underline}
.muted{color:var(--muted);font-size:11px}
.col-biz{min-width:190px}.col-tier{text-align:center;width:54px}.col-prio{min-width:108px}.col-status{min-width:128px}.col-win{min-width:155px}.col-notes{min-width:170px}.col-gap{min-width:190px}.col-niche{min-width:160px}
.pill{display:inline-block;padding:2px 7px;border-radius:3px;font-size:11px;font-weight:700;border:1px solid transparent}
.pill-a{background:#dcfce7;color:#14532d;border-color:#86efac}
.pill-b{background:#fef3c7;color:#78350f;border-color:#fcd34d}
.pill-c{background:#e2e8f0;color:#334155;border-color:#cbd5e1}
.pill-u{background:#f1f5f9;color:#475569;border-color:#cbd5e1}
.pill-v{background:#e0e7ff;color:#312e81;border-color:#a5b4fc}
.vf{margin-top:4px;display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px}.vf-link{color:var(--accent);font-size:11.5px;font-weight:600}
.vf-note{padding:8px 10px;border-bottom:1px solid var(--grid);background:#eef2ff;color:#312e81}
.save-warn{padding:8px 10px;border-bottom:1px solid var(--grid);background:#fee2e2;color:#991b1b;font-weight:600}
.pill-sel{width:100%;padding:3px 6px;border-radius:3px;font:inherit;font-size:11.5px;font-weight:700;border:1px solid;cursor:pointer}
.sel-high{background:#fee2e2;color:#991b1b;border-color:#fca5a5}
.sel-med{background:#fef3c7;color:#92400e;border-color:#fcd34d}
.sel-low{background:#f1f5f9;color:#334155;border-color:#cbd5e1}
.sel-not-started{background:#f1f5f9;color:#475569;border-color:#cbd5e1}
.sel-ongoing{background:#dbeafe;color:#1e40af;border-color:#93c5fd}
.sel-completed{background:#dcfce7;color:#166534;border-color:#86efac}
.sel-closed{background:#e2e8f0;color:#1e293b;border-color:#94a3b8}
.cw-ok{font-size:10.5px;font-weight:700;color:#166534}.cw-heur{font-size:10.5px;font-weight:700;color:#9a3412}
.note-in{width:100%;padding:4px 6px;border:1px solid #cbd5e1;border-radius:2px;font:inherit;font-size:12px;background:#ffffff;color:var(--ink)}
.note-in:focus{outline:2px solid var(--accent);outline-offset:-1px}
.logo{flex:none;width:40px;height:40px;border:1px solid #334155;border-radius:9px}.tb-text{flex:1;min-width:0}
.pill-n{background:#fee2e2;color:#991b1b;border:1px solid #fca5a5}.gift{margin:0 0 8px}
.pill-g{background:#fde68a;color:#713f12;border-color:#d97706}
.gm{margin-bottom:12px;padding:12px 14px;background:#fffbeb;border:1px solid #d97706}
.gm-none{background:#fff;border-color:var(--grid)}
.gm h2{margin:0;font-size:15px}.gm>p{margin:2px 0 8px}
.gm h3{margin:0 0 6px;font-size:14px}.gm-card+.gm-card{margin-top:12px;padding-top:12px;border-top:1px solid var(--grid)}
.gm ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 16px}
.gm li{display:flex;gap:8px}.gm-card p{margin:8px 0 0}
.gm-mark{flex:none;width:18px;height:18px;border-radius:50%;font-weight:700;font-size:12px;line-height:18px;text-align:center}
.gm-yes{background:#166534;color:#fff}.gm-no{background:#991b1b;color:#fff}.gm-unk{background:#475569;color:#fff}
.cs{margin:0}.cs dt{font-weight:700;margin-top:8px}.cs dd{margin:2px 0 0}.cs ul{margin:2px 0 0;padding-left:18px}.cs .mail{white-space:pre-line}
@media (max-width:760px){.gm ul{grid-template-columns:1fr}}
.pb-card{padding:10px;border-bottom:1px solid var(--grid)}.pb-card:last-child{border-bottom:0}
.pb-head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-bottom:6px;align-items:center}
.pb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:6px 12px;font-size:12px}
.mm-wrap{margin-top:6px}.mm-wrap summary{cursor:pointer;color:var(--accent);font-size:11.5px;font-weight:600}
pre.mermaid{margin:6px 0 0;padding:8px;background:#f8fafc;border:1px solid var(--grid);overflow-x:auto;font-size:11.5px;line-height:1.35}
.foot{padding:8px 10px;font-size:11.5px;color:var(--muted);background:var(--surface);border:1px solid var(--grid)}
@media (max-width:640px){
  .titlebar{padding:10px 12px}
  .wrap{padding:8px}
  .toolbar{width:100%}
  .toolbar input,.toolbar select,.btn,.btn-sec{flex:1 1 130px;height:36px}
  .toolbar input,.toolbar select,.note-in,.pill-sel{font-size:16px}
  .empty-row td{text-align:left}
  .btn-sm,.vf-link,.links a{padding-top:4px;padding-bottom:4px}
}
/* On a phone each business is a card: a wide table hid the problem, the status and the notes */
@media screen and (max-width:640px){
  .tbl-tall{max-height:80vh}
  #tracker,#tracker thead,#tracker tbody{display:block}
  #tracker thead tr{display:flex;flex-wrap:wrap}
  #tracker thead th{position:static;flex:1 1 auto;padding:10px 8px}
  #tracker thead th:not(.sortable){display:none}
  #tracker tbody tr{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 10px;padding:12px 10px;border-bottom:2px solid var(--grid)}
  #tracker tbody td{display:block;min-width:0;width:auto;padding:0;border:0;text-align:left}
  #tracker tbody td[data-label]::before{content:attr(data-label);display:block;font-size:11px;color:var(--muted)}
  #tracker .col-biz,#tracker .col-gap,#tracker .col-notes,#tracker .empty-row td{grid-column:1/-1}
  #tracker .col-tier{display:none}.card-tier{display:inline;font-weight:700}
  #tracker .col-niche,#tracker .col-win{order:1}#tracker .col-prio{order:2}#tracker .col-status{order:3}#tracker .col-notes{order:4}
  #tracker tr[data-tier="unscorable"] .col-niche,#tracker tr[data-tier="unscorable"] .col-win{display:none}
}
@media print{
  body{background:#ffffff;font-size:10.5px}
  .toolbar,.btn,.btn-sec,.btn-sm{display:none!important}
  .tbl-scroll,.tbl-tall{max-height:none!important;overflow:visible!important}
  table.grid thead th{position:static;background:#e2e8f0!important;color:#0f172a!important;border-color:#94a3b8!important}
  .titlebar{background:#ffffff!important;color:#0f172a!important;border-bottom:2px solid #0f172a}
  .titlebar .meta,.tag{color:#334155!important;background:#f1f5f9!important}
  .panel,.kpi-strip,.foot{break-inside:avoid-page}
  .pb-card{break-inside:avoid}
  .pill-sel,.note-in{border:0;background:transparent!important;padding:0;appearance:none;-webkit-appearance:none}
}
</style>
</head>
<body>
<header class="titlebar">
  ${LOGO_SVG}
  <div class="tb-text">
    <h1>MZM Client Tracker — ${escapeHtml(params.zoneQuery)}</h1>
    <div class="meta">${escapeHtml(params.zoneId)} · ${escapeHtml(params.countryCode)}/${escapeHtml(params.locale)} · ${escapeHtml(params.date)} · ${escapeHtml(params.runMode)} · ${escapeHtml(t("Sources:", "Fuentes:"))} ${escapeHtml(params.sources.join(", ") || "tier3")}</div>
  </div>
  <span class="tag">${nicheLabel}</span>
</header>

<main class="wrap">
  <section class="kpi-strip">
    ${kpis}
  </section>

  ${(params.notes ?? []).map((n) => `<section class="gm gm-none"><p><strong>${escapeHtml(n)}</strong></p></section>`).join("")}${goldHtml}

  <section class="panel">
    <div class="panel-head">
      <div class="panel-title">
        <h2>${escapeHtml(t("Client / Task Tracker", "Panel de seguimiento"))}</h2>
        <span class="count-badge" id="row-count" aria-live="polite">${totalRows} / ${totalRows}</span>
      </div>
      <div class="toolbar">
        <input id="f-search" type="search" aria-label="${escapeHtml(t("Search leads", "Buscar prospectos"))}" placeholder="${escapeHtml(t("Search client, category, notes... (/)", "Buscar negocio, rubro, notas... (/)"))}">
        <select id="f-tier" aria-label="${escapeHtml(t("Filter by tier", "Filtrar por tier"))}">
          <option value="">${escapeHtml(t("All Tiers", "Todos los Tiers"))}</option>
          <option value="A">Tier A</option>
          <option value="B">Tier B</option>
          <option value="C">Tier C</option>
          <option value="unscorable">${escapeHtml(t("Unscorable", "Sin score"))}</option>${verifyFirst.length > 0 ? `
          <option value="verify_first">${verifyFirstLabel}</option>` : ""}
        </select>
        <select id="f-prio" aria-label="${escapeHtml(t("Filter by priority", "Filtrar por prioridad"))}">
          <option value="">${escapeHtml(t("All Priorities", "Todas las Prioridades"))}</option>
          <option value="High">${escapeHtml(t("High", "Alta"))}</option>
          <option value="Medium">${escapeHtml(t("Medium", "Media"))}</option>
          <option value="Low">${escapeHtml(t("Low", "Baja"))}</option>
        </select>
        <select id="f-status" aria-label="${escapeHtml(t("Filter by status", "Filtrar por estado"))}">
          <option value="">${escapeHtml(t("All Statuses", "Todos los Estados"))}</option>
          <option value="Not Started">${escapeHtml(t("Not Started", "Sin iniciar"))}</option>
          <option value="Ongoing">${escapeHtml(t("Ongoing", "En curso"))}</option>
          <option value="Completed">${escapeHtml(t("Completed", "Completado"))}</option>
          <option value="Closed">${escapeHtml(t("Closed", "Cerrado"))}</option>
        </select>
        <button type="button" class="btn-sec" id="btn-reset">${escapeHtml(t("Reset", "Limpiar"))}</button>
        <button type="button" class="btn" id="btn-export">${escapeHtml(t("Export CSV", "Exportar CSV"))}</button>
      </div>
    </div>
    ${verifyFirst.length > 0 ? `<div class="vf-note" id="vf-note" data-always="${showVerifyNote ? "1" : ""}"${showVerifyNote ? "" : ' style="display:none"'}><strong>${verifyFirstLabel}:</strong> ${verifyFirstGroups(verifyFirst, lang)
      .map((g) => `<div>${escapeHtml(`${g.label} (${g.count}). ${g.next_step}`)}</div>`)
      .join("")}</div>` : ""}
    <div class="save-warn" id="save-warn" role="alert" hidden>${escapeHtml(t("This browser is not saving your changes. Export the CSV before you close this page.", "Este navegador no guarda tus cambios. Exporta el CSV antes de cerrar la página."))}</div>
    <div class="tbl-scroll tbl-tall">
      <table class="grid" id="tracker">
        <thead>
          <tr>
            <th class="sortable" tabindex="0" data-sort="name" aria-sort="none">${escapeHtml(t("Client / Business", "Cliente / Negocio"))}</th>
            <th class="sortable" tabindex="0" data-sort="tier" aria-sort="none">Tier</th>
            <th>${escapeHtml(t("Niche Fit", "Encaje de Nicho"))}</th>
            <th>${escapeHtml(t("Top Bottleneck", "Cuello de Botella"))}</th>
            <th class="sortable" tabindex="0" data-sort="priority" aria-sort="none">${escapeHtml(t("Priority", "Prioridad"))}</th>
            <th>${escapeHtml(t("Best Contact Window", "Mejor Ventana"))}</th>
            <th class="sortable" tabindex="0" data-sort="status" aria-sort="none">${escapeHtml(t("Status", "Estado"))}</th>
            <th>${escapeHtml(t("Notes", "Notas"))}</th>
          </tr>
        </thead>
        <tbody>
          ${tableRows}
          <tr id="empty-row" class="empty-row" style="display:none"><td colspan="8"><span>${escapeHtml(
            totalRows > 0
              ? t("No matching leads. Adjust or reset filters.", "Sin resultados. Ajusta o limpia los filtros.")
              : t(
                  "No businesses found for this search. Try a larger zone or other categories.",
                  "No se encontraron negocios en esta búsqueda. Prueba con una zona más amplia u otras categorías."
                )
          )}</span></td></tr>
        </tbody>
      </table>
    </div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>${escapeHtml(t("Outreach Playbooks & Mermaid Diagrams", "Playbooks y Diagramas Mermaid"))}</h2></div>
    ${holidays ? `<div class="pb-card">${escapeHtml(holidays)}</div>` : ""}
    ${playbookRows || `<div class="pb-card muted">${escapeHtml(t("No scorable leads available for playbooks.", "No hay prospectos evaluables."))}</div>`}
  </section>

  <section class="panel">
    <div class="panel-head"><h2>${escapeHtml(t("Audit Dimension Summary (mzm-02..10)", "Resumen de Auditoría (mzm-02..10)"))}</h2></div>
    <div class="tbl-scroll">
      <table class="grid">
        <thead><tr><th>${escapeHtml(t("Dimension", "Dimensión"))}</th><th class="num">${escapeHtml(t("Evaluated", "Evaluados"))}</th><th class="num">${escapeHtml(t("Avg (0-100)", "Media (0-100)"))}</th><th>${escapeHtml(t("Most Frequent Gap", "Brecha Principal"))}</th></tr></thead>
        <tbody>${dimRows || `<tr class="empty-row"><td colspan="4">${escapeHtml(t("No dimension averages provided for this snapshot.", "Sin medias de dimensión para esta muestra."))}</td></tr>`}</tbody>
      </table>
    </div>
  </section>

  <footer class="foot">
    <strong>${escapeHtml(t("Integrity:", "Integridad:"))}</strong>
    ${escapeHtml(t("blocked/unavailable/error records carry score: null and never penalize a business. Contact windows labeled Heuristic are unverified and are NOT live GBP hours.", "Los registros blocked/unavailable/error llevan score: null y no penalizan. Las ventanas marcadas como Heurística no están verificadas en GBP."))}
    ${params.paidSaturationPct !== null && params.paidSaturationPct !== undefined ? ` · ${escapeHtml(t("Paid saturation:", "Saturación publicitaria:"))} ${escapeHtml(String(params.paidSaturationPct))}%` : ""}
    ${params.pendingModules.length > 0 ? ` · ${escapeHtml(t("Pending modules:", "Módulos pendientes:"))} ${escapeHtml(params.pendingModules.join(", "))}` : ""}
  </footer>
</main>
<script>
(function(){
  var KEY=${JSON.stringify(storageKey)};
  var saved={};
  try{saved=JSON.parse(localStorage.getItem(KEY)||'{}')||{};}catch(e){saved={};}
  function persist(){try{localStorage.setItem(KEY,JSON.stringify(saved));}catch(e){document.getElementById('save-warn').hidden=false;}}
  function stylePrio(el){
    el.className='pill-sel '+(el.value==='High'?'sel-high':el.value==='Medium'?'sel-med':'sel-low');
  }
  function styleStatus(el){
    var map={'Not Started':'sel-not-started','Ongoing':'sel-ongoing','Completed':'sel-completed','Closed':'sel-closed'};
    el.className='pill-sel '+(map[el.value]||'sel-not-started');
  }
  function csvCell(v){
    var s=String(v==null?'':v);
    var t=s.replace(/^[\\s\\u00a0]+/,'');
    if(/^[\\t\\r\\n]/.test(s)||(t&&/^[=+\\-@]/.test(t)))s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  }
  var tbody=document.querySelector('#tracker tbody');
  var rows=Array.from(document.querySelectorAll('#tracker tbody tr[data-id]'));
  var emptyRow=document.getElementById('empty-row');
  var exportBtn=document.getElementById('btn-export'),EXPORT=exportBtn.textContent;
  var countEl=document.getElementById('row-count');
  var kpiBtns=Array.from(document.querySelectorAll('.kpi-btn'));
  var q=document.getElementById('f-search'),ft=document.getElementById('f-tier'),fp=document.getElementById('f-prio'),fs=document.getElementById('f-status');
  function norm(v){return String(v||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase();}
  var vfNote=document.getElementById('vf-note');
  function tierMatch(r,tr){return !tr||(tr==='verify_first'?r.dataset.verify==='1':r.dataset.tier===tr);}
  function applyFilters(){
    var s=norm(q.value).trim(),tr=ft.value,pr=fp.value,st=fs.value,vis=0;
    kpiBtns.forEach(function(b){b.setAttribute('aria-pressed',String((b.dataset.kpiTier||'')===tr));});
    rows.forEach(function(r){
      var noteVal=norm((r.querySelector('[data-field="notes"]')||{}).value);
      var hay=norm(r.dataset.search)+' '+noteVal;
      var ok=tierMatch(r,tr)&&(!pr||r.dataset.priority===pr)&&(!st||r.dataset.status===st)&&(!s||hay.indexOf(s)!==-1);
      r.style.display=ok?'':'none';
      if(ok)vis++;
    });
    if(vfNote)vfNote.style.display=tr==='verify_first'||(!tr&&vfNote.dataset.always)?'':'none';
    exportBtn.textContent=EXPORT+(vis<rows.length?' ('+vis+')':'');
    if(countEl)countEl.textContent=vis+' / '+rows.length;
    if(emptyRow)emptyRow.style.display=vis===0?'':'none';
  }
  kpiBtns.forEach(function(b){
    b.addEventListener('click',function(){
      var next=b.dataset.kpiTier||'';
      ft.value=(ft.value===next&&next!=='')?'':next;
      applyFilters();
    });
  });
  rows.forEach(function(r){
    var id=r.dataset.key;
    var st=saved[id]||{};
    var pEl=r.querySelector('[data-field="priority"]');
    var sEl=r.querySelector('[data-field="status"]');
    var nEl=r.querySelector('[data-field="notes"]');
    if(st.priority&&pEl){pEl.value=st.priority;r.dataset.priority=st.priority;}
    if(st.status&&sEl){sEl.value=st.status;r.dataset.status=st.status;}
    if(typeof st.notes==='string'&&nEl){nEl.value=st.notes;}
    if(pEl){stylePrio(pEl);pEl.addEventListener('change',function(){stylePrio(pEl);r.dataset.priority=pEl.value;saved[id]=st;saved[id].priority=pEl.value;persist();applyFilters();});}
    if(sEl){styleStatus(sEl);sEl.addEventListener('change',function(){styleStatus(sEl);r.dataset.status=sEl.value;saved[id]=st;saved[id].status=sEl.value;persist();applyFilters();});}
    if(nEl){nEl.addEventListener('input',function(){saved[id]=st;saved[id].notes=nEl.value;persist();if((q.value||'').trim())applyFilters();});}
  });
  var rankTier={A:1,B:2,C:3,unscorable:5};
  function tierRank(r){return r.dataset.verify==='1'?4:(rankTier[r.dataset.tier]||9);}
  var rankPrio={High:1,Medium:2,Low:3};
  var rankStatus={'Not Started':1,Ongoing:2,Completed:3,Closed:4};
  var sortHeaders=Array.from(document.querySelectorAll('#tracker thead th.sortable'));
  function sortBy(key,th){
    var dir=th.getAttribute('aria-sort')==='ascending'?'descending':'ascending';
    sortHeaders.forEach(function(h){h.setAttribute('aria-sort',h===th?dir:'none');});
    var mult=dir==='ascending'?1:-1;
    rows.sort(function(a,b){
      if(key==='name'){
        var an=((a.querySelector('.biz-name')||{}).textContent||'').toLowerCase();
        var bn=((b.querySelector('.biz-name')||{}).textContent||'').toLowerCase();
        return an.localeCompare(bn)*mult;
      }
      if(key==='tier')return (tierRank(a)-tierRank(b))*mult;
      if(key==='priority')return ((rankPrio[a.dataset.priority]||9)-(rankPrio[b.dataset.priority]||9))*mult;
      if(key==='status')return ((rankStatus[a.dataset.status]||9)-(rankStatus[b.dataset.status]||9))*mult;
      return 0;
    });
    rows.forEach(function(r){tbody.insertBefore(r,emptyRow);});
  }
  sortHeaders.forEach(function(th){
    th.addEventListener('click',function(){sortBy(th.dataset.sort,th);});
    th.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();sortBy(th.dataset.sort,th);}});
  });
  document.addEventListener('keydown',function(e){
    var tag=(document.activeElement&&document.activeElement.tagName)||'';
    if(e.key==='/'&&tag!=='INPUT'&&tag!=='TEXTAREA'&&tag!=='SELECT'){e.preventDefault();q.focus();q.select();}
    else if(e.key==='Escape'&&document.activeElement===q){if(q.value){q.value='';applyFilters();}else{q.blur();}}
  });
  q.addEventListener('input',applyFilters);ft.addEventListener('change',applyFilters);fp.addEventListener('change',applyFilters);fs.addEventListener('change',applyFilters);
  document.getElementById('btn-reset').addEventListener('click',function(){q.value='';ft.value='';fp.value='';fs.value='';applyFilters();});
  applyFilters();
  document.querySelectorAll('.btn-copy-mm').forEach(function(btn){
    btn.addEventListener('click',function(e){
      e.preventDefault();e.stopPropagation();
      var el=document.getElementById(btn.dataset.target||'');
      if(!el||!navigator.clipboard)return;
      var orig=btn.textContent;
      navigator.clipboard.writeText(el.textContent||'').then(function(){btn.textContent=${JSON.stringify(t("Copied", "Copiado"))};setTimeout(function(){btn.textContent=orig;},1200);}).catch(function(){});
    });
  });
  exportBtn.addEventListener('click',function(){
    var lines=[['Business ID','Client / Business','Tier','Niche Fit','Top Bottleneck','Priority','Best Contact Window','Status','Notes','Verify First','Check URL','Do Not Contact'].map(csvCell).join(',')];
    rows.forEach(function(r){
      if(r.style.display==='none')return;
      var biz=(r.querySelector('.biz-name')||{}).textContent||'';
      var tier=r.dataset.tier||'';
      var niche=(r.querySelector('.col-niche')||{}).textContent||'';
      var gap=(r.querySelector('.col-gap')||{}).textContent||'';
      var prio=(r.querySelector('[data-field="priority"]')||{}).value||'';
      var winCell=r.querySelector('.col-win');
      var win=(winCell&&winCell.dataset.csvWin)||((winCell||{}).textContent||'').replace(/\\s+/g,' ').trim();
      var status=(r.querySelector('[data-field="status"]')||{}).value||'';
      var notes=(r.querySelector('[data-field="notes"]')||{}).value||'';
      var vfLink=r.querySelector('.vf-link');
      lines.push([r.dataset.id,biz,tier,niche,gap,prio,win,status,notes,r.dataset.verify==='1'?'yes':'',vfLink?vfLink.href:'',r.dataset.optout==='1'?'yes':''].map(csvCell).join(','));
    });
    var blob=new Blob(['\\uFEFF'+lines.join('\\r\\n')],{type:'text/csv;charset=utf-8;'});
    var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=KEY+'.csv';document.body.appendChild(a);a.click();document.body.removeChild(a);setTimeout(function(){URL.revokeObjectURL(a.href);},1000);
  });
})();
</script>
</body>
</html>
`;
}
