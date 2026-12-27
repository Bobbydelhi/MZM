import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseOpeningHours } from "../src/reporting/opening-hours.js";
import { deriveContactWindow } from "../src/reporting/attack-and-html.js";
import { auditRecord, business } from "./support.js";

const windowFor = (
  hours: unknown,
  category = "dentist",
  status: "ok" | "partial" = "ok",
  lang: "en" | "es" = "en"
) =>
  deriveContactWindow(
    business({ primary_category: category }),
    auditRecord({ status, signals: { opening_hours: hours } }),
    lang
  );

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Read a label back into days and minute ranges, so tests check meaning and not only wording. */
function readLabel(label: string): { days: number[]; slots: Array<[number, number]>; pre: boolean } {
  const days: number[] = [];
  for (const part of label.split(/ (?=\d)/)[0].split(", ")) {
    const [a, b = a] = part.split("-").map((d) => DAYS.indexOf(d));
    assert.ok(a >= 0 && b >= a, `unreadable days in "${label}"`);
    for (let d = a; d <= b; d++) days.push(d);
  }
  const slots = [...label.matchAll(/(\d\d):(\d\d)-(\d\d):(\d\d)/g)].map(
    (m): [number, number] => [Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])]
  );
  assert.ok(slots.length > 0, `no slot in "${label}"`);
  return { days, slots, pre: label.includes("(pre-opening)") };
}

function assertReachable(hours: string, category: string) {
  const win = windowFor({ raw: hours }, category);
  assert.equal(win.verified, true, `${hours} should be readable`);
  const week = parseOpeningHours(hours)!.week;
  const { days, slots, pre } = readLabel(win.label);
  for (const d of days) {
    const open = week[d] ?? [];
    for (const [from, to] of slots) {
      const inside = open.some(([s, e]) => from >= s && to <= e);
      const before = pre && open.some(([s]) => to <= s && s - to <= 60);
      assert.ok(inside || before, `"${win.label}" is outside "${hours}" on ${DAYS[d]}`);
    }
  }
  return win.label;
}

