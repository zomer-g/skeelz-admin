import { reachedAt, SF_STAGES, type FunnelApp } from "@/lib/metrics/funnel";
import { loadStatusHistories, statusEvents, statusRank, type StatusEvent } from "@/lib/metrics/statuses";
import { loadPipeline } from "../shared";

/**
 * Which cases `/pipeline/active` lists, for the page and for its copy route (`/api/pipeline/active/contacts`),
 * so what is copied is exactly what the filters show — every match, not only the first MAX_ROWS on screen.
 */

export const NO_STATUS = "ללא סטטוס";

type Search = Record<string, string | string[] | undefined>;
export type State = "active" | "stuck" | "all" | "any";

export const STATES: { key: State; label: string; title: string }[] = [
  { key: "active", label: "בתהליך", title: "מקרים בתהליך" },
  { key: "stuck", label: "תקועים", title: "מקרים תקועים" },
  { key: "all", label: "כל הפתוחים", title: "מקרים פתוחים" },
  { key: "any", label: "הכל (גם השמות וסגורים)", title: "כל ההגשות" },
];

/** When the case last moved: its last change in Salesforce, its first contact or its creation. */
function lastMove(a: FunnelApp): Date {
  return new Date(Math.max(a.fact.createdAt.getTime(), a.attrs?.lastChangeAt?.getTime() ?? 0, a.fact.firstTouchAt?.getTime() ?? 0));
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export interface ActiveRow {
  a: FunnelApp;
  /** The change to show: the last one into the chosen status, else the last one in the range. */
  shown: StatusEvent | null;
  moved: Date;
}

/**
 * Application basis: the cases that reached the anchor stage in the range; event basis: the ones whose
 * status changed in the range (or that were created in it). Both narrow by the status a case is in now
 * (`now`) and by a status it moved into in the range (`moved`, from the status history). "In progress"
 * moved in the last STALE_DAYS days, "stuck" did not; "any" adds hired and closed cases — the default
 * once a status or the event basis is chosen.
 */
export async function activeCases(search: Search) {
  const [p, histories] = await Promise.all([loadPipeline(search, "all"), loadStatusHistories()]);
  const { params, filtered, anchor, anchorIsSite } = p;
  const basis = params.basis;
  const inRange = (d: Date) => d >= params.from && d < params.to;

  // Every status an application is or was in, for the two status selects.
  const known = new Set<string>();
  const withEvents = filtered.map((a) => {
    const events = statusEvents(a.fact, histories.get(a.fact.id));
    for (const e of events) known.add(e.status);
    known.add(a.status ?? NO_STATUS);
    return { a, events };
  });
  const statusOptions = [...known].sort((x, y) => statusRank(x) - statusRank(y) || x.localeCompare(y, "he"));
  const nowStatus = known.has(one(search.now)) ? one(search.now) : "";
  const moved = known.has(one(search.moved)) ? one(search.moved) : "";

  const sfStart = anchorIsSite ? 0 : SF_STAGES.indexOf(anchor as (typeof SF_STAGES)[number]);
  const base: ActiveRow[] = withEvents.flatMap(({ a, events }) => {
    const inPeriod = events.filter((e) => inRange(e.at));
    if (basis === "event") {
      if (!inPeriod.length) return [];
    } else {
      const at = reachedAt(a, sfStart);
      if (at === null || !inRange(at)) return [];
    }
    if (nowStatus && (a.status ?? NO_STATUS) !== nowStatus) return [];
    if (moved && !inPeriod.some((e) => e.status === moved)) return [];
    const shown: StatusEvent | null = (moved ? inPeriod.filter((e) => e.status === moved) : inPeriod).at(-1) ?? null;
    return [{ a, shown, moved: lastMove(a) }];
  });

  const isOpen = (o: FunnelApp["outcome"]) => o === "active" || o === "stuck";
  const counts: Record<State, number> = {
    active: base.filter((r) => r.a.outcome === "active").length,
    stuck: base.filter((r) => r.a.outcome === "stuck").length,
    all: base.filter((r) => isOpen(r.a.outcome)).length,
    any: base.length,
  };
  const defaultState: State = nowStatus || moved || basis === "event" ? "any" : "active";
  const asked = one(search.state);
  const state: State = STATES.some((s) => s.key === asked) ? (asked as State) : defaultState;
  const showChange = basis === "event" || Boolean(moved);
  const rows = base
    .filter((r) => (state === "any" ? true : state === "all" ? isOpen(r.a.outcome) : r.a.outcome === state))
    .sort((x, y) =>
      showChange
        ? (y.shown?.at.getTime() ?? 0) - (x.shown?.at.getTime() ?? 0)
        : y.a.level - x.a.level || y.moved.getTime() - x.moved.getTime(),
    );

  return { p, basis, statusOptions, nowStatus, moved, counts, defaultState, state, showChange, rows };
}
