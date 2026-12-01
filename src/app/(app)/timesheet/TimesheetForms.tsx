"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { buttonClass, smallFieldClass } from "@/components/ui";
import { addPeriods, deletePeriod, updatePeriod, type SelfActionState } from "./actions";

const MAX_ROWS = 8;
const noteClass =
  "min-h-9 w-full rounded-card border border-field bg-white px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-hidden focus:ring-2 focus:ring-accent";

/** Always mounted, so the result is announced when it arrives. */
function Status({ state }: { state: SelfActionState }) {
  return (
    <p role="status" className={`text-sm ${state && !state.ok ? "text-danger" : "text-success"}`}>
      {state?.message ?? ""}
    </p>
  );
}

function PeriodFields({ index, label, from = "", to = "", note = "", suffix = "" }: { index?: number; label: string; from?: string; to?: string; note?: string; suffix?: string }) {
  const k = index == null ? "" : `_${index}`;
  const id = `${suffix}${k}`;
  return (
    <fieldset className="flex flex-col gap-2 rounded-card border border-line bg-white p-3">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1 text-sm" htmlFor={`from${id}`}>
          <span>משעה</span>
          <input id={`from${id}`} name={`from${k}`} type="time" step={60} defaultValue={from} className={`${smallFieldClass} w-32`} dir="ltr" />
        </label>
        <label className="flex flex-col gap-1 text-sm" htmlFor={`to${id}`}>
          <span>עד שעה</span>
          <input id={`to${id}`} name={`to${k}`} type="time" step={60} defaultValue={to} className={`${smallFieldClass} w-32`} dir="ltr" />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm" htmlFor={`note${id}`}>
        <span>הערה</span>
        <textarea id={`note${id}`} name={`note${k}`} rows={2} maxLength={500} defaultValue={note} placeholder="במה עבדת, עבודה מהבית…" className={noteClass} />
      </label>
    </fieldset>
  );
}

/** A new report: a day and one or more periods on it. */
export function AddDayForm({ today, minDay }: { today: string; minDay: string }) {
  const [state, action, pending] = useActionState<SelfActionState, FormData>(addPeriods, null);
  const [rows, setRows] = useState(1);
  const [generation, setGeneration] = useState(0);
  const lastState = useRef<SelfActionState>(null);
  // After a successful save the form starts over (one empty period), keeping the message.
  useEffect(() => {
    if (state && state !== lastState.current && state.ok) {
      setRows(1);
      setGeneration((g) => g + 1);
    }
    lastState.current = state;
  }, [state]);

  return (
    <form action={action} key={generation} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm" htmlFor="self-date">
        <span className="font-medium">תאריך</span>
        <input id="self-date" name="date" type="date" required defaultValue={today} max={today} min={minDay} className={`${smallFieldClass} w-44`} dir="ltr" />
      </label>
      {Array.from({ length: rows }, (_, i) => (
        <PeriodFields key={i} index={i} suffix="new" label={rows > 1 ? `טווח ${i + 1}` : "טווח שעות"} />
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={buttonClass("primary", "sm")}>
          {pending ? "שומר…" : "שמירה"}
        </button>
        {rows < MAX_ROWS ? (
          <button type="button" onClick={() => setRows((n) => n + 1)} className={buttonClass("secondary", "sm")}>
            הוספת טווח שעות באותו יום
          </button>
        ) : null}
        {rows > 1 ? (
          <button type="button" onClick={() => setRows((n) => n - 1)} className={buttonClass("quiet", "sm")}>
            הסרת הטווח האחרון
          </button>
        ) : null}
      </div>
      <Status state={state} />
    </form>
  );
}

/** One stored period: edit (its day, hours and note) or delete. Both are kept in the edit history. */
export function PeriodActions({ id, workDate, from, to, note, label, minDay, today }: { id: number; workDate: string; from: string; to: string; note: string; label: string; minDay: string; today: string }) {
  const [editState, editAction, saving] = useActionState<SelfActionState, FormData>(updatePeriod, null);
  const [deleteState, deleteAction, deleting] = useActionState<SelfActionState, FormData>(deletePeriod, null);
  return (
    <div className="flex flex-col gap-2">
      <details className="group">
        <summary className={`${buttonClass("quiet", "sm")} cursor-pointer list-none`}>
          עריכה<span className="sr-only"> · {label}</span>
        </summary>
        <form action={editAction} className="mt-2 flex flex-col gap-3">
          <input type="hidden" name="id" value={id} />
          <label className="flex flex-col gap-1 text-sm" htmlFor={`date-${id}`}>
            <span>תאריך</span>
            <input id={`date-${id}`} name="date" type="date" required defaultValue={workDate} max={today} min={minDay} className={`${smallFieldClass} w-44`} dir="ltr" />
          </label>
          <PeriodFields label="טווח שעות" from={from} to={to} note={note} suffix={`e${id}`} />
          <div>
            <button type="submit" disabled={saving} className={buttonClass("primary", "sm")}>
              {saving ? "שומר…" : "שמירת השינוי"}
            </button>
          </div>
        </form>
      </details>
      <form
        action={deleteAction}
        onSubmit={(e) => {
          if (!window.confirm(`למחוק את הטווח ${label}? המחיקה תירשם בהיסטוריית העריכות`)) e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={id} />
        <button type="submit" disabled={deleting} className={buttonClass("danger", "sm")}>
          {deleting ? "מוחק…" : "מחיקה"}
          <span className="sr-only"> · {label}</span>
        </button>
      </form>
      <Status state={editState} />
      <Status state={deleteState} />
    </div>
  );
}