describe("contact window from opening hours", () => {
  it("reads 24h, 12h and Google-formatted hours alike", () => {
    const expected = windowFor({ raw: "Mo-Fr 09:00-18:00" });
    assert.equal(expected.label, "Tue-Thu 10:00-11:30 or 16:00-17:30");
    assert.equal(expected.verified, true);
    const google = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map(
      // Google separates with narrow and thin no-break spaces
      (d) => `${d}: 9:00\u202fAM\u2009–\u20096:00\u202fPM`
    );
    for (const hours of [
      { raw: "Mo-Fr 9:00 AM - 6:00 PM" },
      { weekdayDescriptions: [...google, "Saturday: Closed", "Sunday: Closed"] },
      { weekday_text: google },
      { monday: "9 AM–6 PM", tuesday: "9 AM–6 PM", wednesday: "9 AM–6 PM", thursday: "9 AM–6 PM", sunday: "Closed" },
      google,
      "Mo-Fr 09:00-18:00",
    ]) {
      assert.equal(windowFor(hours).label, expected.label);
      assert.equal(windowFor(hours).verified, true);
    }
  });

  it("applies the closing meridiem when Google omits the opening one", () => {
    const week = parseOpeningHours("Tuesday: 5:00 – 9:00 PM")!.week;
    assert.deepEqual(week[1], [[17 * 60, 21 * 60]]);
    assert.deepEqual(parseOpeningHours("Tuesday: 9 – 11:30 AM")!.week[1], [[540, 690]]);
    const label = assertReachable("Tuesday: 5:00 – 9:00 PM; Wednesday: 5:00 – 9:00 PM", "dentist");
    assert.equal(label, "Tue-Wed 17:30-19:00");
  });

  it("recommends only days that are listed as open", () => {
    assert.equal(assertReachable("Sa 10:00-14:00", "dentist"), "Sat 10:30-11:30");
    assert.match(assertReachable("Mo,Fr 09:00-18:00", "dentist"), /^Mon, Fri /);
    assert.match(assertReachable("Mo-Su 09:00-18:00; We off", "dentist"), /^Tue, Thu /);
    assert.match(assertReachable("Tuesday: Closed; Wednesday: 9:00 AM – 6:00 PM", "dentist"), /^Wed /);
    assert.match(assertReachable("Mo-We 09:00-18:00; Th 18:00-21:00", "dentist"), /^Tue-Wed /);
    assert.match(assertReachable("Su 09:00-14:00", "dentist"), /^Sun /);
  });

  it("keeps every slot inside the hours or before opening, whatever the pattern", () => {
    for (const hours of [
      "Mo-Fr 09:00-14:00,17:00-20:00",
      "Mo-Fr 09:30-13:30, Sa 10:00-13:00",
      "Mo-Fr 08:00-16:30",
      "Mo-Fr 09:00-17:00",
      "Mo-Th 10:00-22:00; Fr,Sa 10:00-22:45; Su 11:00-15:00",
      "Mo-Fr 13:00-17:00,20:30-24:00",
      "Mo-Th 19:00-00:00; Fr,Sa 13:00-00:00; Su off",
      "Mo-Sa 13:00-24:00; Su 13:00-17:00",
      "Mo-Sa 00:00-24:00; Su 08:00-20:00",
      "Tu-Su 19:00-02:00",
      "Fr,Sa 23:00-06:00",
      "Fr-Mo 20:00-26:00",
      "Mo-Su 06:00-10:30",
      "24/7",
      "Mo-Fr 18:00-22:00; PH off",
      "Monday: 12:00 – 3:00 PM, 7:00 – 11:00 PM",
      "Monday: Open 24 hours",
    ]) {
      for (const category of ["dentist", "restaurant"]) assertReachable(hours, category);
    }
  });

  it("splits shifts and past-midnight closing correctly", () => {
    assert.equal(assertReachable("Mo-Fr 09:00-14:00,17:00-20:00", "dentist"), "Tue-Thu 10:00-11:30");
    assert.deepEqual(parseOpeningHours("Tu-Su 19:00-02:00")!.week[1], [[1140, 1560]]);
    assert.equal(assertReachable("Tu-Su 19:00-02:00", "restaurant"), "Tue-Thu 16:30-18:15 (pre-opening)");
    assert.equal(assertReachable("Mo-Fr 18:00-23:00", "restaurant"), "Tue-Thu 15:30-17:15 (pre-opening)");
  });

  it("treats 12 AM and 12 PM correctly", () => {
    assert.equal(
      assertReachable("Mo-Fr 12:00 PM - 4:00 PM", "restaurant"),
      "Tue-Thu 10:30-11:30 (pre-opening)",
      "contact a lunch place before service"
    );
    const midnight = windowFor({ raw: "Mo-Su 12:00 AM - 11:00 PM" }, "restaurant");
    assert.doesNotMatch(midnight.label, /pre-opening/);
    assert.deepEqual(parseOpeningHours("Mo 10:00 AM – 12:00 AM")!.week[0], [[600, 1440]]);
  });

  it("reads Spanish hours and writes Spanish days", () => {
    for (const raw of [
      "lunes: 9:00–14:00, 17:00–20:00; martes: 9:00–14:00, 17:00–20:00; miércoles: Cerrado",
      "Lunes a martes de 9:00 a 14:00 y de 17:00 a 20:00",
      "lun-mar 09:00-14:00,17:00-20:00",
      "martes: 9:00 a. m.–2:00 p. m.",
    ]) {
      const win = windowFor({ raw }, "dentista", "ok", "es");
      assert.equal(win.verified, true, raw);
      assert.equal(win.label, "Mar 10:00-11:30", raw);
    }
    assert.equal(windowFor({ raw: "L-V 9:00-20:00" }, "dentista", "ok", "es").label, "Mar-Jue 10:00-11:30 o 16:00-17:30");
    assert.equal(windowFor({ raw: "sábado: Abierto 24 horas" }, "dentista", "ok", "es").verified, true);
  });

  it("falls back to an unverified heuristic when hours are ambiguous", () => {
    for (const raw of [
      "by appointment",
      '"by appointment"',
      "Mo-Fr",
      "Mo-Fr 09:00+",
      "Mo-Fr sunrise-sunset",
      "Jun-Sep Mo-Fr 09:00-18:00",
      "Mar-Oct Mo-Su 10:00-20:00",
      "Mo[1] 10:00-12:00",
      "week 1-20 Mo-Fr 09:00-18:00",
      "Mo-Fr 09:00-14:00 || \"call\"",
      "Mo-Fr 09:00-14:00; Mo-Fr 17:00-20:00",
      "Monday: 11:00 – 2:00 PM",
      "Monday: 9:00 AM – 5:00",
      "Monday: 17:00 – 9:00 PM",
      "Monday: 5:00 – 9:00",
      "Mo-Fr 9:00-6:00",
      "Mo-Fr 09:00-09:00",
      "Mo-Fr 25:00-26:00",
      "Mo-Fr 09:75-18:00",
      "Mo-Su off",
      "PH 10:00-14:00",
      "09:00-18:00",
      "Montag: 09:00–18:00 Uhr",
      "a".repeat(5000),
    ]) {
      const win = windowFor({ raw });
      assert.equal(win.verified, false, raw);
      assert.match(win.source_note, /heuristic/i, raw);
      assert.equal(win.hours_raw, raw);
    }
  });

  it("does not take a barber or a public service for a bar", () => {
    const hours = { raw: "Mo-Fr 09:00-20:00" };
    for (const c of ["barber_shop", "barbería", "public_notary"]) {
      assert.equal(windowFor(hours, c).label, windowFor(hours, "dentist").label, c);
    }
    assert.match(windowFor(hours, "wine_bar").label, /off-peak/);
  });

  it("never marks a window as verified without verified hours", () => {
    const partial = windowFor({ raw: "Sa 10:00-14:00" }, "dentist", "partial");
    assert.equal(partial.verified, false);
    assert.match(partial.label, /^Sat /, "an unverified window still respects the listed hours");
    const none = windowFor(null);
    assert.equal(none.verified, false);
    assert.equal(none.hours_raw, null);
  });
});
