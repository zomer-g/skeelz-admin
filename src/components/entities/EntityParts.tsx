import Link from "next/link";
import type { ReactNode } from "react";
import { Badge, formatDateTime, NewTabNote, Table, type TableSort } from "@/components/ui";
import { CallIcon } from "@/components/entities/CallButton";
import type { ActivityItem, ActivityKind } from "@/lib/entities/activity";
import type { ApplicationRow, ApplicationSiteSource } from "@/lib/entities/applications";
import { DEVICE_LABELS, stripMarks } from "@/lib/metrics/attribution";
import { CHANNEL_LABELS } from "@/lib/metrics/marketing";
import { fmtDate, fmtInt } from "@/lib/format";

/** The coloured header of an entity page, with its direct links. */
export function EntityHeader({
  back,
  title,
  subtitle,
  badges,
  links,
  touchActions,
}: {
  back: { href: string; label: string };
  title: string;
  subtitle?: ReactNode;
  badges?: ReactNode;
  links: { href: string | null; label: string; external?: boolean }[];
  /** Buttons under the header on touch devices only (CallButtons); null shows nothing. */
  touchActions?: ReactNode;
}) {
  return (
    <>
      <p className="mb-4">
        <Link href={back.href} className="text-sm font-medium text-accent-dark underline underline-offset-4">
          <span aria-hidden>→</span> {back.label}
        </Link>
      </p>
      <section className="mb-6 overflow-hidden rounded-card border-2 border-line">
        <header className="bg-accent px-6 py-4 text-white">
          <h1 className="text-2xl font-bold [overflow-wrap:anywhere]" dir="auto">
            {title}
          </h1>
          {subtitle ? <div className="text-white">{subtitle}</div> : null}
        </header>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-surface px-6 py-3 text-sm">
          {badges}
          <span className="ms-auto flex flex-wrap gap-4">
            {links
              .filter((l): l is { href: string; label: string; external?: boolean } => Boolean(l.href))
              .map((l) =>
                l.external ? (
                  <a key={l.label} href={l.href} target="_blank" rel="noreferrer" className="font-medium text-accent-dark underline underline-offset-4">
                    {l.label}
                    <NewTabNote />
                  </a>
                ) : (
                  <Link key={l.label} href={l.href} className="font-medium text-accent-dark underline underline-offset-4">
                    {l.label}
                  </Link>
                ),
              )}
          </span>
        </div>
        {touchActions ? <div className="hidden bg-surface px-6 pb-3 pointer-coarse:block empty:hidden!">{touchActions}</div> : null}
      </section>
    </>
  );
}

