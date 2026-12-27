import { WEBSITE_ABSENCE_HOOKS, websiteAbsence } from "../intelligence/website-absence.js";
import type { NicheProfile } from "../niche.js";
import type {
  AuditRecord,
  BusinessBase,
  ContactWindow,
  OpportunitiesEnvelope,
  OpportunityRecord,
  ReportLanguage,
  RunMode,
} from "../types.js";
import { SERVICE_NAMES_BY_LANG } from "../types.js";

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

function extractRawHours(
  biz: BusinessBase | undefined,
  gbp: AuditRecord | undefined
): string | null {
  const gbpHours = gbp?.signals?.opening_hours;
  const bizHours = biz?.opening_hours;
  const candidates = [gbpHours, bizHours];
  for (const h of candidates) {
    if (!h) continue;
    if (typeof h === "string" && h.trim()) return h.trim();
    if (typeof h === "object" && !Array.isArray(h)) {
      const obj = h as Record<string, unknown>;
      if (typeof obj.raw === "string" && obj.raw.trim()) return obj.raw.trim();
      if (Array.isArray(obj.weekdayDescriptions) && obj.weekdayDescriptions.length > 0) {
        return obj.weekdayDescriptions.map(String).join("; ");
      }
    }
  }
  return null;
}

function isHospitalityCategory(cat: string): boolean {
  return /restaur|cafe|coffee|bar|pub|tabern|hotel|gastro|bakery|panad/.test(
    cat.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  );
}

/**
 * Derive optimal outreach window from mzm-02 opening_hours.
 * Marks verified=true ONLY when mzm-02 status==='ok' and hours are actually parsed.
 */
