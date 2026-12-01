/**
 * The rules of an employee's own timesheet (docs/staff.md, "דיווח שעות עצמי"). Pure functions only, no
 * database: src/lib/staff/self.ts feeds them, and self-rules.test.ts pins every rule.
 *
 * A period is one stretch of work on one Israel day, from-hour to-hour (Asia/Jerusalem), with a note.
 * A day may hold several periods (morning, afternoon…) as long as they do not overlap.
 */

import type { SelfEntrySnapshot } from "@/lib/db/schema";
import { israelDayOf, israelInstant } from "./windows";

/** At most this many periods on one day. */
export const MAX_PERIODS_PER_DAY = 8;
/** How far back a day may be reported or edited, in days. */
export const MAX_DAYS_BACK = 400;
/** The longest note. */
export const MAX_NOTE = 500;

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const HHMM = /^(\d{1,2}):(\d{2})$/;
const MIN = 60_000;
const TZ = "Asia/Jerusalem";
const TIME_FMT = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export interface PeriodInput {
  from: string;
  to: string;
  note: string;
}

export interface Period {
  workDate: string;
  start: Date;
  end: Date;
  note: string | null;
}

/** A real calendar day as YYYY-MM-DD, else null. */
export function parseIsoDay(v: string): string | null {
  const m = ISO_DAY.exec(v.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** "09:30" → [9, 30]; "24:00" is the end of the day. Else null. */
export function parseHhmm(v: string): [number, number] | null {
  const m = HHMM.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h <= 24 && mi < 60 && (h < 24 || mi === 0) ? [h, mi] : null;
}

/** Days between two YYYY-MM-DD days (b − a). */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** The Israel day `n` days before `day`. */
export function dayMinus(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
}

/** Whether a day may be reported or edited today: not in the future (Israel time), and at most MAX_DAYS_BACK ago. */
export function dayError(workDate: string, today: string): string | null {
  if (workDate > today) return "אי אפשר לדווח על יום שעוד לא הגיע";
  if (daysBetween(workDate, today) > MAX_DAYS_BACK) return `אפשר לדווח ולערוך עד ${MAX_DAYS_BACK} ימים אחורה`;
  return null;
}

/**
 * One period as typed: from and to on the day, Israel time; the end after the start, on the same day
 * (up to 24:00). The note is trimmed, empty → null.
 */
export function parsePeriod(workDate: string, input: PeriodInput): { period: Period } | { error: string } {
  const from = parseHhmm(input.from);
  const to = parseHhmm(input.to);
  if (!from) return { error: input.from.trim() ? `שעת ההתחלה לא מובנת: "${input.from}"` : "חסרה שעת התחלה" };
  if (!to) return { error: input.to.trim() ? `שעת הסיום לא מובנת: "${input.to}"` : "חסרה שעת סיום" };
  if (from[0] === 24) return { error: "שעת ההתחלה לא יכולה להיות 24:00" };
  const start = israelInstant(workDate, from[0], from[1]);
  const end = israelInstant(workDate, to[0], to[1]);
  if (end.getTime() <= start.getTime()) return { error: "שעת הסיום צריכה להיות אחרי שעת ההתחלה (משמרת שעוברת חצות מדווחים כשני טווחים, אחד בכל יום)" };
  const note = input.note.trim().replace(/\s+/g, " ");
  if (note.length > MAX_NOTE) return { error: `ההערה ארוכה מ-${MAX_NOTE} תווים` };
  return { period: { workDate, start, end, note: note || null } };
}

/**
 * The first two periods that overlap, by index, or null. Touching periods (one ends when the next
 * starts) do not overlap.
 */
export function findOverlap(periods: readonly { start: Date; end: Date }[]): [number, number] | null {
  const order = periods.map((p, i) => ({ p, i })).sort((a, b) => a.p.start.getTime() - b.p.start.getTime());
  for (let k = 1; k < order.length; k++) {
    const prev = order[k - 1]!;
    const cur = order[k]!;
    if (cur.p.start.getTime() < prev.p.end.getTime()) return [Math.min(prev.i, cur.i), Math.max(prev.i, cur.i)];
  }
  return null;
}

/**
 * Checks a whole day after a change: `kept` = the day's other periods as stored, `incoming` = the new or
 * changed ones. null when it may be saved, else the message for the employee.
 */
export function dayCheck(kept: readonly { start: Date; end: Date }[], incoming: readonly Period[]): string | null {
  const all = [...kept, ...incoming];
  if (all.length > MAX_PERIODS_PER_DAY) return `אפשר עד ${MAX_PERIODS_PER_DAY} טווחי שעות ביום`;
  const hit = findOverlap(all);
  if (!hit) return null;
  const [a, b] = hit;
  const label = (i: number) => {
    const p = all[i]!;
    return `${israelTime(p.start)}–${israelTime(p.end)}`;
  };
  return `הטווחים ${label(a)} ו-${label(b)} חופפים. לכל דקה יש רק דיווח אחד`;
}

/** "09:30", Israel wall time; the end of a day shows as 24:00. */
export function israelTime(d: Date, workDate?: string): string {
  if (workDate && israelDayOf(d) > workDate && israelDayOf(new Date(d.getTime() - MIN)) === workDate) return "24:00";
  return TIME_FMT.format(d);
}

/** A clock left running longer than this is not turned into hours: cancel it and enter the day by hand. */
export const MAX_CLOCK_HOURS = 24;

/**
 * The start/stop button: the time from start to stop, to the minute (start rounded down, stop to the
 * nearest), cut at Israel midnight into one period per day. Under a minute is no period at all (a press by
 * mistake closes the clock and records nothing); over MAX_CLOCK_HOURS is refused.
 */
export function clockPeriods(startedAt: Date, stoppedAt: Date): { periods: Period[] } | { error: string } {
  // Under a minute of real time is a press by mistake, whatever the rounding would make of it.
  if (stoppedAt.getTime() - startedAt.getTime() < MIN) return { periods: [] };
  const start = new Date(Math.floor(startedAt.getTime() / MIN) * MIN);
  const stop = new Date(Math.round(stoppedAt.getTime() / MIN) * MIN);
  if (stop.getTime() <= start.getTime()) return { periods: [] };
  if (stop.getTime() - start.getTime() > MAX_CLOCK_HOURS * 60 * MIN) {
    return { error: `השעון רץ יותר מ-${MAX_CLOCK_HOURS} שעות. אפשר לבטל אותו ולהזין את השעות ידנית` };
  }
  const periods: Period[] = [];
  for (let cur = start; cur.getTime() < stop.getTime(); ) {
    const workDate = israelDayOf(cur);
    const midnight = israelInstant(dayMinus(workDate, -1), 0, 0);
    const end = stop.getTime() < midnight.getTime() ? stop : midnight;
    periods.push({ workDate, start: cur, end, note: null });
    cur = end;
  }
  return { periods };
}

/** A stored period as the edit log keeps it. */
export function snapshot(p: Period): SelfEntrySnapshot {
  return { workDate: p.workDate, from: israelTime(p.start, p.workDate), to: israelTime(p.end, p.workDate), note: p.note };
}

/** Whether an edit changes anything (an unchanged save writes nothing, not even to the log). */
export function sameSnapshot(a: SelfEntrySnapshot, b: SelfEntrySnapshot): boolean {
  return a.workDate === b.workDate && a.from === b.from && a.to === b.to && (a.note ?? null) === (b.note ?? null);
}

/** Minutes in a period. */
export const periodMinutes = (p: { start: Date; end: Date }) => (p.end.getTime() - p.start.getTime()) / MIN;

/** "7:30" for 450 minutes. */
export function hoursLabel(minutes: number): string {
  const m = Math.round(minutes);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

/** The Israel month (YYYY-MM) to show: the asked one when it is one of `months`, else the first. */
export function pickMonth(asked: string | undefined, months: readonly string[]): string {
  return asked && months.includes(asked) ? asked : (months[0] ?? "");
}

/** The current Israel month and the `n - 1` before it, newest first. */
export function recentMonths(today: string, n = 13): string[] {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return Array.from({ length: n }, (_, i) => {
    const t = y * 12 + (m - 1) - i;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
  });
}

/** The Israel day today. */
export const israelToday = (now = new Date()) => israelDayOf(now);

/**
 * The rows that belong to the signed-in employee, from rows that might not: every row whose owner is
 * someone else, or whose source is not the employee's own report, is dropped. self.ts filters in SQL
 * already; this is the second wall the screens pass every row through before rendering.
 */
export function ownRowsOnly<T extends { userId: string; source: string }>(rows: readonly T[], userId: string): T[] {
  return rows.filter((r) => r.userId === userId && r.source === "self");
}
