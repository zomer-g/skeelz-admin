import { and, asc, desc, eq, gte, inArray, isNotNull, lt, lte, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { sfUser, staffTimeEntries, staffTimeEntryLog, users, type SelfEntrySnapshot } from "@/lib/db/schema";
import { run } from "@/lib/entities/search";
import {
  actionCategory,
  actionKind,
  demoWindows,
  fitWindows,
  mergeWindows,
  parseTimesheet,
  preferReal,
  summarizeWindows,
  type Action,
  type TimeSource,
  type WindowsSummary,
} from "./windows";

/**
 * Timesheets (staff_time_entries) and the "actions per unit of time" dashboard (docs/staff.md).
 * Staff data: every caller is a page or action behind pageAuthStaff / requireStaffManager, and
 * nothing here is imported by the dashboard, MCP or the API. The rules themselves are pure
 * functions in windows.ts.
 */

/** שרית שביט's Salesforce user: the demo timesheet is made from her own tasks. */
export const DEMO_SF_USER_ID = "0058d0000085h1lAAA";

/** Salesforce Account ids start with this: a task on an employer rather than a Case. */
const ACCOUNT_ID_PREFIX = "001";

/**
 * A timesheet rebuilt after the fact (e.g. from Salesforce activity when no report was handed in):
 * stored as source 'manual' with this note, and flagged on screen as a reconstruction, never as a
 * report the employee submitted.
 */
export const RECONSTRUCTED_NOTE = "שחזור מפעילות ב-Salesforce, לא דוח שהוגש";

/** A Salesforce user id as people paste it (the file is lower-cased while parsing, so compared case-insensitively). */
const SF_USER = /^005[a-z0-9]{12}([a-z0-9]{3})?$/;

export interface NewTimeEntry {
  workDate: string;
  start: Date;
  end: Date;
  note?: string | null;
}

/**
 * Replaces one employee's rows of one source in a single transaction: all of them, or with `days`
 * only those days (a real file covers the days it lists and leaves the others alone).
 */
export async function replaceTimeEntries(userId: string, source: TimeSource, rows: NewTimeEntry[], days?: string[]): Promise<number> {
  if (days && !days.length) return 0;
  return getDb().transaction(async (tx) => {
    await tx
      .delete(staffTimeEntries)
      .where(and(eq(staffTimeEntries.userId, userId), eq(staffTimeEntries.source, source), days ? inArray(staffTimeEntries.workDate, days) : undefined));
    const values = rows.map((r) => ({ userId, source, workDate: r.workDate, startAt: r.start, endAt: r.end, note: r.note ?? null }));
    for (let i = 0; i < values.length; i += 500) await tx.insert(staffTimeEntries).values(values.slice(i, i + 500));
    return values.length;
  });
}

/** Deletes every row of a source (optionally one employee's). Returns how many. */
export async function deleteTimeEntries(source: TimeSource, userId?: string): Promise<number> {
  const removed = await getDb()
    .delete(staffTimeEntries)
    .where(and(eq(staffTimeEntries.source, source), userId ? eq(staffTimeEntries.userId, userId) : undefined))
    .returning({ id: staffTimeEntries.id });
  return removed.length;
}

/**
 * The FICTITIOUS demo timesheet for the employee linked to DEMO_SF_USER_ID, built from the creation
 * times of her own Salesforce tasks (demoWindows) and stored as source 'demo', replacing the
 * previous demo rows. null when nobody is linked to that Salesforce user.
 */
export async function loadDemoTimesheet(sfUserId = DEMO_SF_USER_ID): Promise<{ userId: string; name: string; windows: number } | null> {
  const db = getDb();
  const [person] = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.sfUserId, sfUserId)).limit(1);
  if (!person) return null;
  const tasks = await run<{ created_date: Date | string }>(sql`
    SELECT created_date FROM sf_task WHERE owner_id = ${sfUserId} AND NOT is_deleted AND created_date IS NOT NULL`);
  const windows = demoWindows(tasks.map((t) => new Date(t.created_date)));
  await replaceTimeEntries(
    person.id,
    "demo",
    windows.map((w) => ({ ...w, note: "דמו: נבנה ממועדי המשימות ב-Salesforce" })),
  );
  return { userId: person.id, name: person.name ?? person.email, windows: windows.length };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SheetImportResult {
  rows: number;
  people: number;
  days: number;
  errors: { line: number; message: string }[];
}

