import { and, asc, desc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { AuthError, requireUser, type SessionUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { staffTimeClock, staffTimeEntries, staffTimeEntryLog, users, type SelfEntrySnapshot } from "@/lib/db/schema";
import { clockPeriods, dayCheck, dayError, israelToday, ownRowsOnly, parsePeriod, sameSnapshot, snapshot, type Period, type PeriodInput } from "./self-rules";

/**
 * An employee's own timesheet (docs/staff.md, "דיווח שעות עצמי"): rows of `staff_time_entries` with
 * source 'self', entered on /timesheet, and their edit log `staff_time_entry_log`.
 *
 * Privacy, the one rule here: an employee sees and changes only their own rows. So
 *   - the identity is a SelfEmployee, which only `selfEmployee()` makes, from the signed-in session
 *     (never an id from the URL or a form): the brand below is not exported, so no other module can
 *     build one;
 *   - every query on the entries goes through `mine(me)` (owner = the session's user AND source = 'self'),
 *     every query on the log through `myLog(me)`; self.test.ts fails otherwise;
 *   - rows read are passed through `ownRowsOnly` once more before they are returned.
 * Staff managers read the same rows elsewhere (timesheet.ts / data.ts, behind pageAuthStaff).
 */

declare const SELF: unique symbol;

/** The signed-in employee, linked to a Salesforce user. Only selfEmployee() makes one. */
export type SelfEmployee = { readonly id: string; readonly email: string; readonly [SELF]: true };

export type SelfAccess = { ok: true; me: SelfEmployee } | { ok: false; reason: "not_linked" };

/**
 * The signed-in user as an employee who may report hours: any active user linked to a Salesforce user
 * at /admin/staff-links (users.sf_user_id). Throws AuthError when nobody is signed in.
 */
export async function selfEmployee(user?: SessionUser): Promise<SelfAccess> {
  const u = user ?? (await requireUser("viewer"));
  const [row] = await getDb().select({ sfUserId: users.sfUserId, active: users.active }).from(users).where(eq(users.id, u.id)).limit(1);
  if (!row?.active || !row.sfUserId) return { ok: false, reason: "not_linked" };
  return { ok: true, me: { id: u.id, email: u.email } as SelfEmployee };
}

/** For server actions: the employee, or AuthError 403 when the account is not linked. */
export async function requireSelfEmployee(): Promise<SelfEmployee> {
  const access = await selfEmployee();
  if (!access.ok) throw new AuthError(403, "החשבון שלך לא מקושר לעובד, ולכן אין בו דיווח שעות");
  return access.me;
}

/** The employee's own rows: owner = the session's user, source = 'self'. Every entries query uses it. */
function mine(me: SelfEmployee, ...more: (SQL | undefined)[]): SQL | undefined {
  return and(eq(staffTimeEntries.userId, me.id), eq(staffTimeEntries.source, "self"), ...more);
}

/** The employee's own running clock. Every clock query uses it. */
function myClock(me: SelfEmployee): SQL {
  return eq(staffTimeClock.userId, me.id);
}

/** The employee's own edit log. Every log query uses it. */
function myLog(me: SelfEmployee, ...more: (SQL | undefined)[]): SQL | undefined {
  return and(eq(staffTimeEntryLog.userId, me.id), ...more);
}

export interface SelfEntry extends Period {
  id: number;
}

function nextMonthStart(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/** The employee's own periods in an Israel month (YYYY-MM), oldest first. */
export async function listMyEntries(me: SelfEmployee, month: string): Promise<SelfEntry[]> {
  const rows = await getDb()
    .select({
      id: staffTimeEntries.id,
      userId: staffTimeEntries.userId,
      source: staffTimeEntries.source,
      workDate: staffTimeEntries.workDate,
      start: staffTimeEntries.startAt,
      end: staffTimeEntries.endAt,
      note: staffTimeEntries.note,
    })
    .from(staffTimeEntries)
    .where(mine(me, gte(staffTimeEntries.workDate, `${month}-01`), lt(staffTimeEntries.workDate, nextMonthStart(month))))
    .orderBy(asc(staffTimeEntries.startAt));
  return ownRowsOnly(rows, me.id).map(({ id, workDate, start, end, note }) => ({ id, workDate, start, end, note }));
}

export interface LogRow {
  id: number;
  at: Date;
  actorEmail: string;
  action: "created" | "updated" | "deleted";
  workDate: string;
  before: SelfEntrySnapshot | null;
  after: SelfEntrySnapshot | null;
}

/** The employee's own edit history, newest first: changes made in an Israel month to days of that month. */
export async function listMyLog(me: SelfEmployee, month: string, limit = 200): Promise<LogRow[]> {
  const rows = await getDb()
    .select({
      id: staffTimeEntryLog.id,
      userId: staffTimeEntryLog.userId,
      at: staffTimeEntryLog.at,
      actorEmail: staffTimeEntryLog.actorEmail,
      action: staffTimeEntryLog.action,
      workDate: staffTimeEntryLog.workDate,
      before: staffTimeEntryLog.before,
      after: staffTimeEntryLog.after,
    })
    .from(staffTimeEntryLog)
    .where(myLog(me, gte(staffTimeEntryLog.workDate, `${month}-01`), lt(staffTimeEntryLog.workDate, nextMonthStart(month))))
    .orderBy(desc(staffTimeEntryLog.at), desc(staffTimeEntryLog.id))
    .limit(limit);
  return rows.filter((r) => r.userId === me.id).map(({ userId: _u, ...r }) => ({ ...r, action: r.action as LogRow["action"] }));
}

export type SaveResult = { ok: true; changed: number } | { ok: false; error: string };

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * One employee's changes, one at a time: an advisory lock on the employee for the transaction, so two
 * tabs saving the same day cannot both pass the overlap check.
 */
async function inMyDay<T>(me: SelfEmployee, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`self-timesheet:${me.id}`}, 0))`);
    return fn(tx);
  });
}

async function dayRows(tx: Tx, me: SelfEmployee, workDate: string) {
  return tx
    .select({ id: staffTimeEntries.id, start: staffTimeEntries.startAt, end: staffTimeEntries.endAt, workDate: staffTimeEntries.workDate, note: staffTimeEntries.note })
    .from(staffTimeEntries)
    .where(mine(me, eq(staffTimeEntries.workDate, workDate)));
}

async function writeLog(tx: Tx, me: SelfEmployee, action: LogRow["action"], entryId: number, workDate: string, before: SelfEntrySnapshot | null, after: SelfEntrySnapshot | null) {
  await tx.insert(staffTimeEntryLog).values({ userId: me.id, actorId: me.id, actorEmail: me.email, action, entryId, workDate, before, after });
}

/** Adds one or more periods to a day of the employee's own timesheet, each logged as created. */
export async function addMyPeriods(me: SelfEmployee, workDate: string, inputs: readonly PeriodInput[], today = israelToday()): Promise<SaveResult> {
  const dayErr = dayError(workDate, today);
  if (dayErr) return { ok: false, error: dayErr };
  const filled = inputs.filter((p) => p.from.trim() || p.to.trim() || p.note.trim());
  if (!filled.length) return { ok: false, error: "לא מולא אף טווח שעות" };
  const periods: Period[] = [];
  for (const [i, input] of filled.entries()) {
    const r = parsePeriod(workDate, input);
    if ("error" in r) return { ok: false, error: filled.length > 1 ? `טווח ${i + 1}: ${r.error}` : r.error };
    periods.push(r.period);
  }
  return inMyDay(me, async (tx) => {
    const kept = await dayRows(tx, me, workDate);
    const err = dayCheck(kept, periods);
    if (err) return { ok: false, error: err };
    for (const p of periods) {
      const [row] = await tx
        .insert(staffTimeEntries)
        .values({ userId: me.id, source: "self", workDate, startAt: p.start, endAt: p.end, note: p.note })
        .returning({ id: staffTimeEntries.id });
      await writeLog(tx, me, "created", row!.id, workDate, null, snapshot(p));
    }
    return { ok: true, changed: periods.length };
  });
}

/** Changes one of the employee's own periods (its day, hours or note), logged with before and after. */
export async function updateMyPeriod(me: SelfEmployee, id: number, workDate: string, input: PeriodInput, today = israelToday()): Promise<SaveResult> {
  const dayErr = dayError(workDate, today);
  if (dayErr) return { ok: false, error: dayErr };
  const r = parsePeriod(workDate, input);
  if ("error" in r) return { ok: false, error: r.error };
  return inMyDay(me, async (tx) => {
    const [old] = await tx
      .select({ id: staffTimeEntries.id, workDate: staffTimeEntries.workDate, start: staffTimeEntries.startAt, end: staffTimeEntries.endAt, note: staffTimeEntries.note })
      .from(staffTimeEntries)
      .where(mine(me, eq(staffTimeEntries.id, id)))
      .limit(1);
    if (!old) return { ok: false, error: "הדיווח לא נמצא" };
    const oldErr = dayError(old.workDate, today);
    if (oldErr) return { ok: false, error: oldErr };
    const before = snapshot(old);
    const after = snapshot(r.period);
    if (sameSnapshot(before, after)) return { ok: true, changed: 0 };
    const kept = (await dayRows(tx, me, workDate)).filter((k) => k.id !== id);
    const err = dayCheck(kept, [r.period]);
    if (err) return { ok: false, error: err };
    const updated = await tx
      .update(staffTimeEntries)
      .set({ workDate, startAt: r.period.start, endAt: r.period.end, note: r.period.note })
      .where(mine(me, eq(staffTimeEntries.id, id)))
      .returning({ id: staffTimeEntries.id });
    if (!updated.length) return { ok: false, error: "הדיווח לא נמצא" };
    await writeLog(tx, me, "updated", id, workDate, before, after);
    return { ok: true, changed: 1 };
  });
}

/** Removes one of the employee's own periods, logged with what it was. */
export async function deleteMyPeriod(me: SelfEmployee, id: number, today = israelToday()): Promise<SaveResult> {
  return inMyDay(me, async (tx) => {
    const [old] = await tx
      .select({ id: staffTimeEntries.id, workDate: staffTimeEntries.workDate, start: staffTimeEntries.startAt, end: staffTimeEntries.endAt, note: staffTimeEntries.note })
      .from(staffTimeEntries)
      .where(mine(me, eq(staffTimeEntries.id, id)))
      .limit(1);
    if (!old) return { ok: false, error: "הדיווח לא נמצא" };
    const oldErr = dayError(old.workDate, today);
    if (oldErr) return { ok: false, error: oldErr };
    const removed = await tx.delete(staffTimeEntries).where(mine(me, eq(staffTimeEntries.id, id))).returning({ id: staffTimeEntries.id });
    if (!removed.length) return { ok: false, error: "הדיווח לא נמצא" };
    await writeLog(tx, me, "deleted", id, old.workDate, snapshot(old), null);
    return { ok: true, changed: 1 };
  });
}

/* ------------------------------------------------------------ start / stop */

/** When the employee's own clock was started, or null when it is not running. */
export async function myClockStart(me: SelfEmployee): Promise<Date | null> {
  const [row] = await getDb().select({ startedAt: staffTimeClock.startedAt }).from(staffTimeClock).where(myClock(me)).limit(1);
  return row?.startedAt ?? null;
}

/** Starts the employee's own clock now; a clock already running is left as it is (changed: 0). */
export async function startMyClock(me: SelfEmployee, now = new Date()): Promise<SaveResult> {
  const rows = await getDb().insert(staffTimeClock).values({ userId: me.id, startedAt: now }).onConflictDoNothing().returning({ userId: staffTimeClock.userId });
  return { ok: true, changed: rows.length };
}

/**
 * Stops the employee's own clock: the time since it started becomes periods of their timesheet (one per
 * Israel day, clockPeriods), checked like any report (no overlap, no future day), each logged as created,
 * and the clock is removed. Under a minute it is just removed (pressed by mistake). On a refusal the clock
 * keeps running, so nothing is lost.
 */
export async function stopMyClock(me: SelfEmployee, now = new Date(), today = israelToday()): Promise<SaveResult> {
  return inMyDay(me, async (tx) => {
    const [clock] = await tx.select({ startedAt: staffTimeClock.startedAt }).from(staffTimeClock).where(myClock(me)).limit(1);
    if (!clock) return { ok: false, error: "השעון לא פועל" };
    const r = clockPeriods(clock.startedAt, now);
    if ("error" in r) return { ok: false, error: r.error };
    for (const p of r.periods) {
      const dayErr = dayError(p.workDate, today);
      if (dayErr) return { ok: false, error: dayErr };
      const err = dayCheck(await dayRows(tx, me, p.workDate), [p]);
      if (err) return { ok: false, error: `${err}. אפשר לתקן את הדיווח הקיים ולסיים שוב, או לבטל את השעון` };
    }
    for (const p of r.periods) {
      const [row] = await tx
        .insert(staffTimeEntries)
        .values({ userId: me.id, source: "self", workDate: p.workDate, startAt: p.start, endAt: p.end, note: null })
        .returning({ id: staffTimeEntries.id });
      await writeLog(tx, me, "created", row!.id, p.workDate, null, snapshot(p));
    }
    await tx.delete(staffTimeClock).where(myClock(me));
    return { ok: true, changed: r.periods.length };
  });
}

/** Cancels the employee's own running clock without recording anything. */
export async function cancelMyClock(me: SelfEmployee): Promise<SaveResult> {
  const rows = await getDb().delete(staffTimeClock).where(myClock(me)).returning({ userId: staffTimeClock.userId });
  return rows.length ? { ok: true, changed: 1 } : { ok: false, error: "השעון לא פועל" };
}
