import { and, eq, gt, lt, sql } from "drizzle-orm";
import { writeAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { callRequests } from "@/lib/db/schema";
import { dialable } from "@/lib/phone";

/**
 * "שליחה לנייד" (docs/entities.md, "כפתור התקשרות"): from the desktop a user sends a number to their
 * own phone, where the open SKEELZ app (CallRequestWatcher) shows "התקשרות ל…" with a button that opens
 * the dialer. A user only ever writes and takes their own row (call-requests.test.ts). The number waits
 * at most CALL_REQUEST_SECONDS and is deleted when taken; nothing else keeps it. There is no push: the
 * phone asks while the app is open and in front (docs/pwa.md).
 */
export const CALL_REQUEST_SECONDS = 120;

const MAX_LABEL = 120;
const MAX_PAGE = 300;

export type SendResult = { ok: true } | { ok: false; error: string };

export async function sendToMyPhone(me: SessionUser, phone: string, label: string | null, page: string | null): Promise<SendResult> {
  const number = dialable(phone);
  if (!number) return { ok: false, error: "המספר לא נראה כמו מספר טלפון" };
  const cleanLabel = label?.trim().slice(0, MAX_LABEL) || null;
  await getDb()
    .insert(callRequests)
    .values({ userId: me.id, phone: number, label: cleanLabel })
    .onConflictDoUpdate({ target: callRequests.userId, set: { phone: number, label: cleanLabel, createdAt: sql`now()` } });
  // Informational: which page (and so which person) the number was sent from, not the number itself.
  await writeAudit(me.email, "call.sent_to_phone", page?.slice(0, MAX_PAGE) ?? null);
  return { ok: true };
}

export interface PendingCall {
  phone: string;
  label: string | null;
}

/** The number waiting for this user, taken (deleted) so it shows once; expired rows of anyone are cleared on the way. */
export async function takeMyCallRequest(me: SessionUser): Promise<PendingCall | null> {
  const db = getDb();
  const fresh = sql`now() - make_interval(secs => ${CALL_REQUEST_SECONDS})`;
  await db.delete(callRequests).where(lt(callRequests.createdAt, fresh));
  const [row] = await db
    .delete(callRequests)
    .where(and(eq(callRequests.userId, me.id), gt(callRequests.createdAt, fresh)))
    .returning({ phone: callRequests.phone, label: callRequests.label });
  return row ?? null;
}
