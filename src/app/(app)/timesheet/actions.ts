"use server";

import { revalidatePath } from "next/cache";
import { writeAudit } from "@/lib/audit";
import { addMyPeriods, cancelMyClock, deleteMyPeriod, requireSelfEmployee, startMyClock, stopMyClock, updateMyPeriod, type SaveResult } from "@/lib/staff/self";
import { MAX_PERIODS_PER_DAY, parseIsoDay } from "@/lib/staff/self-rules";

// The employee's own timesheet (docs/staff.md, "דיווח שעות עצמי"). Every action takes the employee from the
// signed-in session (requireSelfEmployee) and never from the form: the form carries only the day, the hours,
// the note and the id of one of the employee's own rows, and self.ts matches that id to them in SQL.
// The activity log records that a change was made, never the hours; those live in the edit log.

export type SelfActionState = { ok: boolean; message: string } | null;

const ID = /^\d{1,15}$/;
const str = (form: FormData, key: string) => String(form.get(key) ?? "");

function answer(r: SaveResult, done: string): SelfActionState {
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath("/timesheet");
  return { ok: true, message: r.changed ? done : "לא היה שינוי" };
}

/** Adds the periods typed for one day (from_0/to_0/note_0, from_1…). */
export async function addPeriods(_prev: SelfActionState, form: FormData): Promise<SelfActionState> {
  const me = await requireSelfEmployee();
  const workDate = parseIsoDay(str(form, "date"));
  if (!workDate) return { ok: false, message: "יש לבחור תאריך" };
  const inputs = Array.from({ length: MAX_PERIODS_PER_DAY }, (_, i) => ({ from: str(form, `from_${i}`), to: str(form, `to_${i}`), note: str(form, `note_${i}`) }));
  const r = await addMyPeriods(me, workDate, inputs);
  if (r.ok) void writeAudit(me.email, "timesheet.self_added", "self", { workDate, periods: r.changed });
  return answer(r, r.ok && r.changed > 1 ? `נשמרו ${r.changed} טווחי שעות` : "הדיווח נשמר");
}

/** Changes one of the employee's own periods. */
export async function updatePeriod(_prev: SelfActionState, form: FormData): Promise<SelfActionState> {
  const me = await requireSelfEmployee();
  const id = str(form, "id");
  const workDate = parseIsoDay(str(form, "date"));
  if (!ID.test(id)) return { ok: false, message: "הדיווח לא נמצא" };
  if (!workDate) return { ok: false, message: "יש לבחור תאריך" };
  const r = await updateMyPeriod(me, Number(id), workDate, { from: str(form, "from"), to: str(form, "to"), note: str(form, "note") });
  if (r.ok && r.changed) void writeAudit(me.email, "timesheet.self_updated", "self", { entry: Number(id) });
  return answer(r, "השינוי נשמר ונרשם בהיסטוריה");
}

/** Removes one of the employee's own periods. */
export async function deletePeriod(_prev: SelfActionState, form: FormData): Promise<SelfActionState> {
  const me = await requireSelfEmployee();
  const id = str(form, "id");
  if (!ID.test(id)) return { ok: false, message: "הדיווח לא נמצא" };
  const r = await deleteMyPeriod(me, Number(id));
  if (r.ok) void writeAudit(me.email, "timesheet.self_deleted", "self", { entry: Number(id) });
  return answer(r, "הטווח נמחק ונרשם בהיסטוריה");
}

/** The big button, first press: starts the employee's own clock. */
export async function startClock(_prev: SelfActionState, _form: FormData): Promise<SelfActionState> {
  const me = await requireSelfEmployee();
  const r = await startMyClock(me);
  if (r.ok && r.changed) void writeAudit(me.email, "timesheet.clock_started", "self");
  return answer(r, "השעון התחיל");
}

/** The big button, second press: the time since the start becomes a report (one per day), editable like any other. */
export async function stopClock(_prev: SelfActionState, _form: FormData): Promise<SelfActionState> {
  const me = await requireSelfEmployee();
  const r = await stopMyClock(me);
  if (r.ok) void writeAudit(me.email, "timesheet.clock_stopped", "self", { periods: r.changed });
  // Under a minute: the clock is closed and nothing is recorded, with no error (a press by mistake).
  if (r.ok && !r.changed) {
    revalidatePath("/timesheet");
    return { ok: true, message: "השעון נסגר. פחות מדקה, לא נרשם דבר" };
  }
  return answer(r, "הזמן נרשם בדיווחים");
}

/** Stops the clock without recording anything (pressed by mistake). */
export async function cancelClock(_prev: SelfActionState, _form: FormData): Promise<SelfActionState> {
  const me = await requireSelfEmployee();
  const r = await cancelMyClock(me);
  if (r.ok) void writeAudit(me.email, "timesheet.clock_cancelled", "self");
  return answer(r, "השעון בוטל, לא נרשם דבר");
}
