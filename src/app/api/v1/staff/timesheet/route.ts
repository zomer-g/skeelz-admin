import { apiError, apiJson, withApiKey } from "@/lib/api/inbound";
import { staffTimesheetJson } from "@/lib/api/staff";

export const dynamic = "force-dynamic";

/** One employee's timesheet and self-report edit log for a month (docs/staff.md): staff:read, and an issuer who is still a staff manager. */
export const GET = withApiKey("/api/v1/staff/timesheet", "staff:read", async (req: Request) => {
  const params = new URL(req.url).searchParams;
  const email = params.get("email") ?? "";
  if (!/^[^\s@]+@[^\s@]+$/.test(email.trim())) return apiError(400, "invalid_parameter", "email is required: the employee's email on the site.");
  const body = await staffTimesheetJson(email, params.get("month"));
  if (body === "bad_month") return apiError(400, "invalid_parameter", "month must be YYYY-MM.");
  if (body === "not_found") return apiError(404, "not_found", "No site user with that email.");
  return apiJson(body);
});
