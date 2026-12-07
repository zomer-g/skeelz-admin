import { AuthError, requireUser } from "@/lib/auth/session";
import { takeMyCallRequest } from "@/lib/call-requests";
import { telHref } from "@/lib/phone";

export const dynamic = "force-dynamic";

/**
 * The phone side of "שליחה לנייד": the open app asks here every few seconds (CallRequestWatcher) for a
 * number the same user sent from the desktop, and gets it once. 204 when there is none.
 */
export async function GET() {
  let me;
  try {
    me = await requireUser("viewer");
  } catch (err) {
    if (err instanceof AuthError) return new Response(err.message, { status: err.status });
    throw err;
  }
  const call = await takeMyCallRequest(me);
  if (!call) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  return Response.json({ href: telHref(call.phone), phone: call.phone, label: call.label }, { headers: { "Cache-Control": "no-store" } });
}