/** Tabs of an entity page, as links (each tab is its own URL), in the dashboard sub-nav's pill language. */
export function EntityTabs({ label, tabs }: { label: string; tabs: { href: string; label: string; count?: number; active: boolean }[] }) {
  return (
    <nav className="mb-4 flex gap-1 overflow-x-auto rounded-card bg-accent/10 p-1.5 [scrollbar-width:thin]" aria-label={label}>
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? "page" : undefined}
          className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors sm:text-base ${
            t.active ? "bg-white font-bold text-accent-dark shadow-sm ring-1 ring-accent" : "text-ink hover:bg-white/70"
          }`}
        >
          {t.label}
          {t.count !== undefined ? <span className="ms-1.5 tabular-nums">({fmtInt(t.count)})</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** Label/value pairs; empty values are left out. */
export function FieldList({ items }: { items: [label: string, value: ReactNode][] }) {
  const shown = items.filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== false);
  if (!shown.length) return <p className="text-muted">אין פרטים</p>;
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {shown.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="break-words font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const KIND_LABEL: Record<ActivityKind, string> = {
  created: "נוצר",
  status: "סטטוס",
  owner: "מטפל",
  email: "מייל",
  call: "שיחה",
  task: "משימה",
  meeting: "פגישה",
  note: "הערה",
  comment: "הערה",
};

const KIND_TONE: Partial<Record<ActivityKind, "accent" | "brand" | "warning" | "success">> = {
  call: "accent",
  email: "accent",
  meeting: "accent",
  status: "brand",
  note: "warning",
  comment: "warning",
};

export function Timeline({ items, empty = "לא נרשמה פעילות" }: { items: ActivityItem[]; empty?: string }) {
  if (!items.length) return <p className="text-muted">{empty}</p>;
  return (
    <ol className="flex flex-col divide-y divide-line">
      {items.map((item, i) => {
        // Notes are short and are the point of the entry: shown in full. Emails and call notes open on demand.
        const inline = item.kind === "note" || item.kind === "comment";
        return (
          <li key={`${item.at.getTime()}-${i}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2">
            <span className="w-36 shrink-0 text-xs tabular-nums text-muted">{formatDateTime(item.at)}</span>
            <Badge tone={KIND_TONE[item.kind] ?? "neutral"}>
              {item.kind === "email" ? (item.incoming ? "מייל נכנס" : "מייל יוצא") : KIND_LABEL[item.kind]}
            </Badge>
            <span className="min-w-0 flex-1">
              <span className="font-medium" dir="auto">
                {item.title}
              </span>
              {item.detail ? (
                <span className="ms-2 break-all text-xs text-muted" dir="auto">
                  {item.detail}
                </span>
              ) : null}
              {item.by ? <span className="ms-2 text-xs text-muted">· {item.by}</span> : null}
              {item.body && inline ? (
                <span className="mt-1 block whitespace-pre-line break-words rounded-xl bg-white p-3 text-sm ring-1 ring-line" dir="auto">
                  {item.body}
                </span>
              ) : null}
              {item.body && !inline ? (
                <details className="mt-1">
                  <summary className="cursor-pointer text-sm font-medium text-accent-dark">
                    {item.kind === "email" ? "תוכן המייל" : "פירוט"}
                    <span className="sr-only"> · {item.title}</span>
                  </summary>
                  <div className="mt-2 max-h-[32rem] overflow-y-auto whitespace-pre-line break-words rounded-xl bg-white p-3 text-sm ring-1 ring-line" dir="auto">
                    {item.body}
                  </div>
                </details>
              ) : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Applications, each linked to itself, its candidate and its job. */
/** GA's placeholder campaigns and sources: not worth repeating under the channel. */
const UNTAGGED = new Set(["(direct)", "(organic)", "(referral)", "(not set)", "(none)", "(data deleted)"]);

/** The channel's colour: paid traffic, search, messages, the rest. */
function channelTone(channel: string): "brand" | "accent" | "success" | "neutral" {
  if (/^Paid|Display|Cross-network/.test(channel)) return "brand";
  if (/Search/.test(channel)) return "accent";
  if (/Email|SMS|Mobile Push/.test(channel)) return "success";
  return "neutral";
}


/** Where a site application came from by Google Analytics (lib/metrics/attribution.ts), for a table cell. */
export function SiteSourceCell({ source }: { source: ApplicationSiteSource | null }) {
  if (!source) return <span className="text-sm text-muted">לא זוהה</span>;
  const campaign = UNTAGGED.has(source.campaign) ? null : stripMarks(source.campaign);
  const origin = UNTAGGED.has(source.source) ? null : `${stripMarks(source.source)}${UNTAGGED.has(source.medium) ? "" : ` · ${stripMarks(source.medium)}`}`;
  return (
    <div className="flex min-w-44 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1">
        <Badge tone={channelTone(source.channel)}>{CHANNEL_LABELS[source.channel] ?? source.channel}</Badge>
        <span className="rounded-full border border-line px-2 py-0.5 text-xs text-ink">{DEVICE_LABELS[source.device] ?? source.device}</span>
        {source.ambiguous ? <Badge tone="warning">לא ודאי</Badge> : null}
      </div>
      {campaign ? (
        <p className="line-clamp-2 break-words text-xs text-ink" dir="auto" title={campaign}>
          <span className="text-muted">קמפיין: </span>
          {campaign}
        </p>
      ) : origin ? (
        <p className="text-xs text-ink" dir="ltr">
          {origin}
        </p>
      ) : null}
    </div>
  );
}

/** סיבת הדחייה under an application's status (`Field21__c`, lib/metrics/reject-reasons.ts); nothing when none was recorded. */
export function RejectReasons({ reasons }: { reasons: readonly string[] }) {
  if (!reasons.length) return null;
  return (
    <p className="mt-0.5 text-xs text-ink">
      <span className="text-muted">סיבת דחייה: </span>
      {reasons.join(" · ")}
    </p>
  );
}

export function ApplicationsTable({
  rows,
  hide = [],
  empty = "אין הגשות",
  sort,
}: {
  rows: ApplicationRow[];
  hide?: ("candidate" | "job")[];
  empty?: string;
  /** Only the full list sorts by column; the tables inside a record page keep their own order. */
  sort?: TableSort;
}) {
  const showCandidate = !hide.includes("candidate");
  const showJob = !hide.includes("job");
  return (
    <Table
      sort={sort}
      head={[
        { label: "הוגשה", sort: "created" },
        { label: "סוג הגשה", sort: "fast" },
        { label: "מקור (GA)", sort: "source" },
        ...(showCandidate ? [{ label: "מועמד", sort: "candidate" }, { label: 'קו"ח במאגר', sort: "cv" }] : []),
        ...(showJob ? [{ label: "משרה", sort: "job" }] : []),
        { label: "סטטוס", sort: "status" },
        { label: "התקבל", sort: "accepted" },
        { label: "תחילת עבודה", sort: "start" },
        { label: "מטפל", sort: "owner" },
      ]}
      empty={rows.length === 0 ? empty : undefined}
    >
      {rows.map((a) => (
        <tr key={a.id}>
          <td className="whitespace-nowrap px-3 py-2">
            <Link href={`/applications/${a.id}`} className="font-medium tabular-nums underline-offset-4 hover:underline">
              {fmtDate(a.createdAt)}
            </Link>
            <p className="text-xs tabular-nums text-muted">{a.caseNumber}</p>
          </td>
          <td className="whitespace-nowrap px-3 py-2">
            {a.fastApplied ? <Badge tone="accent">מהירה</Badge> : <span className="text-muted">רגילה</span>}
          </td>
          <td className="px-3 py-2">
            <SiteSourceCell source={a.siteSource} />
          </td>
          {showCandidate ? (
            <td className="px-3 py-2">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  {a.candidateId ? (
                    <Link href={`/candidates/${a.candidateId}`} className="font-medium underline-offset-4 hover:underline">
                      {a.candidateName ?? "(ללא שם)"}
                    </Link>
                  ) : (
                    <span className="font-medium">{a.candidateName ?? "—"}</span>
                  )}
                  <p className="text-xs text-muted" dir="ltr">
                    {a.candidateEmail ?? ""}
                  </p>
                </div>
                <CallIcon phone={a.candidatePhone} name={a.candidateName} />
              </div>
            </td>
          ) : null}
          {showCandidate ? (
            <td className="whitespace-nowrap px-3 py-2">
              {a.candidateHasCv == null ? (
                <span className="text-muted">—</span>
              ) : a.candidateHasCv ? (
                <Badge tone="success">יש</Badge>
              ) : (
                <span className="text-muted">אין</span>
              )}
            </td>
          ) : null}
          {showJob ? (
            <td className="px-3 py-2">
              {a.jobId ? (
                <Link href={`/positions/${a.jobId}`} className="underline-offset-4 hover:underline">
                  {a.jobTitle ?? "(ללא שם)"}
                </Link>
              ) : (
                <span>{a.jobTitle ?? "—"}</span>
              )}{" "}
              {a.paid ? <Badge tone="brand">בתשלום</Badge> : null}
              <p className="text-xs text-muted">{a.company ?? "—"}</p>
            </td>
          ) : null}
          <td className="px-3 py-2">
            {a.status ?? "—"}
            <RejectReasons reasons={a.rejectReasons} />
          </td>
          <td className="whitespace-nowrap px-3 py-2 tabular-nums">{a.acceptedAt ? fmtDate(a.acceptedAt) : "—"}</td>
          <td className="whitespace-nowrap px-3 py-2 tabular-nums">{a.startDate ? `${Number(a.startDate.slice(8, 10))}.${Number(a.startDate.slice(5, 7))}.${a.startDate.slice(0, 4)}` : "—"}</td>
          <td className="px-3 py-2">{a.ownerName ?? "—"}</td>
        </tr>
      ))}
    </Table>
  );
}
