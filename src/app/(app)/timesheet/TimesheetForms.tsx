"use client";

import { type ComponentProps, type ReactNode, useActionState, useEffect, useRef, useState } from "react";
import { buttonClass, smallFieldClass } from "@/components/ui";
import { addPeriods, cancelClock, deletePeriod, startClock, stopClock, updatePeriod, type SelfActionState } from "./actions";

const MAX_ROWS = 8;

/** A new day's first period starts as a usual working day, so most reports need no change at all. */
const DEFAULT_FROM = "09:00";
const DEFAULT_TO = "17:00";

const pad = (n: number) => String(n).padStart(2, "0");
const MINUTES = Array.from({ length: 12 }, (_, i) => pad(i * 5));
const selectClass =
  "h-9 w-[4.4rem] cursor-pointer appearance-none rounded-full border border-field bg-white ps-3 pe-7 text-sm text-ink hover:border-accent focus:outline-hidden focus:ring-2 focus:ring-accent disabled:cursor-not-allowed disabled:opacity-60";

/** A list of choices with a clear arrow of its own: the browser's arrow is small and sits on the value. */
function Select({ children, ...props }: ComponentProps<"select">) {
  return (
    <span className="relative inline-flex">
      <select {...props} className={selectClass}>
        {children}
      </select>
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-accent" fill="currentColor">
        <path d="M5.2 7.2a1 1 0 0 1 1.4 0L10 10.6l3.4-3.4a1 1 0 1 1 1.4 1.4l-4.1 4.1a1 1 0 0 1-1.4 0L5.2 8.6a1 1 0 0 1 0-1.4Z" />
      </svg>
    </span>
  );
}
const dateClass = `${smallFieldClass} w-[9.5rem]`;
const noteClass = `${smallFieldClass} w-full min-w-0`;

/** Always mounted, so the result is announced when it arrives. */
function Status({ state, className = "" }: { state: SelfActionState; className?: string }) {
  return (
    <p role="status" className={`text-sm ${state && !state.ok ? "text-danger" : "text-success"} ${className}`}>
      {state?.message ?? ""}
    </p>
  );
}

/**
 * An hour as two short lists, hours 00–23 (24 for an end: midnight) and minutes in fives, always on a
 * 24-hour clock: the browser's own time field follows the device's locale and may show AM/PM. The
 * value travels as HH:MM in a hidden field; empty until an hour is picked. A stored minute that is not
 * a multiple of five (imported reports) stays on the list.
 */
