import type { ActiveRow } from "./cases";

/* ------------------------------------------------------------------ copying */

/** What the copy buttons under the list hand over: addresses, phones, or one line per case with the name and dates. */
export const CASE_FIELDS = { email: "כתובות מייל", phone: "מספרי טלפון", people: "שורות (שם ותאריכים)" } as const;
export type CaseField = keyof typeof CASE_FIELDS;

/** A guard, not a quota, as on the other lists. */
export const MAX_CASE_CONTACTS = 5_000;

const cell = (v: string | null | undefined) => (v ?? "").replace(/[\t\r\n]+/g, " ").trim();

/**
 * The values behind the list, in its order. Emails and phones come once each (phones compared by their
 * digits); the people lines are one per case — name, job, employer, the application date, and the date of
 * the change the list shows when it shows one — tab-separated with a header, to paste into a spreadsheet
 * or pass to an employer. Pure, so the rules are tested (copy-values.test.ts).
 */
export function caseValues(
  rows: readonly ActiveRow[],
  field: CaseField,
  phones: ReadonlyMap<string, string>,
  change: string | null,
  fmt: (d: Date) => string,
): { header: string | null; values: string[]; truncated: boolean } {
  const values: string[] = [];
  const seen = new Set<string>();
  for (const { a, shown } of rows) {
    if (field === "people") {
      const line = [cell(a.fact.candidateName) || "(ללא שם)", cell(a.fact.jobTitle), cell(a.fact.company), fmt(a.fact.createdAt)];
      if (change !== null) line.push(shown ? fmt(shown.at) : "");
      values.push(line.join("\t"));
      continue;
    }
    const raw = field === "email" ? a.fact.candidateEmail?.trim().toLowerCase() : phones.get(a.fact.id)?.trim();
    if (!raw) continue;
    const key = field === "phone" ? raw.replace(/\D/g, "").slice(-9) : raw;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    values.push(raw);
  }
  const header = field === "people" ? ["שם", "משרה", "חברה", "תאריך הגשה", ...(change !== null ? [change] : [])].join("\t") : null;
  return { header, values: values.slice(0, MAX_CASE_CONTACTS), truncated: values.length > MAX_CASE_CONTACTS };
}
