import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_CLOCK_HOURS,
  MAX_DAYS_BACK,
  clockPeriods,
  MAX_PERIODS_PER_DAY,
  dayCheck,
  dayError,
  dayMinus,
  findOverlap,
  hoursLabel,
  israelTime,
  ownRowsOnly,
  parseHhmm,
  parseIsoDay,
  parsePeriod,
  pickMonth,
  recentMonths,
  sameSnapshot,
  snapshot,
  type Period,
} from "./self-rules";
import { preferReal } from "./windows";

const period = (workDate: string, from: string, to: string, note = ""): Period => {
  const r = parsePeriod(workDate, { from, to, note });
  if ("error" in r) throw new Error(r.error);
  return r.period;
};

describe("self timesheet: parsing", () => {
  it("reads real days and times only", () => {
    assert.equal(parseIsoDay("2026-11-03"), "2026-11-03");
    assert.equal(parseIsoDay("2026-02-30"), null);
    assert.equal(parseIsoDay("3.11.2026"), null);
    assert.deepEqual(parseHhmm("9:05"), [9, 5]);
    assert.deepEqual(parseHhmm("24:00"), [24, 0]);
    assert.equal(parseHhmm("24:30"), null);
    assert.equal(parseHhmm("12:60"), null);
  });

  it("a period is Israel wall time, in winter and in summer", () => {
    const winter = period("2026-11-03", "09:00", "13:30", "  ראיונות   טלפוניים ");
    assert.equal(winter.start.toISOString(), "2026-11-03T07:00:00.000Z");
    assert.equal(winter.end.toISOString(), "2026-11-03T11:30:00.000Z");
    assert.equal(winter.note, "ראיונות טלפוניים");
    const summer = period("2026-07-01", "09:00", "10:00");
    assert.equal(summer.start.toISOString(), "2026-07-01T06:00:00.000Z");
    assert.equal(summer.note, null);
  });

  it("the end must come after the start, on the same day", () => {
    assert.match((parsePeriod("2026-11-03", { from: "13:00", to: "09:00", note: "" }) as { error: string }).error, /אחרי שעת ההתחלה/);
    assert.match((parsePeriod("2026-11-03", { from: "09:00", to: "09:00", note: "" }) as { error: string }).error, /אחרי שעת ההתחלה/);
    assert.match((parsePeriod("2026-11-03", { from: "", to: "10:00", note: "" }) as { error: string }).error, /חסרה שעת התחלה/);
    assert.match((parsePeriod("2026-11-03", { from: "24:00", to: "24:00", note: "" }) as { error: string }).error, /24:00/);
    assert.ok("period" in parsePeriod("2026-11-03", { from: "22:00", to: "24:00", note: "" }));
    assert.match((parsePeriod("2026-11-03", { from: "09:00", to: "10:00", note: "x".repeat(501) }) as { error: string }).error, /500/);
  });
});

describe("self timesheet: which days", () => {
  it("no future days, and not further back than the limit (Israel days)", () => {
    assert.equal(dayError("2026-12-01", "2026-12-01"), null);
    assert.match(dayError("2026-12-02", "2026-12-01") ?? "", /שעוד לא הגיע/);
    assert.equal(dayError(dayMinus("2026-12-01", MAX_DAYS_BACK), "2026-12-01"), null);
    assert.match(dayError(dayMinus("2026-12-01", MAX_DAYS_BACK + 1), "2026-12-01") ?? "", /אחורה/);
  });

  it("months to pick: the current Israel month first; anything else falls back to it", () => {
    const months = recentMonths("2026-01-15", 3);
    assert.deepEqual(months, ["2026-01", "2025-12", "2025-11"]);
    assert.equal(pickMonth("2025-12", months), "2025-12");
    assert.equal(pickMonth("2024-01", months), "2026-01");
    assert.equal(pickMonth(undefined, months), "2026-01");
  });
});

describe("self timesheet: several periods a day, never overlapping", () => {
  it("two periods on a day are fine; touching is fine; overlapping is refused", () => {
    const morning = period("2026-11-03", "08:00", "12:00");
    const afternoon = period("2026-11-03", "13:00", "17:00");
    const touching = period("2026-11-03", "12:00", "13:00");
    const overlapping = period("2026-11-03", "11:30", "12:30");
    assert.equal(dayCheck([morning], [afternoon]), null);
    assert.equal(dayCheck([morning, afternoon], [touching]), null);
    assert.match(dayCheck([morning, afternoon], [overlapping]) ?? "", /08:00–12:00 ו-11:30–12:30 חופפים/);
    assert.deepEqual(findOverlap([afternoon, morning, overlapping]), [1, 2]);
    // Two new periods in the same save that overlap each other.
    assert.match(dayCheck([], [morning, period("2026-11-03", "09:00", "10:00")]) ?? "", /חופפים/);
  });

  it("at most MAX_PERIODS_PER_DAY a day", () => {
    const many = Array.from({ length: MAX_PERIODS_PER_DAY }, (_, i) => period("2026-11-03", `${String(i + 8).padStart(2, "0")}:00`, `${String(i + 8).padStart(2, "0")}:30`));
    assert.equal(dayCheck(many.slice(1), many.slice(0, 1)), null);
    assert.match(dayCheck(many, [period("2026-11-03", "20:00", "21:00")]) ?? "", new RegExp(String(MAX_PERIODS_PER_DAY)));
  });
});

