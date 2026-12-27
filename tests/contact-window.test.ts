import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deriveContactWindow } from "../src/reporting/attack-and-html.js";
import { auditRecord, business } from "./support.js";

const windowFor = (hours: unknown, category = "dentist", status: "ok" | "partial" = "ok") =>
  deriveContactWindow(
    business({ primary_category: category }),
    auditRecord({ status, signals: { opening_hours: hours } }),
    "en"
  );

describe("contact window from opening hours", () => {
  it("reads 24h, 12h and Google-formatted hours alike", () => {
    const expected = windowFor({ raw: "Mo-Fr 09:00-18:00" });
    assert.equal(expected.verified, true);
    for (const hours of [
      { raw: "Mo-Fr 9:00 AM - 6:00 PM" },
      // Google separates with narrow and thin no-break spaces
      { weekdayDescriptions: ["Monday: 9:00\u202fAM\u2009–\u20096:00\u202fPM"] },
      "Mo-Fr 09:00-18:00",
    ]) {
      assert.equal(windowFor(hours).label, expected.label);
      assert.equal(windowFor(hours).verified, true);
    }
  });

  it("treats 12 AM and 12 PM correctly", () => {
    const noon = windowFor({ raw: "Mo-Fr 12:00 PM - 4:00 PM" }, "restaurant");
    assert.match(noon.label, /11:00-12:30/, "contact a lunch place before service");
    const midnight = windowFor({ raw: "Mo-Su 12:00 AM - 11:00 PM" }, "restaurant");
    assert.doesNotMatch(midnight.label, /pre-service/);
  });

  it("avoids service hours for dinner-only restaurants", () => {
    assert.match(windowFor({ raw: "Tu-Su 19:00-23:30" }, "restaurant").label, /16:30-18:15/);
  });

  it("never marks a window as verified without parseable, verified hours", () => {
    assert.equal(windowFor({ raw: "by appointment" }).verified, false);
    assert.equal(windowFor({ raw: "Mo-Fr 09:00-18:00" }, "dentist", "partial").verified, false);
    const none = windowFor(null);
    assert.equal(none.verified, false);
    assert.equal(none.hours_raw, null);
  });
});
