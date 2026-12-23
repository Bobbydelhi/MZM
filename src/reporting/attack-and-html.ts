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
  if (!trimmed) return null;
  if (/^(tel|mailto):/i.test(trimmed)) return trimmed;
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

  const parseSnippet = (hoursRaw: string): string | null => {
    const firstRange = hoursRaw.match(/([01]?\d|2[0-3]):([0-5]\d)\s*-\s*([01]?\d|2[0-4]):([0-5]\d)/);
    if (!firstRange) return null;
    const startH = Number(firstRange[1]);
    const endH = Number(firstRange[3]);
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
  const noWeb = web?.status === "not_found" || web?.signals?.has_own_domain === false;
  const hasWhatsapp = Boolean(biz?.whatsapp_url || web?.signals?.has_whatsapp);
  const rating = typeof rep?.signals?.google_rating === "number" ? rep.signals.google_rating : biz?.rating_raw ?? null;
  const reviews = typeof rep?.signals?.google_review_count === "number" ? rep.signals.google_review_count : biz?.review_count_raw ?? null;

  if (lang === "es") {
    if (isParked) return `Su dominio (${biz?.website_url ?? "web"}) carga una página aparcada o en construcción.`;
    if (noWeb) return `No consta web propia activa en la ficha pública auditada (${rec.primary_category}).`;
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
  if (noWeb) return `No active own website found on the audited public listing (${rec.primary_category}).`;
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

  const nicheBadge = params.nicheProfile.niche
    ? `${escapeHtml(params.nicheProfile.niche)} · ${escapeHtml(params.nicheProfile.niche_type)}`
    : escapeHtml(t("general", "general"));

  const dimRows = params.moduleAverages
    .map((m) => {
      const width = m.avg !== null ? Math.max(0, Math.min(100, m.avg)) : 0;
      return `<div class="dim-row">
        <div class="dim-label">${escapeHtml(m.label)}</div>
        <div class="dim-bar-wrap"><div class="dim-bar" style="width:${width}%"></div></div>
        <div class="dim-score">${m.avg !== null ? `${m.avg}/100` : "—"} <span class="muted">(${m.evaluated}${m.unavailable > 0 ? `, ${m.unavailable} n/a` : ""})</span></div>
        <div class="dim-gap">${escapeHtml(m.topGap)}</div>
      </div>`;
    })
    .join("\n");

  const tableRows = params.opportunities.records
    .map((r) => {
      const b = bizById.get(r.business_id);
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
        r.priority_tier === "A" ? "tier-a" : r.priority_tier === "B" ? "tier-b" : r.priority_tier === "C" ? "tier-c" : "tier-u";
      const angle = r.outreach_angle ?? "";
      return `<tr data-tier="${escapeHtml(r.priority_tier)}" data-search="${escapeHtml(`${r.name} ${r.primary_category} ${r.primary_bottleneck} ${r.primary_service_name ?? ""} ${angle}`.toLowerCase())}">
        <td><span class="badge ${tierClass}">${escapeHtml(r.priority_tier)}</span></td>
        <td class="num">${r.opportunity_score ?? "—"}</td>
        <td><strong>${escapeHtml(r.name)}</strong><div class="muted">${escapeHtml(r.primary_category)}</div></td>
        <td>${escapeHtml(r.primary_service_name ?? "—")}</td>
        <td>${escapeHtml(r.primary_bottleneck)}</td>
        <td>${escapeHtml(r.quick_win)}</td>
        <td class="links">${links || "—"}</td>
      </tr>`;
    })
    .join("\n");

  const playbookCards = params.playbooks
    .map((p, idx) => {
      const winClass = p.contact_window.verified ? "win-ok" : "win-heur";
      const winBadge = p.contact_window.verified
        ? t("Verified mzm-02", "Verificado mzm-02")
        : t("Heuristic (unverified)", "Heurística (no verificada)");
      return `<article class="playbook">
        <header class="pb-head">
          <div>
            <span class="badge ${p.tier === "A" ? "tier-a" : "tier-b"}">Tier ${escapeHtml(p.tier)}</span>
            <strong>${escapeHtml(p.name)}</strong>
            <span class="muted">· ${escapeHtml(p.category)} · ${p.score ?? "—"}/100</span>
          </div>
          <span class="badge ${winClass}">${escapeHtml(winBadge)}</span>
        </header>
        <div class="flow-grid">
          <div class="flow-step">
            <div class="step-k">${escapeHtml(t("1. Diagnosis", "1. Diagnóstico"))}</div>
            <p><strong>${escapeHtml(t("Sells:", "Vende:"))}</strong> ${escapeHtml(p.diagnosis_sell)}</p>
            <p><strong>${escapeHtml(t("Bottleneck:", "Cuello de botella:"))}</strong> ${escapeHtml(p.diagnosis_bottleneck)}</p>
            <p><strong>${escapeHtml(t("Offer:", "Oferta:"))}</strong> ${escapeHtml(p.diagnosis_offer)}</p>
          </div>
          <div class="flow-arrow" aria-hidden="true">→</div>
          <div class="flow-step">
            <div class="step-k">${escapeHtml(t("2. Attack sequence", "2. Secuencia de ataque"))}</div>
            <p><strong>${escapeHtml(t("Opener:", "Apertura:"))}</strong> ${escapeHtml(p.opener)}</p>
            <p><strong>${escapeHtml(t("Hook:", "Gancho real:"))}</strong> ${escapeHtml(p.hook)}</p>
            <p><strong>${escapeHtml(t("Objection:", "Objeción:"))}</strong> ${escapeHtml(p.objection)}</p>
            <p><strong>CTA:</strong> ${escapeHtml(p.cta)}</p>
          </div>
          <div class="flow-arrow" aria-hidden="true">→</div>
          <div class="flow-step">
            <div class="step-k">${escapeHtml(t("3. Optimal window", "3. Ventana óptima"))}</div>
            <p><strong>${escapeHtml(p.contact_window.label)}</strong></p>
            <p class="muted">${escapeHtml(p.contact_window.source_note)}</p>
          </div>
        </div>
        <details class="mermaid-box">
          <summary>${escapeHtml(t("Mermaid source (copy/paste)", "Código Mermaid (copiar/pegar)"))}</summary>
          <pre class="mermaid" id="mm-${idx}">${escapeHtml(p.mermaid)}</pre>
        </details>
      </article>`;
    })
    .join("\n");

  const htmlLang = lang === "es" ? "es" : "en";
  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>MZM Report — ${escapeHtml(params.zoneQuery)}</title>
<style>
:root{--bg:#f8fafc;--card:#ffffff;--ink:#0f172a;--muted:#475569;--line:#e2e8f0;--accent:#2563eb;--ta:#0f766e;--ta-bg:#ccfbf1;--tb:#92400e;--tb-bg:#fef3c7;--tc:#334155;--tc-bg:#e2e8f0;--tu:#64748b;--tu-bg:#f1f5f9;--ok:#166534;--ok-bg:#dcfce7;--heur:#9a3412;--heur-bg:#ffedd5}
@media(prefers-color-scheme:dark){:root{--bg:#0b1120;--card:#111827;--ink:#f1f5f9;--muted:#94a3b8;--line:#1e293b;--accent:#60a5fa;--ta:#5eead4;--ta-bg:#134e4a;--tb:#fcd34d;--tb-bg:#78350f;--tc:#cbd5e1;--tc-bg:#334155;--tu:#94a3b8;--tu-bg:#1e293b;--ok:#86efac;--ok-bg:#14532d;--heur:#fdba74;--heur-bg:#7c2d12}}
*{box-sizing:border-box}
body{margin:0;padding:24px;font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink)}
main{max-width:1180px;margin:0 auto;display:grid;gap:20px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px}
header.top{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;align-items:flex-start}
h1{margin:0;font-size:22px;letter-spacing:-.02em}
h2{margin:0 0 12px;font-size:16px}
.meta{color:var(--muted);font-size:13px;margin-top:4px}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap}
.badge-niche{background:var(--accent);color:#fff}
.tier-a{background:var(--ta-bg);color:var(--ta)}.tier-b{background:var(--tb-bg);color:var(--tb)}.tier-c{background:var(--tc-bg);color:var(--tc)}.tier-u{background:var(--tu-bg);color:var(--tu)}
.win-ok{background:var(--ok-bg);color:var(--ok)}.win-heur{background:var(--heur-bg);color:var(--heur)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px}
.kpi{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px}
.kpi .v{font-size:22px;font-weight:700}.kpi .k{color:var(--muted);font-size:12px}
.dim-row{display:grid;grid-template-columns:190px 1fr 120px 1.2fr;gap:10px;align-items:center;padding:6px 0;border-bottom:1px solid var(--line)}
.dim-row:last-child{border-bottom:0}
.dim-bar-wrap{height:8px;background:var(--line);border-radius:99px;overflow:hidden}
.dim-bar{height:100%;background:var(--accent)}
.dim-score{font-weight:600;font-size:13px}.dim-gap{font-size:12px;color:var(--muted)}
.controls{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}
.controls input,.controls select{padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit}
.controls input{flex:1;min-width:200px}
.tbl-wrap{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{padding:8px 10px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600}.num{text-align:right;font-variant-numeric:tabular-nums}
.links a{color:var(--accent);text-decoration:none;margin-right:6px;font-weight:600}
.muted{color:var(--muted);font-size:12px}
.playbook{border:1px solid var(--line);border-radius:10px;padding:14px;margin-bottom:12px;background:var(--bg)}
.pb-head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;align-items:center;margin-bottom:10px}
.flow-grid{display:grid;grid-template-columns:1fr auto 1.4fr auto 0.9fr;gap:10px;align-items:stretch}
.flow-step{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px}
.flow-step p{margin:4px 0;font-size:12.5px}
.step-k{font-weight:700;font-size:12px;color:var(--accent);text-transform:uppercase;letter-spacing:.03em;margin-bottom:6px}
.flow-arrow{display:flex;align-items:center;font-weight:700;color:var(--muted);font-size:18px}
.mermaid-box{margin-top:10px}
.mermaid-box summary{cursor:pointer;color:var(--muted);font-size:12px}
pre.mermaid{margin:8px 0 0;padding:10px;border-radius:8px;background:var(--card);border:1px solid var(--line);overflow-x:auto;font-size:12px;line-height:1.4}
@media(max-width:860px){.dim-row{grid-template-columns:1fr}.flow-grid{grid-template-columns:1fr}.flow-arrow{transform:rotate(90deg);justify-content:center}}
</style>
</head>
<body>
<main>
  <section class="card">
    <header class="top">
      <div>
        <h1>MZM — ${escapeHtml(params.zoneQuery)}</h1>
        <div class="meta">${escapeHtml(params.zoneId)} · ${escapeHtml(params.countryCode)}/${escapeHtml(params.locale)} · ${escapeHtml(params.date)} · ${escapeHtml(params.runMode)} · ${escapeHtml(t("Sources:", "Fuentes:"))} ${escapeHtml(params.sources.join(", ") || "tier3")}</div>
      </div>
      <span class="badge badge-niche">${nicheBadge}</span>
    </header>
  </section>

  <section class="kpis">
    <div class="kpi"><div class="v">${params.dedupedCount}</div><div class="k">${escapeHtml(t("Unique businesses", "Negocios únicos"))} (${params.rawCount}→${params.dedupedCount}→${params.discardedCount})</div></div>
    <div class="kpi"><div class="v">${params.opportunities.summary.tier_a}</div><div class="k">Tier A</div></div>
    <div class="kpi"><div class="v">${params.opportunities.summary.tier_b}</div><div class="k">Tier B</div></div>
    <div class="kpi"><div class="v">${params.opportunities.summary.tier_c}</div><div class="k">Tier C</div></div>
    <div class="kpi"><div class="v">${params.opportunities.summary.unscorable}</div><div class="k">${escapeHtml(t("Unscorable", "Sin score"))}</div></div>
    <div class="kpi"><div class="v">${params.coveragePct !== undefined ? `${params.coveragePct}%` : "N/A"}</div><div class="k">${escapeHtml(t("Grid coverage", "Cobertura"))}</div></div>
  </section>

  <section class="card">
    <h2>${escapeHtml(t("Digital Health Overview", "Panorama digital"))}</h2>
    ${dimRows}
  </section>

  <section class="card">
    <h2>${escapeHtml(t("Commercial Attack Playbooks", "Playbooks de ataque comercial"))}</h2>
    ${playbookCards || `<p class="muted">${escapeHtml(t("No scorable prospects available for playbooks.", "No hay prospectos evaluables para playbooks."))}</p>`}
  </section>

  <section class="card">
    <h2>${escapeHtml(t("All Prospects", "Todos los prospectos"))}</h2>
    <div class="controls">
      <input id="q" type="search" placeholder="${escapeHtml(t("Filter by name, category, service…", "Filtrar por nombre, rubro, servicio…"))}">
      <select id="tier">
        <option value="">${escapeHtml(t("All tiers", "Todos los tiers"))}</option>
        <option value="A">Tier A</option>
        <option value="B">Tier B</option>
        <option value="C">Tier C</option>
        <option value="unscorable">${escapeHtml(t("Unscorable", "Sin score"))}</option>
      </select>
    </div>
    <div class="tbl-wrap">
      <table id="tbl">
        <thead><tr>
          <th>Tier</th><th class="num">${escapeHtml(t("Score", "Score"))}</th>
          <th>${escapeHtml(t("Business", "Negocio"))}</th>
          <th>${escapeHtml(t("Offer / Service #1", "Oferta / Servicio #1"))}</th>
          <th>${escapeHtml(t("Bottleneck", "Cuello de botella"))}</th>
          <th>Quick win</th>
          <th>${escapeHtml(t("Links", "Enlaces"))}</th>
        </tr></thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>
  </section>

  <section class="card muted">
    <strong>${escapeHtml(t("Data quality & honesty rules:", "Calidad de datos:"))}</strong>
    ${escapeHtml(t("Records marked blocked/unavailable/error carry score: null and never penalize a business. Contact windows marked Heuristic (unverified) are NOT verified GBP hours.", "Los registros blocked/unavailable/error llevan score: null y no penalizan. Las ventanas marcadas como Heurística (no verificada) NO son horarios GBP verificados."))}
    ${params.paidSaturationPct !== null && params.paidSaturationPct !== undefined ? ` · ${escapeHtml(t("Paid saturation:", "Saturación publicitaria:"))} ${escapeHtml(String(params.paidSaturationPct))}%` : ""}
    ${params.pendingModules.length > 0 ? ` · ${escapeHtml(t("Pending modules:", "Módulos pendientes:"))} ${escapeHtml(params.pendingModules.join(", "))}` : ""}
  </section>
</main>
<script>
(function(){
  var q=document.getElementById('q'),t=document.getElementById('tier'),rows=Array.from(document.querySelectorAll('#tbl tbody tr'));
  function apply(){
    var s=(q.value||'').toLowerCase().trim(),tr=t.value;
    rows.forEach(function(r){
      var okTier=!tr||r.dataset.tier===tr;
      var okText=!s||(r.dataset.search||'').indexOf(s)!==-1;
      r.style.display=okTier&&okText?'':'none';
    });
  }
  q.addEventListener('input',apply);t.addEventListener('change',apply);
})();
</script>
</body>
</html>
`;
}