/**
 * A real timesheet pasted as text (parseTimesheet): each row's employee by email or site user id;
 * for each employee, the days the file lists replace that employee's 'sheet' rows of those days.
 * Unknown people are errors and nothing of theirs is kept.
 */
export async function importTimesheet(text: string, { reconstructed = false }: { reconstructed?: boolean } = {}): Promise<SheetImportResult> {
  const { rows, errors } = parseTimesheet(text);
  const whos = [...new Set(rows.map((r) => r.who))];
  const ids = whos.filter((w) => UUID.test(w));
  const sfIds = whos.filter((w) => SF_USER.test(w));
  const known = whos.length
    ? await getDb()
        .select({ id: users.id, email: users.email, sfUserId: users.sfUserId })
        .from(users)
        .where(
          or(
            inArray(users.email, whos),
            ids.length ? inArray(users.id, ids) : undefined,
            sfIds.length ? inArray(sql`lower(${users.sfUserId})`, sfIds) : undefined,
          ),
        )
    : [];
  const byWho = new Map<string, string>();
  for (const u of known) {
    byWho.set(u.email.toLowerCase(), u.id);
    byWho.set(u.id.toLowerCase(), u.id);
    if (u.sfUserId) byWho.set(u.sfUserId.toLowerCase(), u.id);
  }
  const perUser = new Map<string, typeof rows>();
  for (const r of rows) {
    const userId = byWho.get(r.who);
    if (!userId) {
      errors.push({ line: r.line, message: `אין משתמש במערכת עם המייל, המזהה או משתמש ה-Salesforce "${r.who}"` });
      continue;
    }
    perUser.set(userId, [...(perUser.get(userId) ?? []), r]);
  }
  let stored = 0;
  let days = 0;
  for (const [userId, list] of perUser) {
    const listDays = [...new Set(list.map((r) => r.workDate))];
    days += listDays.length;
    const entries = reconstructed ? list.map((r) => ({ ...r, note: RECONSTRUCTED_NOTE })) : list;
    stored += await replaceTimeEntries(userId, reconstructed ? "manual" : "sheet", entries, listDays);
  }
  return { rows: stored, people: perUser.size, days, errors: errors.sort((a, b) => a.line - b.line) };
}

/**
 * One employee's rows in a range when all of them are a reconstruction (manual + RECONSTRUCTED_NOTE), else
 * null: fitting rewrites the rows, and must never touch a report somebody handed in.
 */
function reconstructedRows<T extends { source: string; note: string | null }>(rows: readonly T[]): T[] | null {
  if (!rows.length || rows.some((r) => r.source !== "manual" || r.note !== RECONSTRUCTED_NOTE)) return null;
  return [...rows];
}

export interface FitApplied {
  name: string;
  covered: number;
  addedMinutes: number;
  freedMinutes: number;
  splits: number;
  windowsBefore: number;
  windowsAfter: number;
}

/**
 * Fits one employee's reconstructed timesheet in the Israel-day range to their Salesforce tasks
 * (fitWindows: every task inside a window, the time taken from breaks, windows split where needed) and
 * stores the result in place of those days' rows, still marked as a reconstruction. Refuses when the
 * range holds any row that is not a reconstruction. null when there is nothing to fit.
 */
