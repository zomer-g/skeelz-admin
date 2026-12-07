"use server";

import { requireUser } from "@/lib/auth/session";
import { sendToMyPhone, type SendResult } from "@/lib/call-requests";

/** "שליחה לנייד" from a phone number on the desktop: always to the signed-in user's own phone. */
export async function sendCallToPhone(_prev: SendResult | null, form: FormData): Promise<SendResult> {
  const me = await requireUser("viewer");
  return sendToMyPhone(me, String(form.get("phone") ?? ""), String(form.get("label") ?? "") || null, String(form.get("page") ?? "") || null);
}
