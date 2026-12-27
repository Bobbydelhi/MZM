import type { ReportLanguage } from "../types.js";

/** Minutes from midnight. The end goes past 1440 when the business closes after midnight. */
export type OpenInterval = [start: number, end: number];

export interface WeeklyHours {
  /** Monday first. null = the source says nothing about that day; [] = closed. */
  week: Array<OpenInterval[] | null>;
  /** False when the text gives times without naming days ("09:00-18:00"). */
  daysStated: boolean;
}

const DAY = 1440;

const DAY_NAMES: string[][] = [
  ["mo", "mon", "monday", "mondays", "lu", "lun", "lunes"],
  ["tu", "tue", "tues", "tuesday", "tuesdays", "mar", "martes"],
  ["we", "wed", "weds", "wednesday", "wednesdays", "mi", "mie", "miercoles"],
  ["th", "thu", "thur", "thurs", "thursday", "thursdays", "jue", "jueves"],
  ["fr", "fri", "friday", "fridays", "vi", "vie", "viernes"],
  ["sa", "sat", "saturday", "saturdays", "sab", "sabado", "sabados"],
  ["su", "sun", "sunday", "sundays", "dom", "domingo", "domingos"],
];
const DAY_INDEX = new Map(DAY_NAMES.flatMap((names, i) => names.map((n) => [n, i] as const)));
const SPANISH_INITIALS: Record<string, string> = { j: "th", v: "fr", s: "sa", d: "su" };

type Token =
  | { t: "day"; day: number }
  | { t: "holiday" | "-" | "," | ":" | "closed" | "24h" }
  | { t: "time"; h: number; m: number; mer: "am" | "pm" | null; minutes: boolean; padded: boolean };

function normalizeHours(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[^\S\n]+/g, " ")
    .replace(/([ap]) ?\. ?m\b\.?/g, "$1m")
    .replace(/\bopen 24 hours\b|\babierto (?:las )?24 horas\b/g, " open24 ")
    .replace(/\bevery ?day\b|\bdaily\b|\btodos los dias\b/g, "mo-su")
    .replace(/\bl ?(?:-|a) ?([jvsd])\b/g, (_, d: string) => `mo-${SPANISH_INITIALS[d]}`)
    .replace(/ (?:to|through|hasta|a|al) /g, "-")
    .replace(/ (?:and|y|e) (?=\D|\d)/g, ",")
    .replace(/\b(?:de|from) /g, "");
}

/** Returns null on the first thing it does not understand, so nothing is silently skipped. */
function tokenize(rule: string): Token[] | null {
  const tokens: Token[] = [];
  const re = / |(\d{1,2})(?:[:.](\d{2}))?(?: ?(am|pm))?(?![\d:.a-z])|([a-z][a-z0-9]*)|([-,:])/y;
  while (re.lastIndex < rule.length) {
    const m = re.exec(rule);
    if (!m) return null;
    if (m[1] !== undefined) {
      tokens.push({
        t: "time",
        h: Number(m[1]),
        m: Number(m[2] ?? 0),
        mer: (m[3] as "am" | "pm" | undefined) ?? null,
        minutes: m[2] !== undefined,
        padded: m[1].length === 2 && m[1].startsWith("0"),
      });
    } else if (m[4] !== undefined) {
      const day = DAY_INDEX.get(m[4]);
      if (day !== undefined) tokens.push({ t: "day", day });
      else if (/^(ph|sh|holidays?|festivos?)$/.test(m[4])) tokens.push({ t: "holiday" });
      else if (/^(off|closed|cerrado)$/.test(m[4])) tokens.push({ t: "closed" });
      else if (m[4] === "open24") tokens.push({ t: "24h" });
      else return null;
    } else if (m[5] !== undefined) {
      tokens.push({ t: m[5] as "-" | "," | ":" });
    }
  }
  return tokens;
}

type TimeToken = Extract<Token, { t: "time" }>;

function toMinutes(time: TimeToken, mer: "am" | "pm" | null): number | null {
  if (time.m > 59) return null;
  if (!mer) return time.h <= 29 ? time.h * 60 + time.m : null;
  if (time.h < 1 || time.h > 12) return null;
  return ((time.h % 12) + (mer === "pm" ? 12 : 0)) * 60 + time.m;
}