export async function fitReconstructedTimesheet(userId: string, fromDay: string, toDay: string, from: Date, to: Date): Promise<FitApplied | { error: string } | null> {
  const db = getDb();
  const [person] = await db
    .select({ id: users.id, name: users.name, email: users.email, sfUserId: users.sfUserId, sfName: sfUser.name })
    .from(users)
    .leftJoin(sfUser, eq(sfUser.id, users.sfUserId))
    .where(eq(users.id, userId))
    .limit(1);
  if (!person) return { error: "אין עובד כזה" };
  if (!person.sfUserId) return { error: "העובד לא מקושר למשתמש Salesforce, ואין פעולות להתאים אליהן" };
  const rows = await db
    .select({ workDate: staffTimeEntries.workDate, start: staffTimeEntries.startAt, end: staffTimeEntries.endAt, source: staffTimeEntries.source, note: staffTimeEntries.note })
    .from(staffTimeEntries)
    .where(and(eq(staffTimeEntries.userId, userId), gte(staffTimeEntries.workDate, fromDay), lte(staffTimeEntries.workDate, toDay), sql`${staffTimeEntries.source} <> 'demo'`));
  const mine = reconstructedRows(rows);
  if (!mine) return rows.length ? { error: "בטווח יש שורות שאינן שחזור (דוח שהוגש או הזנה ידנית). ההתאמה פועלת רק על דוח משוחזר" } : null;
  const tasks = await run<{ created_date: Date | string }>(sql`
    SELECT created_date FROM sf_task
     WHERE owner_id = ${person.sfUserId} AND NOT is_deleted AND created_date >= ${from} AND created_date < ${to}`);
  const r = fitWindows(mine, tasks.map((t) => new Date(t.created_date)));
  if (!r.covered) return null;
  const days = [...new Set([...mine.map((m) => m.workDate), ...r.windows.map((w) => w.workDate)])];
  await replaceTimeEntries(userId, "manual", r.windows.map((w) => ({ ...w, note: RECONSTRUCTED_NOTE })), days);
  return {
    name: person.name ?? person.sfName ?? person.email,
    covered: r.covered,
    addedMinutes: r.addedMinutes,
    freedMinutes: r.freedMinutes,
    splits: r.splits,
    windowsBefore: mergeWindows(mine).length,
    windowsAfter: r.windows.length,
  };
}

/* ------------------------------------------------------------ self-reported edit log */

export interface SelfEditRow {
  id: number;
  at: Date;
  actorEmail: string;
  action: string;
  workDate: string;
  before: SelfEntrySnapshot | null;
  after: SelfEntrySnapshot | null;
}

/**
 * For staff managers (/staff/[id], behind pageAuthStaff): one employee's edit history of their own
 * timesheet (staff_time_entry_log), newest first, for days of an Israel month (or all).
 */
export async function loadSelfEditLog(userId: string, month: string | null, limit = 300): Promise<SelfEditRow[]> {
  const next = month ? (month.endsWith("-12") ? `${Number(month.slice(0, 4)) + 1}-01-01` : `${month.slice(0, 5)}${String(Number(month.slice(5, 7)) + 1).padStart(2, "0")}-01`) : null;
  return getDb()
    .select({
      id: staffTimeEntryLog.id,
      at: staffTimeEntryLog.at,
      actorEmail: staffTimeEntryLog.actorEmail,
      action: staffTimeEntryLog.action,
      workDate: staffTimeEntryLog.workDate,
      before: staffTimeEntryLog.before,
      after: staffTimeEntryLog.after,
    })
    .from(staffTimeEntryLog)
    .where(and(eq(staffTimeEntryLog.userId, userId), month && next ? and(gte(staffTimeEntryLog.workDate, `${month}-01`), lt(staffTimeEntryLog.workDate, next)) : undefined))
    .orderBy(desc(staffTimeEntryLog.at), desc(staffTimeEntryLog.id))
    .limit(limit);
}

/* ------------------------------------------------------------ dashboard */

/** What fitting a reconstructed timesheet to the actions (fitWindows) would do, shown before it is applied. */
export interface FitPreview {
  covered: number;
  addedMinutes: number;
  freedMinutes: number;
  splits: number;
  windowsBefore: number;
  windowsAfter: number;
}

export interface EmployeeWindows {
  id: string;
  name: string;
  active: boolean;
  sfLinked: boolean;
  /** Some windows shown are from the demo timesheet. */
  demo: boolean;
  /** Some windows shown were reconstructed after the fact (RECONSTRUCTED_NOTE), not reported. */
  reconstructed: boolean;
  summary: WindowsSummary;
  /** Only for a reconstructed timesheet with actions outside its windows in the range. */
  fit: FitPreview | null;
}

