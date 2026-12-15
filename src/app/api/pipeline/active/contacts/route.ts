import { activeCases } from "@/app/(app)/pipeline/active/cases";
import { CASE_FIELDS, caseValues, MAX_CASE_CONTACTS, type CaseField } from "@/app/(app)/pipeline/active/copy-values";
import { writeAuditStrict } from "@/lib/audit";
import { AuthError, requireUser } from "@/lib/auth/session";
import { loadApplicationPhones } from "@/lib/entities/applications";
import { fmtDate } from "@/lib/format";
import { afterExport, guardedExport, atExportLimit, dailyExportUsage, exportAllowance, exportLimitMessage } from "@/lib/security/exports";

export const dynamic = "force-dynamic";

const FIELDS = Object.keys(CASE_FIELDS) as CaseField[];
const PATH = "/api/pipeline/active/contacts";

/**
 * The addresses, phones, or name-and-date lines behind `/pipeline/active`, for its copy buttons. It takes
 * the page's own query parameters and picks the cases with the page's own code (cases.ts), so what is copied
 * is every case the filters show, not only the rows on screen. Names, addresses and phones are people's
 * details: every call is logged strictly before they leave, with the filter, the count and the ids (so
 * "who saw X" finds it), and counts in the daily export budget (lib/security/exports.ts).
 */
export async function GET(request: Request) {
  let user;
  try {
    user = await requireUser("viewer");
  } catch (err) {
    if (err instanceof AuthError) return new Response(err.message, { status: err.status });
    throw err;
  }

  const url = new URL(request.url);
  const asked = url.searchParams.get("field");
  const field: CaseField = FIELDS.includes(asked as CaseField) ? (asked as CaseField) : "email";
  const search = Object.fromEntries([...url.searchParams.entries()].filter(([k]) => k !== "field"));

  return guardedExport(user.email, async () => {
    const usage = await dailyExportUsage(user.email);
    if (usage.exported >= usage.allowed) {
      await atExportLimit(user.email, usage, PATH);
      return new Response(exportLimitMessage(usage), { status: 429, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    }

    const { rows, showChange, moved } = await activeCases(search);
    const phones = field === "phone" ? await loadApplicationPhones(rows.map((r) => r.a.fact.id)) : new Map<string, string>();
    const change = showChange ? (moved ? `עבר ל"${moved}"` : "שינוי אחרון בטווח") : null;
    const found = caseValues(rows, field, phones, change, fmtDate);
    const { take, limited } = exportAllowance(usage, found.values.length);
    const values = found.values.slice(0, take);
    const ids = rows.flatMap((r) => [r.a.fact.id, ...(r.a.fact.contactId ? [r.a.fact.contactId] : [])]).slice(0, MAX_CASE_CONTACTS * 2);
    await writeAuditStrict(user.email, "applications.contacts_copied", field, {
      count: values.length,
      truncated: found.truncated,
      limited,
      filters: search,
      ids,
    });
    await afterExport(user.email, usage, values.length);
    if (limited) await atExportLimit(user.email, usage, PATH);

    return Response.json(
      {
        field,
        label: CASE_FIELDS[field],
        count: values.length,
        truncated: found.truncated,
        limit: MAX_CASE_CONTACTS,
        limited,
        left_out: found.values.length - values.length,
        daily: { used: usage.exported + values.length, allowed: usage.allowed },
        header: found.header,
        values,
      },
      { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
    );
  });
}