function toInterval(from: TimeToken, to: TimeToken, uses24h: boolean): OpenInterval | null {
  // "5:00 – 9:00 PM": the shared meridiem is written once. "9:00 AM – 5:00" is not a known format.
  if (from.mer && !to.mer) return null;
  // Bare numbers are times only next to a meridiem ("9 – 11 AM").
  if (!to.mer && !(from.minutes && to.minutes)) return null;
  const inferred = !from.mer && to.mer !== null;
  const start = toMinutes(from, from.mer ?? to.mer);
  let end = toMinutes(to, to.mer);
  if (start === null || end === null || start >= DAY) return null;
  if (start === 0 && end === 0) return [0, DAY];
  if (start === end || (inferred && end < start && end !== 0)) return null;
  // Without AM/PM or any proof of 24h notation, "5:00 – 9:00" may well mean the evening.
  if (!to.mer && !uses24h && (start < 8 * 60 || end <= start)) return null;
  if (end <= start) end += DAY;
  // "9:00-6:00" would be a 21-hour day: far more likely 12h notation without AM/PM.
  const wraps = end > DAY;
  return wraps && end - start > 16 * 60 ? null : [start, end];
}

interface Segment {
  days: number[] | null;
  holidayOnly: boolean;
  intervals: OpenInterval[];
}

function parseRule(tokens: Token[], uses24h: boolean): Segment[] | null {
  const segments: Segment[] = [];
  let i = 0;
  const peek = () => tokens[i]?.t;
  while (i < tokens.length) {
    const days = new Set<number>();
    let holiday = false;
    while (peek() === "day" || peek() === "holiday") {
      const tok = tokens[i++];
      if (tok.t === "holiday") holiday = true;
      else if (tok.t === "day") {
        let last = tok.day;
        if (peek() === "-") {
          const next = tokens[i + 1];
          if (next?.t !== "day") return null;
          last = next.day;
          i += 2;
        }
        for (let d = tok.day; ; d = (d + 1) % 7) {
          days.add(d);
          if (d === last) break;
        }
      }
      if (peek() !== ",") break;
      i++;
    }
    const named = days.size > 0 || holiday;
    if (named && peek() === ":") i++;

    const intervals: OpenInterval[] = [];
    if (peek() === "closed") i++;
    else if (peek() === "24h") {
      i++;
      intervals.push([0, DAY]);
    } else {
      for (;;) {
        const [from, dash, to] = [tokens[i], tokens[i + 1], tokens[i + 2]];
        if (from?.t !== "time" || dash?.t !== "-" || to?.t !== "time") return null;
        const interval = toInterval(from, to, uses24h);
        if (!interval) return null;
        intervals.push(interval);
        i += 3;
        if (peek() !== "," || tokens[i + 1]?.t !== "time") break;
        i++;
      }
    }
    segments.push({ days: named ? [...days] : null, holidayOnly: holiday && days.size === 0, intervals });
    if (i === tokens.length) break;
    if (peek() !== ",") return null;
    i++;
    if (i === tokens.length) return null;
  }
  return segments;
}

/**
 * Read OSM `opening_hours` and Google/SerpAPI weekday lines (English and Spanish).
 * Returns null for anything seasonal, conditional, contradictory or unknown.
 */
export function parseOpeningHours(raw: string): WeeklyHours | null {
  if (raw.length > 1000) return null;
  const text = normalizeHours(raw);
  const week: WeeklyHours["week"] = Array.from({ length: 7 }, () => null);
  if (/^\s*24\/7\s*$/.test(text)) return { week: week.map(() => [[0, DAY]]), daysStated: true };

  const rules: Token[][] = [];
  for (const part of text.split(/[;\n]/)) {
    if (!part.trim()) continue;
    const tokens = tokenize(part);
    if (!tokens) return null;
    rules.push(tokens);
  }
  const uses24h = rules.flat().some((tok) => tok.t === "time" && !tok.mer && (tok.h > 12 || tok.padded || tok.h === 0));

  let daysStated = true;
  const seen = new Map<string, string>();
  for (const tokens of rules) {
    const segments = parseRule(tokens, uses24h);
    if (!segments) return null;
    const touched = new Set<number>();
    for (const seg of segments) {
      if (seg.holidayOnly) continue;
      if (!seg.days) daysStated = false;
      const days = seg.days ?? [0, 1, 2, 3, 4, 5, 6];
      for (const d of days) {
        // Within a rule a comma adds hours; a later rule replaces the day.
        if (!touched.has(d)) week[d] = [];
        touched.add(d);
        week[d]!.push(...seg.intervals);
      }
    }
    if (touched.size === 0) continue;
    // The same days given twice with different hours: a split shift or a mistake, no way to tell.
    const key = [...touched].sort().join();
    const value = JSON.stringify(segments.map((s) => s.intervals));
    if (seen.has(key) && seen.get(key) !== value) return null;
    seen.set(key, value);
  }
  for (const day of week) day?.sort((a, b) => a[0] - b[0]);
  return week.some((d) => d && d.length > 0) ? { week, daysStated } : null;
}

