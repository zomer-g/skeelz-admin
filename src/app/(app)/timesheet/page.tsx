import type { Metadata } from "next";
import Link from "next/link";
import { Card, PageHeader, Table, formatDateTime } from "@/components/ui";
import { pageAuth } from "@/lib/auth/guard";
import type { SelfEntrySnapshot } from "@/lib/db/schema";
import { listMyEntries, listMyLog, selfEmployee, type LogRow, type SelfEntry } from "@/lib/staff/self";
import { MAX_DAYS_BACK, dayMinus, hoursLabel, israelTime, israelToday, periodMinutes, pickMonth, recentMonths } from "@/lib/staff/self-rules";
import { dayLabel, monthLabel } from "../staff/format";
import { AddDayForm, PeriodActions } from "./TimesheetForms";

export const metadata: Metadata = { title: "דיווח שעות" };
export const dynamic = "force-dynamic";

const WEEKDAY = new Intl.DateTimeFormat("he-IL", { weekday: "long", timeZone: "UTC" });
const weekday = (day: string) => WEEKDAY.format(new Date(`${day}T12:00:00Z`));
const ACTION_LABEL: Record<LogRow["action"], string> = { created: "נוסף", updated: "שונה", deleted: "נמחק" };

function SnapshotText({ s }: { s: SelfEntrySnapshot | null }) {
  if (!s) return <span className="text-muted">—</span>;
  return (
    <span>
      {dayLabel(s.workDate)}{" "}
      <span dir="ltr">
        {s.from}–{s.to}
      </span>
      {s.note ? <span className="block text-muted">{s.note}</span> : null}
    </span>
  );
}

/**
 * The employee's own timesheet (docs/staff.md, "דיווח שעות עצמי"): every signed-in user linked to a
 * Salesforce user reports their hours here and sees only their own reports and edit history. Nothing on
 * this page reads another person's rows: self.ts takes the employee from the session, never from the URL.
 */
export default async function TimesheetPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month: asked } = await searchParams;
  const auth = await pageAuth("viewer", `/timesheet${asked ? `?month=${encodeURIComponent(asked)}` : ""}`);
  if (!auth.ok) return auth.render;
  const access = await selfEmployee(auth.user);

  if (!access.ok) {
    return (
      <>
        <PageHeader title="דיווח שעות" />
        <Card title="אין עדיין דיווח שעות בחשבון הזה">
          <p className="text-sm">
            דיווח השעות פתוח לעובדים שהחשבון שלהם מקושר למשתמש Salesforce. החשבון שלך עוד לא מקושר, ולכן אין כאן טופס. מנהל/ת עובדים מקשר/ת עובדים בניהול › קישור עובדים. אחרי הקישור הדיווח
            יופיע כאן.
          </p>
        </Card>
      </>
    );
  }

  const { me } = access;
  const today = israelToday();
  const minDay = dayMinus(today, MAX_DAYS_BACK);
  const months = recentMonths(today);
  const month = pickMonth(asked, months);
  const [entries, log] = await Promise.all([listMyEntries(me, month), listMyLog(me, month)]);

  const byDay = new Map<string, SelfEntry[]>();
  for (const e of entries) byDay.set(e.workDate, [...(byDay.get(e.workDate) ?? []), e]);
  const days = [...byDay.keys()].sort().reverse();
  const monthMinutes = entries.reduce((t, e) => t + periodMinutes(e), 0);

  return (
    <>
      <PageHeader title="דיווח שעות" subtitle="השעות שלך, יום אחרי יום. רק את/ה ומנהלי העובדים רואים אותן" />

      <div className="flex flex-col gap-8">
        <Card title="דיווח חדש">
          <p className="mb-4 text-sm text-muted">
            בוחרים יום, משעה עד שעה (שעון ישראל) והערה. ביום עם הפסקה מוסיפים טווח שני. אפשר לדווח על היום ועל ימים שעברו, לא על ימים שעוד לא הגיעו. כל שינוי ומחיקה אחר כך נשמרים בהיסטוריית העריכות למטה.
          </p>
          <AddDayForm today={today} minDay={minDay} />
        </Card>

        <section aria-labelledby="month-heading" className="flex flex-col gap-4">
          <h2 id="month-heading" className="text-xl font-bold">
            הדיווחים שלך · {monthLabel(month)}
          </h2>
          <nav aria-label="חודש" className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
            {months.map((m) => (
              <Link
                key={m}
                href={`/timesheet?month=${m}`}
                aria-current={m === month ? "page" : undefined}
                className={`shrink-0 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium ${m === month ? "bg-accent text-white" : "bg-panel text-ink hover:bg-accent/10"}`}
              >
                {monthLabel(m)}
              </Link>
            ))}
          </nav>
          <p className="text-sm" role="status">
            {entries.length ? (
              <>
                סה״כ בחודש: <strong>{hoursLabel(monthMinutes)}</strong> שעות ב-{days.length} ימים
              </>
            ) : (
              "אין דיווחים בחודש הזה."
            )}
          </p>

          {days.map((day) => {
            const list = byDay.get(day) ?? [];
            const total = list.reduce((t, e) => t + periodMinutes(e), 0);
            return (
              <Card key={day} title={`${weekday(day)} ${dayLabel(day)} · ${hoursLabel(total)} שעות`} level={3} tone="accent-light">
                <ul className="flex flex-col divide-y divide-line">
                  {list.map((e) => {
                    const from = israelTime(e.start, e.workDate);
                    const to = israelTime(e.end, e.workDate);
                    const label = `${dayLabel(day)} ${from}–${to}`;
                    return (
                      <li key={e.id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="font-medium">
                            <span dir="ltr">
                              {from}–{to}
                            </span>{" "}
                            <span className="text-sm text-muted">({hoursLabel(periodMinutes(e))} שעות)</span>
                          </p>
                          <p className="break-words text-sm text-muted">{e.note ?? "בלי הערה"}</p>
                        </div>
                        <PeriodActions id={e.id} workDate={e.workDate} from={from === "24:00" ? "23:59" : from} to={to === "24:00" ? "23:59" : to} note={e.note ?? ""} label={label} minDay={minDay} today={today} />
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })}
        </section>

        <Card title="היסטוריית העריכות">
          <p className="mb-4 text-sm text-muted">
            כל הוספה, שינוי ומחיקה של ימים בחודש הזה: מתי, מי, ומה היה לפני ואחרי. ההיסטוריה לא ניתנת לשינוי או למחיקה, גם לא על ידי מנהלי המערכת.
          </p>
          <Table head={["מתי", "פעולה", "לפני", "אחרי", "על ידי"]} caption="היסטוריית העריכות בחודש" empty={log.length ? undefined : "אין עריכות בחודש הזה."}>
            {log.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2 text-sm whitespace-nowrap">{formatDateTime(r.at)}</td>
                <td className="px-3 py-2 text-sm">{ACTION_LABEL[r.action]}</td>
                <td className="px-3 py-2 text-sm">
                  <SnapshotText s={r.before} />
                </td>
                <td className="px-3 py-2 text-sm">
                  <SnapshotText s={r.after} />
                </td>
                <td className="px-3 py-2 text-sm break-all">{r.actorEmail === me.email ? "את/ה" : r.actorEmail}</td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