export function deriveContactWindow(
  biz: BusinessBase | undefined,
  gbp: AuditRecord | undefined,
  lang: ReportLanguage
): ContactWindow {
  const raw = extractRawHours(biz, gbp);
  const category = biz?.primary_category ?? "general";
  const hosp = isHospitalityCategory(category);
  const gbpOk = gbp?.status === "ok";
  const gbpPartial = gbp?.status === "partial";

  const to24h = (hourStr: string, mer?: string): number => {
    let h = Number(hourStr);
    if (!mer) return h;
    const m = mer.toUpperCase();
    if (m === "AM") return h === 12 ? 0 : h;
    if (m === "PM") return h === 12 ? 12 : h + 12;
    return h;
  };

  const parseSnippet = (hoursRaw: string): string | null => {
    const firstRange = hoursRaw.match(
      /([01]?\d|2[0-3]):([0-5]\d)\s*(AM|PM)?\s*[-–—]\s*([01]?\d|2[0-4]):([0-5]\d)\s*(AM|PM)?/i
    );
    if (!firstRange) return null;
    const startH = to24h(firstRange[1], firstRange[3]);
    const endH = to24h(firstRange[4], firstRange[6]);
    if (hosp) {
      if (startH >= 18) {
        return lang === "es" ? "Mié-Vie 16:30-18:15 (pre-apertura)" : "Wed-Fri 16:30-18:15 (pre-opening)";
      }
      if (startH <= 11 && endH >= 16) {
        return lang === "es" ? "Mar-Jue 10:30-11:45 o 16:30-18:00 (entre servicios)" : "Tue-Thu 10:30-11:45 or 16:30-18:00 (off-peak)";
      }
      if (startH >= 12 && startH <= 14) {
        return lang === "es" ? "Mar-Jue 11:00-12:30 (pre-servicio)" : "Tue-Thu 11:00-12:30 (pre-service)";
      }
    }
    if (startH <= 10 && endH >= 17) {
      return lang === "es" ? "Mar-Jue 10:00-11:30 o 16:00-17:30" : "Tue-Thu 10:00-11:30 or 16:00-17:30";
    }
    return lang === "es"
      ? `Mar-Jue dentro de ${firstRange[0]} (evitar primera/última hora)`
      : `Tue-Thu within ${firstRange[0]} (avoid opening/closing rush)`;
  };

  if (raw && gbpOk) {
    const derived = parseSnippet(raw);
    if (derived) {
      return {
        label: derived,
        verified: true,
        source_note:
          lang === "es"
            ? `Verificado desde mzm-02 (GBP): ${raw}`
            : `Verified from mzm-02 (GBP): ${raw}`,
        hours_raw: raw,
      };
    }
  }

  if (raw && gbpPartial) {
    const derived = parseSnippet(raw) ?? (hosp
      ? (lang === "es" ? "Mar-Jue 10:30-12:00 / 16:30-18:00" : "Tue-Thu 10:30-12:00 / 16:30-18:00")
      : (lang === "es" ? "Mar-Jue 10:00-12:00 / 16:00-17:30" : "Tue-Thu 10:00-12:00 / 16:00-17:30"));
    return {
      label: derived,
      verified: false,
      source_note:
        lang === "es"
          ? `Heurística general (no verificada en GBP — mzm-02 partial; horario OSM: ${raw})`
          : `General heuristic (unverified in GBP — mzm-02 partial; OSM hours: ${raw})`,
      hours_raw: raw,
    };
  }

  const fallbackWindow = hosp
    ? (lang === "es" ? "Mar-Jue 10:30-12:00 o 16:30-18:00" : "Tue-Thu 10:30-12:00 or 16:30-18:00")
    : (lang === "es" ? "Mar-Jue 10:00-12:00 o 16:00-17:30" : "Tue-Thu 10:00-12:00 or 16:00-17:30");

  return {
    label: fallbackWindow,
    verified: false,
    source_note:
      lang === "es"
        ? `Heurística general (no verificada — mzm-02 ${gbp?.status ?? "unavailable"} sin horarios)`
        : `General heuristic (unverified — mzm-02 ${gbp?.status ?? "unavailable"} without opening hours)`,
    hours_raw: null,
  };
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

export function selectPlaybookTargets(records: OpportunityRecord[], max = 6): OpportunityRecord[] {
  const tierA = records.filter((r) => r.priority_tier === "A");
  if (tierA.length > 0) return tierA.slice(0, max);
  const tierB = records.filter((r) => r.priority_tier === "B");
  if (tierB.length > 0) return tierB.slice(0, max);
  return records.filter((r) => r.priority_tier !== "unscorable").slice(0, max);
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
  sources: string[];
  opportunities: OpportunitiesEnvelope;
  businesses: BusinessBase[];
  moduleAverages: Array<{ label: string; evaluated: number; unavailable: number; avg: number | null; topGap: string }>;
  playbooks: ProspectAttackPlan[];
  pendingModules: string[];
  paidSaturationPct?: number | null;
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

  const defaultPriority = (tier: string): "High" | "Medium" | "Low" => {
    if (tier === "A") return "High";
    if (tier === "B") return "Medium";
    return "Low";
  };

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

  const tableRows = params.opportunities.records
    .map((r) => {
      const b = bizById.get(r.business_id);
      const pb = playbookById.get(r.business_id);
      const webHref = sanitizeHref(b?.website_url);
      const waHref = sanitizeHref(b?.whatsapp_url);
      const phoneHref = b?.phone_e164 ? sanitizeHref(`tel:${b.phone_e164}`) : null;
      const links = [
        webHref ? `<a href="${escapeHtml(webHref)}" target="_blank" rel="noopener noreferrer">Web</a>` : "",
        waHref ? `<a href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer">WA</a>` : "",
        phoneHref ? `<a href="${escapeHtml(phoneHref)}">${escapeHtml(t("Call", "Tel"))}</a>` : "",
      ]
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

      const prio = defaultPriority(r.priority_tier);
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

      const vfHref = sanitizeHref(r.verify_first?.check_url);
      const vfHtml = r.verify_first
        ? `<div class="vf"><span class="pill pill-v">${verifyFirstLabel}</span>${vfHref ? ` <a class="vf-link" href="${escapeHtml(vfHref)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(`${t("Check on Google", "Comprobar en Google")}: ${r.name}`)}">${escapeHtml(t("Check on Google", "Comprobar en Google"))}</a>` : ""}</div>`
        : "";

      const bid = escapeHtml(r.business_id);
      const searchText = escapeHtml(
        `${r.name} ${r.primary_category} ${r.primary_service_name ?? ""} ${r.primary_bottleneck} ${r.quick_win} ${r.outreach_angle ?? ""}`.toLowerCase()
      );

      return `<tr data-id="${bid}" data-tier="${escapeHtml(r.priority_tier)}" data-priority="${prio}" data-status="Not Started"${r.verify_first ? ' data-verify="1"' : ""} data-search="${searchText}">
        <td class="col-biz">
          <div class="biz-name">${escapeHtml(r.name)}</div>
          <div class="biz-meta">${escapeHtml(r.primary_category)} · ${r.opportunity_score !== null ? `${r.opportunity_score}/100` : "n/a"}${links ? ` · <span class="links">${links}</span>` : ""}</div>${vfHtml}
        </td>
        <td class="col-tier"><span class="pill ${tierClass}">${escapeHtml(r.priority_tier === "unscorable" ? "—" : r.priority_tier)}</span></td>
        <td class="col-niche">${escapeHtml(r.primary_service_name ?? "—")}</td>
        <td class="col-gap">${escapeHtml(r.primary_bottleneck)}</td>
        <td class="col-prio">
          <select class="pill-sel ${prioClass}" data-field="priority" aria-label="Priority for ${escapeHtml(r.name)}">
            <option value="High"${prio === "High" ? " selected" : ""}>${escapeHtml(t("High", "Alta"))}</option>
            <option value="Medium"${prio === "Medium" ? " selected" : ""}>${escapeHtml(t("Medium", "Media"))}</option>
            <option value="Low"${prio === "Low" ? " selected" : ""}>${escapeHtml(t("Low", "Baja"))}</option>
          </select>
        </td>
        <td class="col-win" data-csv-win="${escapeHtml(cwCsv)}">${cwHtml}</td>
        <td class="col-status">
          <select class="pill-sel sel-not-started" data-field="status" aria-label="Status for ${escapeHtml(r.name)}">
            <option value="Not Started" selected>${escapeHtml(t("Not Started", "Sin iniciar"))}</option>
            <option value="Ongoing">${escapeHtml(t("Ongoing", "En curso"))}</option>
            <option value="Completed">${escapeHtml(t("Completed", "Completado"))}</option>
            <option value="Closed">${escapeHtml(t("Closed", "Cerrado"))}</option>
          </select>
        </td>
        <td class="col-notes">
          <input type="text" class="note-in" data-field="notes" placeholder="${escapeHtml(t("Add note...", "Añadir nota..."))}" value="">
        </td>
      </tr>`;
    })
    .join("\n");

  const playbookRows = params.playbooks
    .map((p, idx) => {
      const winClass = p.contact_window.verified ? "cw-ok" : "cw-heur";
      const winText = p.contact_window.verified
        ? t("Verified mzm-02", "Verificado mzm-02")
        : t("Heuristic (unverified)", "Heurística (no verificada)");
      return `<div class="pb-card">
        <div class="pb-head">
          <div><span class="pill ${p.tier === "A" ? "pill-a" : "pill-b"}">Tier ${escapeHtml(p.tier)}</span> <strong>${escapeHtml(p.name)}</strong> <span class="muted">(${escapeHtml(p.category)} · ${p.score ?? "—"}/100)</span></div>
          <span class="${winClass}">${escapeHtml(winText)}</span>
        </div>
        <div class="pb-grid">
          <div><strong>${escapeHtml(t("Opener:", "Apertura:"))}</strong> ${escapeHtml(p.opener)}</div>
          <div><strong>${escapeHtml(t("Hook:", "Gancho:"))}</strong> ${escapeHtml(p.hook)}</div>
          <div><strong>${escapeHtml(t("Objection:", "Objeción:"))}</strong> ${escapeHtml(p.objection)}</div>
          <div><strong>${escapeHtml(t("Window:", "Ventana:"))}</strong> ${escapeHtml(p.contact_window.label)} <span class="muted">— ${escapeHtml(p.contact_window.source_note)}</span></div>
        </div>
        <details class="mm-wrap">
          <summary>${escapeHtml(t("Mermaid outreach diagram", "Diagrama Mermaid"))} <button type="button" class="btn-sm btn-copy-mm" data-target="mm-${idx}">${escapeHtml(t("Copy Mermaid", "Copiar Mermaid"))}</button></summary>
          <pre class="mermaid" id="mm-${idx}">${escapeHtml(p.mermaid)}</pre>
        </details>
      </div>`;
    })
    .join("\n");

  const totalRows = params.opportunities.records.length;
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
body{margin:0;background:var(--bg);color:var(--ink);font:12.5px/1.35 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;overflow-x:hidden}
.titlebar{background:var(--bar-bg);color:var(--bar-ink);padding:12px 18px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;border-bottom:2px solid #020617}
.titlebar h1{margin:0;font-size:16px;font-weight:700;letter-spacing:-.01em}
.titlebar .meta{font-size:12px;color:#cbd5e1;margin-top:2px;word-break:break-word}
.tag{background:#334155;color:#f8fafc;padding:3px 8px;font-size:11px;font-weight:600;border-radius:3px;border:1px solid #475569}
.wrap{max-width:1440px;margin:0 auto;padding:12px 14px;display:grid;gap:12px}
.kpi-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:1px;background:var(--grid);border:1px solid var(--grid)}
.kpi{padding:8px 10px;background:var(--surface)}
.kpi-btn{border:0;text-align:left;font:inherit;color:inherit;cursor:pointer;display:block;width:100%}
.kpi-btn:hover,.kpi-btn:focus-visible{background:#eff6ff;outline:2px solid var(--accent);outline-offset:-2px}
.kpi-btn[aria-pressed="true"]{background:#eff6ff;box-shadow:inset 0 -3px 0 var(--accent)}
.kpi .v{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums}.kpi .k{font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.03em}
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
.tbl-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;max-height:68vh;overflow-y:auto}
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
.num{text-align:right;font-variant-numeric:tabular-nums}
.biz-name{font-weight:700;color:var(--ink)}.biz-meta{font-size:11px;color:var(--muted);margin-top:2px}
.links a{color:var(--accent);text-decoration:none;font-weight:600}.links a:hover{text-decoration:underline}
.muted{color:var(--muted);font-size:11px}
.col-biz{min-width:190px}.col-tier{text-align:center;width:54px}.col-prio{width:108px}.col-status{width:128px}.col-win{min-width:155px}.col-notes{min-width:170px}.col-gap{min-width:190px}.col-niche{min-width:160px}
.pill{display:inline-block;padding:2px 7px;border-radius:3px;font-size:11px;font-weight:700;border:1px solid transparent}
.pill-a{background:#dcfce7;color:#14532d;border-color:#86efac}
.pill-b{background:#fef3c7;color:#78350f;border-color:#fcd34d}
.pill-c{background:#e2e8f0;color:#334155;border-color:#cbd5e1}
.pill-u{background:#f1f5f9;color:#64748b;border-color:#cbd5e1}
.pill-v{background:#e0e7ff;color:#312e81;border-color:#a5b4fc}
.vf{margin-top:4px;white-space:nowrap}.vf-link{color:var(--accent);font-size:11.5px;font-weight:600}
.vf-note{padding:8px 10px;border-bottom:1px solid var(--grid);background:#eef2ff;color:#312e81}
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
  .toolbar input,.toolbar select,.btn,.btn-sec{flex:1 1 130px}
}
@media print{
  body{background:#ffffff;font-size:10.5px}
  .toolbar,.btn,.btn-sec,.btn-sm{display:none!important}
  .tbl-scroll{max-height:none!important;overflow:visible!important}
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
  <div>
    <h1>MZM Client Tracker — ${escapeHtml(params.zoneQuery)}</h1>
    <div class="meta">${escapeHtml(params.zoneId)} · ${escapeHtml(params.countryCode)}/${escapeHtml(params.locale)} · ${escapeHtml(params.date)} · ${escapeHtml(params.runMode)} · ${escapeHtml(t("Sources:", "Fuentes:"))} ${escapeHtml(params.sources.join(", ") || "tier3")}</div>
  </div>
  <span class="tag">${nicheLabel}</span>
</header>

<main class="wrap">
  <section class="kpi-strip">
    <button type="button" class="kpi kpi-btn" data-kpi-tier="" aria-pressed="true"><div class="v">${params.dedupedCount}</div><div class="k">${escapeHtml(t("Unique Leads", "Negocios"))} (${params.rawCount}→${params.dedupedCount}→${params.discardedCount})</div></button>
    <button type="button" class="kpi kpi-btn" data-kpi-tier="A" aria-pressed="false"><div class="v">${params.opportunities.summary.tier_a}</div><div class="k">Tier A</div></button>
    <button type="button" class="kpi kpi-btn" data-kpi-tier="B" aria-pressed="false"><div class="v">${params.opportunities.summary.tier_b}</div><div class="k">Tier B</div></button>
    <button type="button" class="kpi kpi-btn" data-kpi-tier="C" aria-pressed="false"><div class="v">${params.opportunities.summary.tier_c}</div><div class="k">Tier C</div></button>
    <button type="button" class="kpi kpi-btn" data-kpi-tier="unscorable" aria-pressed="false"><div class="v">${params.opportunities.summary.unscorable}</div><div class="k">${escapeHtml(t("Unscorable", "Sin score"))}</div></button>${verifyFirst.length > 0 ? `
    <button type="button" class="kpi kpi-btn" data-kpi-tier="verify_first" aria-pressed="false"><div class="v">${verifyFirst.length}</div><div class="k">${verifyFirstLabel}</div></button>` : ""}
    <div class="kpi"><div class="v">${params.coveragePct !== undefined ? `${params.coveragePct}%` : "N/A"}</div><div class="k">${escapeHtml(t("Coverage", "Cobertura"))}</div></div>
  </section>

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
    ${verifyFirst.length > 0 ? `<div class="vf-note" id="vf-note" style="display:none"><strong>${verifyFirstLabel}:</strong> ${escapeHtml(verifyFirst[0].verify_first?.next_step)}</div>` : ""}
    <div class="tbl-scroll">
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
          <tr id="empty-row" class="empty-row" style="display:none"><td colspan="8">${escapeHtml(t("No matching leads. Adjust or reset filters.", "Sin resultados. Ajusta o limpia los filtros."))}</td></tr>
        </tbody>
      </table>
    </div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>${escapeHtml(t("Outreach Playbooks & Mermaid Diagrams", "Playbooks y Diagramas Mermaid"))}</h2></div>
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
  function persist(){try{localStorage.setItem(KEY,JSON.stringify(saved));}catch(e){}}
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
    if(vfNote)vfNote.style.display=tr==='verify_first'?'':'none';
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
    var id=r.dataset.id||'';
    var st=saved[id]||{};
    var pEl=r.querySelector('[data-field="priority"]');
    var sEl=r.querySelector('[data-field="status"]');
    var nEl=r.querySelector('[data-field="notes"]');
    if(st.priority&&pEl){pEl.value=st.priority;r.dataset.priority=st.priority;}
    if(st.status&&sEl){sEl.value=st.status;r.dataset.status=st.status;}
    if(typeof st.notes==='string'&&nEl){nEl.value=st.notes;}
    if(pEl){stylePrio(pEl);pEl.addEventListener('change',function(){stylePrio(pEl);r.dataset.priority=pEl.value;saved[id]=saved[id]||{};saved[id].priority=pEl.value;persist();applyFilters();});}
    if(sEl){styleStatus(sEl);sEl.addEventListener('change',function(){styleStatus(sEl);r.dataset.status=sEl.value;saved[id]=saved[id]||{};saved[id].status=sEl.value;persist();applyFilters();});}
    if(nEl){nEl.addEventListener('input',function(){saved[id]=saved[id]||{};saved[id].notes=nEl.value;persist();if((q.value||'').trim())applyFilters();});}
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
      navigator.clipboard.writeText(el.textContent||'').then(function(){btn.textContent='Copied';setTimeout(function(){btn.textContent=orig;},1200);}).catch(function(){});
    });
  });
  document.getElementById('btn-export').addEventListener('click',function(){
    var lines=[['Business ID','Client / Business','Tier','Niche Fit','Top Bottleneck','Priority','Best Contact Window','Status','Notes','Verify First','Check URL'].map(csvCell).join(',')];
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
      lines.push([r.dataset.id,biz,tier,niche,gap,prio,win,status,notes,r.dataset.verify==='1'?'yes':'',vfLink?vfLink.href:''].map(csvCell).join(','));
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