function TimeSelect({ id, name, label, initial, end = false, autoFocus = false, form }: { id: string; name: string; label: string; initial: string; end?: boolean; autoFocus?: boolean; form?: string }) {
  const [h0 = "", m0 = ""] = initial ? initial.split(":") : [];
  const [hour, setHour] = useState(h0);
  const [minute, setMinute] = useState(m0 || "00");
  const hours = Array.from({ length: end ? 25 : 24 }, (_, i) => pad(i));
  const minutes = MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort();
  const value = hour ? `${hour}:${hour === "24" ? "00" : minute}` : "";
  return (
    <span className="inline-flex items-center gap-1" dir="ltr" role="group" aria-label={label}>
      <Select id={id} aria-label={`${label} · שעה`} value={hour} autoFocus={autoFocus} onChange={(e) => setHour(e.target.value)}>
        <option value="">--</option>
        {hours.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </Select>
      <span aria-hidden="true" className="font-bold">:</span>
      <Select aria-label={`${label} · דקות`} value={hour === "24" ? "00" : minute} disabled={hour === "24"} onChange={(e) => setMinute(e.target.value)}>
        {minutes.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </Select>
      <input type="hidden" name={name} value={value} form={form} />
    </span>
  );
}

/* ------------------------------------------------------------------ start / stop */

const CLOCK_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function elapsedLabel(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/**
 * The big button: "התחלה" starts a clock, "סיום" turns the time since then into a report (one per day, split at
 * midnight) that lands in the list below and is edited like any other. The clock lives on the server, so it
 * keeps running when the page or the phone is closed. "ביטול" drops a clock started by mistake.
 */
export function ClockButton({ startedAt }: { startedAt: string | null }) {
  const [startState, startAction, starting] = useActionState<SelfActionState, FormData>(startClock, null);
  const [stopState, stopAction, stopping] = useActionState<SelfActionState, FormData>(stopClock, null);
  const [cancelState, cancelAction, cancelling] = useActionState<SelfActionState, FormData>(cancelClock, null);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!startedAt) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);

  // The message of the button pressed last (start, stop and cancel each keep their own answer).
  const [last, setLast] = useState<"start" | "stop" | "cancel" | null>(null);
  const state = last === "start" ? startState : last === "stop" ? stopState : last === "cancel" ? cancelState : null;
  const big = "inline-flex min-h-16 min-w-52 items-center justify-center gap-3 rounded-full px-10 text-xl font-bold text-white shadow-md transition-colors focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-offset-2 disabled:opacity-60";

  return (
    <div className="flex flex-col items-center gap-2 py-2 text-center">
      {startedAt ? (
        <>
          <form action={stopAction} onSubmit={() => setLast("stop")}>
            <button type="submit" disabled={stopping} className={`${big} bg-accent-dark hover:bg-accent focus-visible:ring-accent`}>
              <span aria-hidden="true" className="size-4 rounded-sm bg-white" />
              {stopping ? "רושם…" : "סיום"}
            </button>
          </form>
          <p className="text-sm">
            התחלת ב-<strong dir="ltr">{CLOCK_TIME.format(new Date(startedAt))}</strong>
            {now != null ? (
              <>
                {" · "}
                <span className="tabular-nums" dir="ltr" aria-hidden="true">
                  {elapsedLabel(now - Date.parse(startedAt))}
                </span>
              </>
            ) : null}
          </p>
          <form
            action={cancelAction}
            onSubmit={(e) => {
              if (!window.confirm("לבטל את השעון בלי לרשום את הזמן?")) e.preventDefault();
              else setLast("cancel");
            }}
          >
            <button type="submit" disabled={cancelling} className={buttonClass("quiet", "sm")}>
              ביטול השעון בלי לרשום
            </button>
          </form>
        </>
      ) : (
        <>
          <form action={startAction} onSubmit={() => setLast("start")}>
            <button type="submit" disabled={starting} className={`${big} bg-brand hover:bg-brand-hover focus-visible:ring-brand`}>
              {/* The play sign points right in every language, like on any player. */}
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="currentColor">
                <path d="M6 3.5v13l11-6.5L6 3.5Z" />
              </svg>
              {starting ? "מתחיל…" : "התחלה"}
            </button>
          </form>
          <p className="text-sm text-muted">לוחצים בתחילת העבודה, ו״סיום״ בסופה. הזמן נרשם בדיווחים ואפשר לערוך אותו.</p>
        </>
      )}
      <Status state={state} />
    </div>
  );
}

/* ------------------------------------------------------------------ new report */

/** One line: from, to and a note. The first line of a new day starts at 09:00–17:00. */
function NewLine({ index, first }: { index: number; first: boolean }) {
  const k = `_${index}`;
  return (
    <>
      <span className="flex items-center gap-1.5 text-sm">
        <span className="text-xs text-muted sm:sr-only">מ-</span>
        <TimeSelect id={`from-new${k}`} name={`from${k}`} label={`משעה${index ? ` (טווח ${index + 1})` : ""}`} initial={first ? DEFAULT_FROM : ""} />
      </span>
      <span className="flex items-center gap-1.5 text-sm">
        <span className="text-sm font-medium text-muted">עד</span>
        <TimeSelect id={`to-new${k}`} name={`to${k}`} label={`עד שעה${index ? ` (טווח ${index + 1})` : ""}`} initial={first ? DEFAULT_TO : ""} end />
      </span>
      <input name={`note${k}`} maxLength={500} placeholder="הערה" aria-label={`הערה${index ? ` (טווח ${index + 1})` : ""}`} className={`${noteClass} basis-full sm:basis-auto`} />
    </>
  );
}

/** A new report on one line, like a row of the sheet: day, from, to, note, save. More periods on the same day add lines. */
export function AddDayForm({ today, minDay }: { today: string; minDay: string }) {
  const [state, action, pending] = useActionState<SelfActionState, FormData>(addPeriods, null);
  const [rows, setRows] = useState(1);
  const [generation, setGeneration] = useState(0);
  const lastState = useRef<SelfActionState>(null);
  // After a successful save the form starts over (one line at 09:00–17:00), keeping the message.
  useEffect(() => {
    if (state && state !== lastState.current && state.ok) {
      setRows(1);
      setGeneration((g) => g + 1);
    }
    lastState.current = state;
  }, [state]);

  return (
    <form action={action} key={generation} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:grid sm:grid-cols-[auto_auto_auto_minmax(8rem,1fr)_auto]">
        <div className="basis-full sm:basis-auto">
          <input name="date" type="date" required defaultValue={today} max={today} min={minDay} aria-label="תאריך" className={dateClass} dir="ltr" />
        </div>
        {Array.from({ length: rows }, (_, i) => (
          <NewLineRow key={i} index={i} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pending} className={buttonClass("primary", "sm")}>
          {pending ? "שומר…" : "שמירה"}
        </button>
        {rows < MAX_ROWS ? (
          <button type="button" onClick={() => setRows((n) => n + 1)} className={buttonClass("quiet", "sm")}>
            + טווח נוסף באותו יום
          </button>
        ) : null}
        {rows > 1 ? (
          <button type="button" onClick={() => setRows((n) => n - 1)} className={buttonClass("quiet", "sm")}>
            הסרת הטווח האחרון
          </button>
        ) : null}
        <Status state={state} />
      </div>
    </form>
  );
}

/** Lines after the first sit under the day, its cell left empty on wide screens. */
function NewLineRow({ index }: { index: number }) {
  return (
    <>
      {index > 0 ? <span className="hidden sm:block" aria-hidden="true" /> : null}
      <NewLine index={index} first={index === 0} />
      <span className="hidden sm:block" aria-hidden="true" />
    </>
  );
}

/* ------------------------------------------------------------- stored reports */

export interface SheetRow {
  id: number;
  workDate: string;
  /** "ג׳ 1.12" */
  dayText: string;
  from: string;
  to: string;
  hours: string;
  note: string;
}

type Field = "date" | "from" | "to" | "note";
const FIELD_LABEL: Record<Field, string> = { date: "תאריך", from: "משעה", to: "עד שעה", note: "הערה" };
/** The short label a phone shows before a value (wide screens have the heading row instead). */
const PHONE_LABEL: Record<Field, string> = { date: "", from: "מ-", to: "עד", note: "" };

function Pencil() {
  return (
    <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="currentColor">
      <path d="M13.6 2.6a2 2 0 0 1 2.8 0l1 1a2 2 0 0 1 0 2.8l-9.7 9.7-4.2 1.1 1.1-4.2 9-9.4Zm1.4 1.4-9 9.4-.5 1.7 1.7-.5 9-9.3-1.2-1.3Z" />
    </svg>
  );
}

function Trash() {
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" fill="currentColor">
      <path d="M8 2h4a1 1 0 0 1 1 1v1h4v2H3V4h4V3a1 1 0 0 1 1-1Zm-3 5h10l-.8 10.1a1 1 0 0 1-1 .9H6.8a1 1 0 0 1-1-.9L5 7Zm3 2v7h1.5V9H8Zm2.5 0v7H12V9h-1.5Z" />
    </svg>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 10.5 8.5 14.5 15.5 6" />
    </svg>
  );
}

/** Save: filled, so it reads at a glance as the way to keep the change. */
const saveButton =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-brand text-white shadow-sm hover:bg-brand-hover focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-50";
const cancelButton =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-field bg-white text-muted hover:text-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

const iconButton = "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-accent/10 hover:text-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

/**
 * One stored period as one line of the sheet. Each of its four fields has a pencil: it turns that field
 * alone into a field to change, in place, with save and cancel; the other values go along unchanged.
 * Every change and deletion lands in the edit history.
 */
function EntryRow({ row, minDay, today }: { row: SheetRow; minDay: string; today: string }) {
  const [editing, setEditing] = useState<Field | null>(null);
  const [editState, editAction, saving] = useActionState<SelfActionState, FormData>(updatePeriod, null);
  const [deleteState, deleteAction, deleting] = useActionState<SelfActionState, FormData>(deletePeriod, null);
  const lastEdit = useRef<SelfActionState>(null);
  useEffect(() => {
    if (editState && editState !== lastEdit.current && editState.ok) setEditing(null);
    lastEdit.current = editState;
  }, [editState]);

  const label = `${row.dayText} ${row.from}–${row.to}`;
  const formId = `edit-${row.id}`;

  const cell = (field: Field, shown: ReactNode, editor: ReactNode, className = "") => (
    // While open, a field takes the phone's whole line (the next fields move down); wide screens keep one row.
    <div className={`flex min-w-0 items-center ${editing === field ? "col-span-3 gap-2 py-1 md:col-span-1" : `gap-1 ${className}`}`}>
      {PHONE_LABEL[field] ? <span className="text-xs text-muted md:hidden">{PHONE_LABEL[field]}</span> : <span className="sr-only md:hidden">{FIELD_LABEL[field]}:</span>}
      {editing === field ? (
        <>
          {editor}
          <button key="save" type="submit" form={formId} disabled={saving} className={saveButton} aria-label={`שמירת ${FIELD_LABEL[field]} · ${label}`}>
            <Check />
          </button>
          <button key="cancel" type="button" onClick={() => setEditing(null)} className={cancelButton} aria-label={`ביטול העריכה · ${label}`}>
            ✕
          </button>
        </>
      ) : (
        <>
          <span className="min-w-0 break-words">{shown}</span>
          {/* Its own key: reusing this element as the save button inside the same click would submit the form. */}
          <button key="pencil" type="button" onClick={() => setEditing(field)} className={iconButton} aria-label={`עריכת ${FIELD_LABEL[field]} · ${label}`}>
            <Pencil />
          </button>
        </>
      )}
    </div>
  );

  return (
    <li className="grid grid-cols-[1fr_1fr_auto] items-center gap-x-2 border-b border-line py-1.5 text-sm md:col-span-6 md:grid-cols-subgrid md:gap-x-5">
      <form id={formId} action={editAction} className="hidden">
        <input type="hidden" name="id" value={row.id} />
        {editing !== "date" ? <input type="hidden" name="date" value={row.workDate} /> : null}
        {editing !== "from" ? <input type="hidden" name="from" value={row.from} /> : null}
        {editing !== "to" ? <input type="hidden" name="to" value={row.to} /> : null}
        {editing !== "note" ? <input type="hidden" name="note" value={row.note} /> : null}
      </form>
      {cell(
        "date",
        <span className="font-medium">{row.dayText}</span>,
        <input form={formId} name="date" type="date" required defaultValue={row.workDate} max={today} min={minDay} aria-label={`תאריך · ${label}`} autoFocus className={`${smallFieldClass} w-[9.5rem]`} dir="ltr" />,
        "col-span-2 md:col-span-1",
      )}
      {cell("from", <span dir="ltr">{row.from}</span>, <TimeSelect form={formId} id={`${formId}-from`} name="from" label={`משעה · ${label}`} initial={row.from} autoFocus />)}
      {cell("to", <span dir="ltr">{row.to}</span>, <TimeSelect form={formId} id={`${formId}-to`} name="to" label={`עד שעה · ${label}`} initial={row.to} end autoFocus />)}
      <div className="flex items-center gap-1">
        <span className="tabular-nums" dir="ltr">
          {row.hours}
        </span>
        <span className="text-xs text-muted md:hidden">שעות</span>
      </div>
      {cell(
        "note",
        row.note ? row.note : <span className="text-muted">—</span>,
        <input form={formId} name="note" maxLength={500} defaultValue={row.note} aria-label={`הערה · ${label}`} autoFocus className={noteClass} />,
        "col-span-3 md:col-span-1",
      )}
      <form
        action={deleteAction}
        className="col-start-3 row-start-1 justify-self-end md:col-start-auto md:row-start-auto"
        onSubmit={(e) => {
          if (!window.confirm(`למחוק את הטווח ${label}? המחיקה תירשם בהיסטוריית העריכות`)) e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={row.id} />
        <button type="submit" disabled={deleting} className={`${iconButton} hover:text-danger`} aria-label={`מחיקה · ${label}`}>
          <Trash />
        </button>
      </form>
      <Status state={editState} className="col-span-3 empty:hidden md:col-span-6" />
      <Status state={deleteState} className="col-span-3 empty:hidden md:col-span-6" />
    </li>
  );
}

/** The month's reports as one compact sheet: a line per period, newest day first. */
export function EntriesSheet({ rows, minDay, today }: { rows: SheetRow[]; minDay: string; today: string }) {
  return (
    <div className="rounded-card border border-line bg-white px-3 md:grid md:grid-cols-[auto_auto_auto_auto_minmax(8rem,1fr)_auto] md:gap-x-5 md:px-4">
      <div aria-hidden="true" className="hidden border-b border-line py-2 text-xs font-medium text-muted md:col-span-6 md:grid md:grid-cols-subgrid">
        <span>תאריך</span>
        <span>משעה</span>
        <span>עד שעה</span>
        <span>שעות</span>
        <span>הערה</span>
        <span />
      </div>
      <ul aria-label="הדיווחים בחודש" className="md:col-span-6 md:grid md:grid-cols-subgrid [&>li:last-child]:border-b-0">
        {rows.map((r) => (
          <EntryRow key={r.id} row={r} minDay={minDay} today={today} />
        ))}
      </ul>
    </div>
  );
}
