import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BarList } from "@/components/dashboard/BarList";
import { Badge, Card, formatDateTime, PageHeader, Table } from "@/components/ui";
import { pageAuthStaff } from "@/lib/auth/guard";
import { loadEmployeeHours, loadEmployeeTimesheet, loadOwnedCases, loadSfActivity } from "@/lib/staff/data";
import { loadSelfEditLog, RECONSTRUCTED_NOTE } from "@/lib/staff/timesheet";
import { dayLabel, fmtCount, fmtHours, monthLabel } from "../format";

export const metadata: Metadata = { title: "שעות עובד" };
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const SF_KIND = { email: "מייל", call: "שיחה", task: "משימה" } as const;
const SOURCE_LABEL: Record<string, string> = { self: "דיווח עצמי", sheet: "דוח שהוגש", api: "מערכת שעות", manual: "הזנה ידנית", demo: "דמו" };
const TIME = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit" });

const EDIT_LABEL: Record<string, string> = { created: "נוסף", updated: "שונה", deleted: "נמחק" };
/** A self-reported period as the edit log keeps it: "3.11.2026 09:00–13:30 · note". */
const snapshotText = (s: { workDate: string; from: string; to: string; note: string | null } | null) =>
  s ? `${dayLabel(s.workDate)} ${s.from}–${s.to}${s.note ? ` · ${s.note}` : ""}` : "—";

