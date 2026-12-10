import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { candidateSource } from "@/lib/db/schema";
import { MAX_DISTANCE_S, stripMarks, type SourceAttrs } from "./attribution";
import { CANDIDATE_ACCOUNT_PATTERN } from "./marketing";

/**
 * Where each candidate came from, by Google Analytics — the candidates' side of attribution.ts.
 *
 * There are two kinds of candidate (docs/candidates-tab-metrics.md, "רשומים מול הגשה מהירה"):
 * - **הגשה מהירה** (`Field6__c`): the site made the Contact for a one-click application, so the person
 *   came from wherever that application came from — the source of their first application
 *   (application_source), read in the candidates query, not kept here.
 * - **נרשם**: the person signed up on the site. GA has the sign-up events (sign_up_first_phase_complete /
 *   sign_up_second_phase_complete) with the session's source, per minute (ga_signup_minute); each such
 *   Contact takes the nearest unused sign-up event within MAX_DISTANCE_S of its creation, like an
 *   application takes its event. Sign-ups have no job to narrow the match, but there are a few a day,
 *   so two in one minute are rare — and then the match is marked ambiguous when their attributes differ.
 *
 * A registered candidate with no match signed up before GA kept the events, with measurement blocked,
 * or was not made by the site (an import, an employee adding them).
 */

export const SIGNUP_EVENTS = ["sign_up_first_phase_complete", "sign_up_second_phase_complete"] as const;

/** The first day sign-up events are read per minute (the GA mirror's own start). */
export const SIGNUP_SINCE = "2025-02-01";

export interface GaSignupRow extends SourceAttrs {
  /** The GA minute's start, UTC. */
  minute: Date;
  eventName: string;
  count: number;
}

export interface SignedUp {
  id: string;
  createdAt: Date;
}

export interface SignupMatch extends SourceAttrs {
  contactId: string;
  eventName: string;
  minute: Date;
  deltaSeconds: number;
  ambiguous: boolean;
}

const sameAttrs = (a: SourceAttrs, b: SourceAttrs) =>
  a.source === b.source && a.medium === b.medium && a.campaign === b.campaign && a.channelGroup === b.channelGroup && a.deviceCategory === b.deviceCategory;

/**
 * Each Contact to the nearest unused sign-up event. Closest pairs are settled first, so a near event is
 * never taken by a Contact it is farther from. One person's two phases may both be near: either serves.
 */
export function matchSignups(people: SignedUp[], rows: GaSignupRow[]): SignupMatch[] {
  const left = rows.map((r) => r.count);
  const byTime = rows.map((r, i) => ({ i, middle: r.minute.getTime() + 30_000 })).sort((x, y) => x.middle - y.middle);

  const pairs: { person: number; row: number; distance: number }[] = [];
  const candidates = new Map<number, number[]>();
  people.forEach((p, pi) => {
    const at = p.createdAt.getTime();
    // Binary search for the first event that may be close enough, then walk while it still is.
    let lo = 0;
    let hi = byTime.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (byTime[mid]!.middle < at - MAX_DISTANCE_S * 1000) lo = mid + 1;
      else hi = mid;
    }
    for (let k = lo; k < byTime.length && byTime[k]!.middle <= at + MAX_DISTANCE_S * 1000; k++) {
      const ri = byTime[k]!.i;
      pairs.push({ person: pi, row: ri, distance: Math.abs(byTime[k]!.middle - at) / 1000 });
      candidates.set(pi, [...(candidates.get(pi) ?? []), ri]);
    }
  });
  pairs.sort((x, y) => x.distance - y.distance || people[x.person]!.createdAt.getTime() - people[y.person]!.createdAt.getTime());

  const done = new Set<number>();
  const out: SignupMatch[] = [];
  for (const p of pairs) {
    if (done.has(p.person) || left[p.row]! <= 0) continue;
    done.add(p.person);
    left[p.row]!--;
    const person = people[p.person]!;
    const row = rows[p.row]!;
    out.push({
      contactId: person.id,
      eventName: row.eventName,
      minute: row.minute,
      deltaSeconds: Math.round((row.minute.getTime() + 30_000 - person.createdAt.getTime()) / 1000),
      source: row.source,
      medium: row.medium,
      campaign: row.campaign,
      channelGroup: row.channelGroup,
      deviceCategory: row.deviceCategory,
      ambiguous: (candidates.get(p.person) ?? []).some((ri) => !sameAttrs(rows[ri]!, row)),
    });
  }
  return out;
}

type Row = Record<string, unknown>;
const run = async <T extends Row>(query: ReturnType<typeof sql>) => (await getDb().execute<T>(query)).rows as T[];

/** Re-match every registered candidate made since the events are read, and replace candidate_source. */
export async function rebuildCandidateSources(): Promise<{ candidates: number; matched: number; ambiguous: number }> {
  const since = new Date(`${SIGNUP_SINCE}T00:00:00Z`);
  const [gaRows, people] = await Promise.all([
    run(sql`
      SELECT minute, event_name, source, medium, campaign, channel_group, device_category, event_count
        FROM ga_signup_minute WHERE minute >= ${since}`),
    // Registered = a candidate Contact without הגשה מהירה; employer contacts never sign up on the site.
    run(sql`
      SELECT ct.id, ct.created_date
        FROM sf_contact ct JOIN sf_account acc ON acc.id = ct.account_id
       WHERE NOT ct.is_deleted AND acc.name ILIKE ${CANDIDATE_ACCOUNT_PATTERN}
         AND coalesce(ct.data->>'Field6__c', 'false') <> 'true' AND ct.created_date >= ${since}`),
  ]);
  const rows: GaSignupRow[] = gaRows.map((r) => ({
    minute: new Date(r.minute as string | Date),
    eventName: String(r.event_name),
    count: Number(r.event_count ?? 0),
    source: stripMarks(String(r.source)),
    medium: stripMarks(String(r.medium)),
    campaign: stripMarks(String(r.campaign)),
    channelGroup: String(r.channel_group),
    deviceCategory: String(r.device_category),
  }));
  const matches = matchSignups(
    people.map((r) => ({ id: String(r.id), createdAt: new Date(r.created_date as string | Date) })),
    rows,
  );

  await getDb().transaction(async (tx) => {
    await tx.delete(candidateSource);
    for (let i = 0; i < matches.length; i += 500) await tx.insert(candidateSource).values(matches.slice(i, i + 500));
  });
  return { candidates: people.length, matched: matches.length, ambiguous: matches.filter((m) => m.ambiguous).length };
}