const DAY_LABELS: Record<ReportLanguage, string[]> = {
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  es: ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"],
};

function formatDays(days: number[], lang: ReportLanguage): string {
  const names = DAY_LABELS[lang];
  const runs: number[][] = [];
  for (const d of days) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === d - 1) run.push(d);
    else runs.push([d]);
  }
  return runs.map((r) => (r.length > 1 ? `${names[r[0]]}-${names[r[r.length - 1]]}` : names[r[0]])).join(", ");
}

const clock = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Quiet moments to call: mid-morning and mid-afternoon, away from meals for hospitality. */
const GENERAL_TARGETS: OpenInterval[] = [[600, 690], [960, 1050]];
const HOSPITALITY_TARGETS: OpenInterval[] = [[630, 705], [990, 1080]];
/** Skip the first and last half hour of a shift. */
const EDGE = 30;
const MIN_SLOT = 45;

function daySlots(open: OpenInterval[], hospitality: boolean): { slots: OpenInterval[]; pre: boolean } | null {
  const calm = open.map(([s, e]): OpenInterval => [s + EDGE, e - EDGE]);
  const clip = ([from, to]: OpenInterval, [s, e]: OpenInterval): OpenInterval => [Math.max(from, s), Math.min(to, e)];
  const longEnough = ([s, e]: OpenInterval) => e - s >= MIN_SLOT;
  const targets = hospitality ? HOSPITALITY_TARGETS : GENERAL_TARGETS;
  const slots = targets.flatMap((target) => calm.map((c) => clip(target, c)).filter(longEnough));
  if (slots.length > 0) return { slots, pre: false };

  // Outside the usual moments: any calm stretch in working hours, except meal service.
  const reachable: OpenInterval[] = hospitality ? [[540, 690], [960, 1110]] : [[540, 1200]];
  for (const range of reachable) {
    const slot = calm.map((c) => clip(range, c)).find(longEnough);
    if (slot) return { slots: [[slot[0], Math.min(slot[1], slot[0] + 90)]], pre: false };
  }

  const opening = open.map(([s]) => s).find((s) => s >= 600);
  if (opening === undefined) return null;
  const pre: OpenInterval = opening >= 1020 ? [opening - 150, opening - 45] : [opening - 90, opening - 30];
  return { slots: [pre], pre: true };
}

/** Best days and times to make contact, taken only from the hours given. */
export function contactSlotLabel(hours: WeeklyHours, hospitality: boolean, lang: ReportLanguage): string | null {
  const es = lang === "es";
  // Midweek first, then the edges of the week, then the weekend.
  for (const candidates of [[1, 2, 3], [0, 4], [5], [6]]) {
    const byTimes = new Map<string, number[]>();
    for (const d of candidates) {
      const found = daySlots(hours.week[d] ?? [], hospitality);
      if (!found) continue;
      const times = found.slots.map(([s, e]) => `${clock(s)}-${clock(e)}`).join(es ? " o " : " or ");
      const note = found.pre
        ? es ? " (pre-apertura)" : " (pre-opening)"
        : hospitality ? (es ? " (entre servicios)" : " (off-peak)") : "";
      byTimes.set(times + note, [...(byTimes.get(times + note) ?? []), d]);
    }
    const best = [...byTimes].sort((a, b) => b[1].length - a[1].length)[0];
    if (best) return `${formatDays(best[1], lang)} ${best[0]}`;
  }
  return null;
}