describe("self timesheet: the edit log's snapshots", () => {
  it("keeps the day and the times as entered, 24:00 included", () => {
    assert.deepEqual(snapshot(period("2026-11-03", "09:00", "13:30", "גיוס")), { workDate: "2026-11-03", from: "09:00", to: "13:30", note: "גיוס" });
    const late = period("2026-11-03", "22:00", "24:00");
    assert.equal(israelTime(late.end, "2026-11-03"), "24:00");
    assert.equal(snapshot(late).to, "24:00");
  });

  it("an unchanged save is no change; any field is", () => {
    const a = snapshot(period("2026-11-03", "09:00", "13:30", "גיוס"));
    assert.ok(sameSnapshot(a, { ...a }));
    assert.ok(!sameSnapshot(a, { ...a, note: null }));
    assert.ok(!sameSnapshot(a, { ...a, to: "13:45" }));
    assert.ok(!sameSnapshot(a, { ...a, workDate: "2026-11-04" }));
  });

  it("hours as h:mm", () => {
    assert.equal(hoursLabel(450), "7:30");
    assert.equal(hoursLabel(5), "0:05");
  });
});

describe("self timesheet: only your own rows", () => {
  it("drops every row of another employee, and every row that is not a self report", () => {
    const rows = [
      { id: 1, userId: "me", source: "self" },
      { id: 2, userId: "colleague", source: "self" },
      { id: 3, userId: "me", source: "sheet" },
      { id: 4, userId: "me", source: "demo" },
      { id: 5, userId: "me", source: "self" },
    ];
    assert.deepEqual(
      ownRowsOnly(rows, "me").map((r) => r.id),
      [1, 5],
    );
    assert.deepEqual(ownRowsOnly(rows, "nobody"), []);
  });
});

describe("self timesheet: precedence over the other sources", () => {
  it("a day the employee reported themself counts only that report; other days keep sheet > demo", () => {
    const d = (userId: string, source: string, workDate: string) => ({ userId, source, workDate, start: new Date(0), end: new Date(1) });
    const rows = [
      d("a", "self", "2026-11-03"),
      d("a", "sheet", "2026-11-03"),
      d("a", "demo", "2026-11-03"),
      d("a", "manual", "2026-11-03"),
      d("a", "sheet", "2026-11-04"),
      d("a", "demo", "2026-11-04"),
      d("a", "demo", "2026-11-05"),
      d("b", "sheet", "2026-11-03"),
    ];
    assert.deepEqual(
      preferReal(rows).map((r) => `${r.userId} ${r.source} ${r.workDate}`),
      ["a self 2026-11-03", "a sheet 2026-11-04", "a demo 2026-11-05", "b sheet 2026-11-03"],
    );
  });
});

describe("the start/stop button", () => {
  const at = (iso: string) => new Date(iso);
  it("turns start..stop into one period, to the minute (start down, stop to the nearest)", () => {
    // 1.12.2026 is winter time, UTC+2.
    const r = clockPeriods(at("2026-12-01T07:12:40Z"), at("2026-12-01T15:00:20Z"));
    assert.ok("periods" in r);
    assert.equal(r.periods.length, 1);
    assert.equal(r.periods[0]!.workDate, "2026-12-01");
    assert.equal(israelTime(r.periods[0]!.start, "2026-12-01"), "09:12");
    assert.equal(israelTime(r.periods[0]!.end, "2026-12-01"), "17:00");
    assert.equal(r.periods[0]!.note, null);
  });
  it("cuts at Israel midnight into one period per day", () => {
    const r = clockPeriods(at("2026-12-01T20:00:00Z"), at("2026-12-01T23:30:00Z")); // 22:00 → 01:30
    assert.ok("periods" in r);
    assert.deepEqual(
      r.periods.map((p) => [p.workDate, israelTime(p.start, p.workDate), israelTime(p.end, p.workDate)]),
      [
        ["2026-12-01", "22:00", "24:00"],
        ["2026-12-02", "00:00", "01:30"],
      ],
    );
  });
  it("under a minute records nothing (no error); over the limit is refused", () => {
    assert.deepEqual(clockPeriods(at("2026-12-01T07:00:10Z"), at("2026-12-01T07:00:20Z")), { periods: [] });
    // A few seconds across the half minute would round to a minute: still nothing.
    assert.deepEqual(clockPeriods(at("2026-12-01T07:00:25Z"), at("2026-12-01T07:00:45Z")), { periods: [] });
    const long = clockPeriods(at("2026-12-01T07:00:00Z"), new Date(Date.parse("2026-12-01T07:00:00Z") + (MAX_CLOCK_HOURS * 60 + 1) * 60_000));
    assert.ok("error" in long);
  });
});