/** The last Israel day of a month, "2026-10" → "2026-10-31". */
const lastDay = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/** One employee's hours: staff managers only (docs/staff.md). The audit log records the view, never the hours. */
export default async function EmployeeHoursPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string }> }) {
  const [{ id }, { month = "" }] = await Promise.all([params, searchParams]);
  const auth = await pageAuthStaff(`/staff/${id}${month ? `?month=${encodeURIComponent(month)}` : ""}`);
  if (!auth.ok) return auth.render;
  if (!UUID_RE.test(id)) notFound();

  const data = await loadEmployeeHours(id, month);
  if (!data) notFound();
  const { person, byMonth, months, summary, tasks } = data;
  const sf = data.month ? byMonth.find((m) => m.month === data.month) : null;
  const [[activity, owned], sheet, edits] = await Promise.all([
    person.sfUserId
      ? Promise.all([loadSfActivity(person.sfUserId, data.month), loadOwnedCases([person], data.month).then((m) => m.get(person.id) ?? [])])
      : Promise.resolve([null, null] as const),
    loadEmployeeTimesheet(person.id, data.month, RECONSTRUCTED_NOTE),
    loadSelfEditLog(person.id, data.month),
  ]);
  const sheetMonth = data.month ? sheet.byMonth.get(data.month) : undefined;
  const sheetAll = [...sheet.byMonth.values()].reduce((t, m) => t + m.hours, 0);
  const sheetHours = data.month ? (sheetMonth?.hours ?? 0) : sheetAll;
  const sheetReconstructed = data.month ? Boolean(sheetMonth?.reconstructed) : [...sheet.byMonth.values()].some((m) => m.reconstructed);
  const title = person.name ?? person.sfName ?? person.email;
  const period = data.month ? monthLabel(data.month) : "כל התקופה";

  return (
    <>
      <PageHeader title={`שעות · ${title}`} subtitle={`${period}. משימות ושעות ממאנדיי, מיילים ושיחות מ-Salesforce`} />
      <p className="mb-6">
        <Link href="/staff" className="text-sm font-medium text-accent-dark underline underline-offset-4">
          חזרה לרשימת העובדים
        </Link>
      </p>

      {(!person.mondayUserId && !sheet.byMonth.size) || !person.sfUserId ? (
        <p className="mb-6 rounded-card bg-panel px-4 py-3 text-sm" role="status">
          {!person.mondayUserId && !person.sfUserId
            ? "העובד לא מקושר למאנדיי ולא ל-Salesforce."
            : !person.mondayUserId
              ? "העובד לא מקושר למשתמש מאנדיי ואין לו דוח שעות, ולכן אין לו שעות."
              : "העובד לא מקושר למשתמש Salesforce, ולכן אין לו מיילים ושיחות."}{" "}
          את הקישור מגדירים בניהול › קישור עובדים.
        </p>
      ) : null}

      <nav aria-label="חודש" className="mb-6 flex flex-wrap gap-2">
        {[...months, "all"].map((m) => {
          const active = (data.month ?? "all") === m;
          return (
            <Link
              key={m}
              href={`/staff/${id}?month=${m}`}
              aria-current={active ? "page" : undefined}
              className={`rounded-full px-4 py-1.5 text-sm font-medium ${active ? "bg-accent text-white" : "bg-panel text-ink hover:bg-accent/10"}`}
            >
              {m === "all" ? "הכול" : monthLabel(m)}
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-col gap-8">
        <Card title={`סיכום · ${period}`}>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {person.mondayUserId || !sheetHours ? (
              <div>
                <dt className="text-sm text-muted">שעות (מאנדיי)</dt>
                <dd className="text-3xl font-bold">{fmtHours(summary.hours)}</dd>
              </div>
            ) : null}
            {sheetHours ? (
              <div>
                <dt className="text-sm text-muted">שעות (דוח שעות){sheetReconstructed ? " · שחזור" : ""}</dt>
                <dd className="text-3xl font-bold">{fmtHours(sheetHours)}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-sm text-muted">משימות מאנדיי</dt>
              <dd className="text-3xl font-bold">{summary.tasks}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">משימות בלי שעות</dt>
              <dd className="text-3xl font-bold">{summary.withoutHours}</dd>
            </div>
            {sf ? (
              <>
                <div>
                  <dt className="text-sm text-muted">משימות Salesforce</dt>
                  <dd className="text-3xl font-bold">{fmtCount(sf.sfTasks)}</dd>
                </div>
                <div>
                  <dt className="text-sm text-muted">מיילים</dt>
                  <dd className="text-3xl font-bold">{fmtCount(sf.sfEmails)}</dd>
                </div>
                <div>
                  <dt className="text-sm text-muted">שיחות</dt>
                  <dd className="text-3xl font-bold">{fmtCount(sf.sfCalls)}</dd>
                </div>
              </>
            ) : null}
          </dl>
          {summary.withoutHours || summary.withoutDate ? (
            <p className="mt-4 text-sm text-muted">
              משימה שנסגרה בלי שעות נספרת כמשימה ולא כשעות. משימה בלי תאריך ביצוע לא שייכת לאף חודש, ומופיעה רק תחת &quot;הכול&quot;
              {summary.withoutDate ? ` (${summary.withoutDate} כאלה)` : ""}.
            </p>
          ) : null}
        </Card>

        <Card title="לפי חודש" level={2}>
          <Table head={["חודש", "שעות (מאנדיי)", "שעות (דוח שעות)", "משימות מאנדיי", "משימות Salesforce", "מיילים", "שיחות", "סה״כ משימות"]}>
            {byMonth.map((m) => (
              <tr key={m.month}>
                <td className="px-3 py-2">
                  <Link href={`/staff/${id}?month=${m.month}`} className="text-accent-dark underline underline-offset-4">
                    {monthLabel(m.month)}
                  </Link>
                </td>
                <td className="px-3 py-2 tabular-nums">{person.mondayUserId ? fmtHours(m.hours) : "—"}</td>
                <td className="px-3 py-2 tabular-nums">
                  {sheet.byMonth.get(m.month) ? `${fmtHours(sheet.byMonth.get(m.month)!.hours)}${sheet.byMonth.get(m.month)!.reconstructed ? " (שחזור)" : ""}` : "—"}
                </td>
                <td className="px-3 py-2 tabular-nums">{person.mondayUserId ? fmtCount(m.mondayTasks) : "—"}</td>
                <td className="px-3 py-2 tabular-nums">{person.sfUserId ? fmtCount(m.sfTasks) : "—"}</td>
                <td className="px-3 py-2 tabular-nums">{person.sfUserId ? fmtCount(m.sfEmails) : "—"}</td>
                <td className="px-3 py-2 tabular-nums">{person.sfUserId ? fmtCount(m.sfCalls) : "—"}</td>
                <td className="px-3 py-2 font-medium tabular-nums">{fmtCount(m.mondayTasks + m.sfTasks)}</td>
              </tr>
            ))}
          </Table>
        </Card>

        {data.month && sheet.windows.length ? (
          <Card title={`דוח שעות · ${period}`} level={2}>
            <p className="mb-4 text-sm text-muted">
              חלונות העבודה של החודש כפי שנשמרו{sheetReconstructed ? ". הדוח משוחזר: נבנה בדיעבד מהפעילות ב-Salesforce, ולא הוגש בידי העובד" : ""}. לכל חלון, הפעולות שבוצעו בו והזמן ששויך להן, ב
              <Link
                href={`/staff/windows?range=custom&from=${data.month}-01&to=${lastDay(data.month)}&who=${person.id}#emp-${person.id}`}
                className="font-medium text-accent-dark underline underline-offset-4"
              >
                דוח השעות המפורט
              </Link>
              .
            </p>
            <Table head={["תאריך", "משעה", "עד שעה", "שעות", "מקור"]}>
              {sheet.windows.map((w) => (
                <tr key={`${w.source}-${w.start.toISOString()}`}>
                  <td className="px-3 py-2 whitespace-nowrap">{dayLabel(w.workDate)}</td>
                  <td className="px-3 py-2 tabular-nums">{TIME.format(w.start)}</td>
                  <td className="px-3 py-2 tabular-nums">{TIME.format(w.end)}</td>
                  <td className="px-3 py-2 tabular-nums">{fmtHours((w.end.getTime() - w.start.getTime()) / 3_600_000)}</td>
                  <td className="px-3 py-2">{w.reconstructed ? <Badge tone="warning">שחזור</Badge> : (SOURCE_LABEL[w.source] ?? w.source)}</td>
                </tr>
              ))}
            </Table>
          </Card>
        ) : null}

        {edits.length ? (
          <Card title={`היסטוריית עריכות בדיווח העצמי · ${period}`} level={2}>
            <p className="mb-4 text-sm text-muted">
              כל הוספה, שינוי ומחיקה שהעובד עשה בדיווח השעות שלו (דיווח שעות), לימים של התקופה: מתי, מי, ומה היה לפני ואחרי. היומן לא ניתן לשינוי או למחיקה.
            </p>
            <Table head={["מתי", "פעולה", "לפני", "אחרי", "על ידי"]} caption={`היסטוריית העריכות של ${title}`}>
              {edits.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 whitespace-nowrap">{formatDateTime(r.at)}</td>
                  <td className="px-3 py-2">{EDIT_LABEL[r.action] ?? r.action}</td>
                  <td className="px-3 py-2">{snapshotText(r.before)}</td>
                  <td className="px-3 py-2">{snapshotText(r.after)}</td>
                  <td className="px-3 py-2 break-all">{r.actorEmail}</td>
                </tr>
              ))}
            </Table>
          </Card>
        ) : null}

        {summary.byWeek.length ? (
          <Card title="לפי שבוע" level={2}>
            <Table head={["שבוע (מיום ראשון)", "שעות", "משימות"]}>
              {summary.byWeek.map((w) => (
                <tr key={w.week}>
                  <td className="px-3 py-2">{dayLabel(w.week)}</td>
                  <td className="px-3 py-2">{fmtHours(w.hours)}</td>
                  <td className="px-3 py-2">{w.tasks}</td>
                </tr>
              ))}
            </Table>
          </Card>
        ) : null}

        {owned ? (
          <Card title={`מקרים שנפתחו בבעלותו · ${period}`}>
            <p className="mb-4 text-sm text-muted">
              מקרים (Cases) שנפתחו בתקופה ושהעובד הוא הבעלים הנוכחי שלהם ב-Salesforce, לפי סוג. זה מדד של שיוך, לא של עבודה: מקרה יכול להיות בבעלותו בלי שנגע בו.
            </p>
            <BarList
              items={owned.map((c) => ({ label: c.caseType, value: c.count }))}
              caption={`מקרים שנפתחו בבעלות ${title}, לפי סוג`}
              showShareOf={owned.reduce((t, c) => t + c.count, 0)}
            />
          </Card>
        ) : null}

        {activity ? (
          <Card title={`Salesforce לפי סוג מקרה · ${period}`}>
            <Table head={["סוג מקרה", "מיילים", "שיחות", "משימות אחרות", "סה״כ"]} empty={activity.byType.length ? undefined : "אין משימות בתקופה הזו"}>
              {activity.byType.map((t) => (
                <tr key={`${t.caseType}|${t.developerName ?? ""}`}>
                  <td className="px-3 py-2">{t.caseType}</td>
                  <td className="px-3 py-2 tabular-nums">{fmtCount(t.emails)}</td>
                  <td className="px-3 py-2 tabular-nums">{fmtCount(t.calls)}</td>
                  <td className="px-3 py-2 tabular-nums">{fmtCount(t.tasks - t.emails - t.calls)}</td>
                  <td className="px-3 py-2 font-medium tabular-nums">{fmtCount(t.tasks)}</td>
                </tr>
              ))}
            </Table>
            {activity.tasks.length ? (
              <div className="mt-6">
                <h3 className="mb-2 text-base font-bold">
                  המשימות{activity.total > activity.tasks.length ? ` (${activity.tasks.length} האחרונות מתוך ${fmtCount(activity.total)})` : ""}
                </h3>
                <Table head={["נוצרה", "סוג", "נושא", "סוג מקרה", "מקרה"]}>
                  {activity.tasks.map((t) => (
                    <tr key={t.id}>
                      <td className="px-3 py-2 whitespace-nowrap">{formatDateTime(t.createdAt)}</td>
                      <td className="px-3 py-2">{SF_KIND[t.kind]}</td>
                      <td className="px-3 py-2">{t.subject ?? "—"}</td>
                      <td className="px-3 py-2">{t.caseType}</td>
                      <td className="px-3 py-2">
                        {t.path ? (
                          <Link href={t.path} className="text-accent-dark underline underline-offset-4">
                            {t.caseNumber ?? "מקרה"}
                          </Link>
                        ) : (
                          (t.caseNumber ?? "—")
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>
            ) : null}
          </Card>
        ) : null}

        <Card title="משימות מאנדיי">
          <Table head={["תאריך ביצוע", "נכנסה ל-Done", "משימה", "לוח", "שעות", "הערות"]} empty={tasks.length ? undefined : "אין משימות בתקופה הזו"}>
            {tasks.map((t) => (
              <tr key={t.id}>
                <td className="px-3 py-2 whitespace-nowrap">{t.doneOn ? dayLabel(t.doneOn) : <Badge tone="warning">בלי תאריך</Badge>}</td>
                <td className="px-3 py-2 whitespace-nowrap text-sm">{formatDateTime(t.doneAt)}</td>
                <td className="px-3 py-2">
                  {t.url ? (
                    <a href={t.url} target="_blank" rel="noopener noreferrer" className="text-accent-dark underline underline-offset-4">
                      {t.title ?? "משימה"}
                      <span className="sr-only"> (במאנדיי, נפתח בלשונית חדשה)</span>
                    </a>
                  ) : (
                    (t.title ?? "משימה")
                  )}
                  {t.shared ? (
                    <>
                      {" "}
                      <Badge>משותפת</Badge>
                    </>
                  ) : null}
                </td>
                <td className="px-3 py-2 text-sm">{t.boardName ?? "—"}</td>
                <td className="px-3 py-2">{t.hours == null ? <Badge tone="warning">בלי שעות</Badge> : fmtHours(t.hours)}</td>
                <td className="px-3 py-2 text-sm text-muted">{t.notes ?? ""}</td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