export interface WindowsDashboard {
  employees: EmployeeWindows[];
  /** Job titles for the submissions' positions, by Case id. */
  positions: Map<string, { title: string | null; caseNumber: string | null }>;
  /** Every Case RecordType in the mirror (DeveloperName, label), for the time per record type. */
  recordTypes: { key: string; label: string; active: boolean }[];
  /** Anybody in the range is on the demo timesheet. */
  demo: boolean;
  /** Anybody in the range has a reconstructed timesheet. */
  reconstructed: boolean;
}

/**
 * Per employee in the Israel-day range [fromDay, toDay]: their windows (a real timesheet beats the
 * demo, overlaps merged) and the Salesforce tasks they own in the range or inside one of those
 * windows, attributed by summarizeWindows. Every employee linked to Salesforce or with a timesheet
 * in the range is listed.
 */
export async function loadWindowsDashboard(fromDay: string, toDay: string, from: Date, to: Date): Promise<WindowsDashboard> {
  const db = getDb();
  const entries = await db
    .select({
      userId: staffTimeEntries.userId,
      source: staffTimeEntries.source,
      workDate: staffTimeEntries.workDate,
      start: staffTimeEntries.startAt,
      end: staffTimeEntries.endAt,
      note: staffTimeEntries.note,
    })
    .from(staffTimeEntries)
    .where(and(gte(staffTimeEntries.workDate, fromDay), lte(staffTimeEntries.workDate, toDay)));
  const used = preferReal(entries);
  const withEntries = [...new Set(used.map((e) => e.userId))];

  const people = await db
    .select({ id: users.id, name: users.name, email: users.email, active: users.active, sfUserId: users.sfUserId, sfName: sfUser.name })
    .from(users)
    .leftJoin(sfUser, eq(sfUser.id, users.sfUserId))
    .where(or(isNotNull(users.sfUserId), withEntries.length ? inArray(users.id, withEntries) : undefined))
    .orderBy(desc(users.active), asc(users.name));

  let lo = from.getTime();
  let hi = to.getTime();
  for (const e of used) {
    lo = Math.min(lo, e.start.getTime());
    hi = Math.max(hi, e.end.getTime() + 1);
  }
  const sfIds = people.map((p) => p.sfUserId).filter((s): s is string => Boolean(s));
  const tasks = sfIds.length
    ? await run<{
        id: string;
        owner_id: string;
        created_date: Date | string;
        task_subtype: string | null;
        type: string | null;
        subject: string | null;
        case_id: string | null;
        developer_name: string | null;
        parent_id: string | null;
        what_id: string | null;
        case_number: string | null;
      }>(sql`
        SELECT t.id, t.owner_id, t.created_date, t.task_subtype, t.type, t.subject, c.id AS case_id, rt.developer_name, c.parent_id, t.what_id,
               c.data->>'CaseNumber' AS case_number
          FROM sf_task t
          LEFT JOIN sf_case c ON c.id = t.what_id
          LEFT JOIN sf_record_type rt ON rt.id = c.record_type_id
         WHERE t.owner_id IN ${sfIds} AND NOT t.is_deleted AND t.created_date >= ${new Date(lo)} AND t.created_date < ${new Date(hi)}`)
    : [];

  const actionsBySf = new Map<string, Action[]>();
  for (const t of tasks) {
    const list = actionsBySf.get(t.owner_id) ?? [];
    list.push({
      id: t.id,
      at: new Date(t.created_date),
      kind: actionKind(t.task_subtype, t.type),
      category: actionCategory(t.developer_name, t.subject, Boolean(t.what_id?.startsWith(ACCOUNT_ID_PREFIX))),
      caseId: t.case_id,
      caseType: t.developer_name,
      positionId: t.parent_id,
      accountId: !t.case_id && t.what_id?.startsWith(ACCOUNT_ID_PREFIX) ? t.what_id : null,
      caseNumber: t.case_number,
    });
    actionsBySf.set(t.owner_id, list);
  }

  // Creating an Account (an employer) is an action too, for everyone: one "task" with the employer.
  const accounts = sfIds.length
    ? await run<{ id: string; created_by: string; created_date: Date | string }>(sql`
        SELECT a.id, a.data->>'CreatedById' AS created_by, a.created_date
          FROM sf_account a
         WHERE a.data->>'CreatedById' IN ${sfIds} AND NOT a.is_deleted
           AND a.created_date >= ${new Date(lo)} AND a.created_date < ${new Date(hi)}`)
    : [];
  for (const a of accounts) {
    const list = actionsBySf.get(a.created_by) ?? [];
    list.push({
      id: a.id,
      at: new Date(a.created_date),
      kind: "task",
      category: "employer",
      caseId: null,
      caseType: null,
      positionId: null,
      accountId: a.id,
      caseNumber: null,
      created: "account",
    });
    actionsBySf.set(a.created_by, list);
  }
  for (const list of actionsBySf.values()) list.sort((x, y) => x.at.getTime() - y.at.getTime());

  const inRange = (d: Date) => d.getTime() >= from.getTime() && d.getTime() < to.getTime();
  const employees: EmployeeWindows[] = people.map((p) => {
    const windows = mergeWindows(used.filter((e) => e.userId === p.id));
    // Just outside the range's days, an action counts only when one of the range's windows holds it.
    const actions = (p.sfUserId ? (actionsBySf.get(p.sfUserId) ?? []) : []).filter(
      (a) => inRange(a.at) || windows.some((w) => w.start.getTime() <= a.at.getTime() && a.at.getTime() <= w.end.getTime()),
    );
    const reconstructed = used.some((e) => e.userId === p.id && e.source === "manual" && e.note === RECONSTRUCTED_NOTE);
    const summary = summarizeWindows(windows, actions);
    let fit: FitPreview | null = null;
    if (reconstructed && summary.outside.total > 0) {
      const mine = reconstructedRows(used.filter((e) => e.userId === p.id));
      if (mine) {
        const r = fitWindows(mine, actions.filter((a) => inRange(a.at)).map((a) => a.at));
        if (r.covered) fit = { covered: r.covered, addedMinutes: r.addedMinutes, freedMinutes: r.freedMinutes, splits: r.splits, windowsBefore: mergeWindows(mine).length, windowsAfter: r.windows.length };
      }
    }
    return {
      id: p.id,
      name: p.name ?? p.sfName ?? p.email,
      active: p.active,
      sfLinked: Boolean(p.sfUserId),
      demo: windows.some((w) => w.demo),
      reconstructed,
      summary,
      fit,
    };
  });

  const positionIds = [...new Set(employees.flatMap((e) => e.summary.positions.map((x) => x.positionId)).filter((x): x is string => Boolean(x)))].slice(0, 500);
  const positionRows = positionIds.length
    ? await run<{ id: string; title: string | null; case_number: string | null }>(sql`
        SELECT p.id, coalesce(nullif(p.data->>'Position_cambium__c', ''), nullif(p.data->>'Position_Name__c', ''), nullif(p.data->>'Subject', '')) AS title,
               p.data->>'CaseNumber' AS case_number
          FROM sf_case p WHERE p.id IN ${positionIds}`)
    : [];
  // Every Case record type, so one with no time in the range still shows (with none).
  const recordTypes = await run<{ developer_name: string; name: string; is_active: boolean }>(sql`
    SELECT developer_name, name, is_active FROM sf_record_type WHERE sobject_type = 'Case' ORDER BY name`);
  return {
    employees,
    positions: new Map(positionRows.map((r) => [r.id, { title: r.title, caseNumber: r.case_number }])),
    recordTypes: recordTypes.map((r) => ({ key: r.developer_name, label: r.name, active: r.is_active })),
    demo: employees.some((e) => e.demo),
    reconstructed: employees.some((e) => e.reconstructed),
  };
}
