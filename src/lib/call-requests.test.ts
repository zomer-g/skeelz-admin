import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

/**
 * "שליחה לנייד" keeps a phone number for a moment between a user's desktop and their own phone. These
 * pin that it only ever goes to the same signed-in user, is taken once, and does not stay (reads the code).
 */
const root = join(__dirname, "..");
const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8");
const lib = read("lib", "call-requests.ts");

describe("send to my phone", () => {
  it("writes and takes only the signed-in user's own row, and keeps it two minutes at most", () => {
    assert.match(lib, /\.values\(\{ userId: me\.id, phone: number, label: cleanLabel \}\)/);
    assert.match(lib, /\.where\(and\(eq\(callRequests\.userId, me\.id\), gt\(callRequests\.createdAt, fresh\)\)\)/);
    assert.match(lib, /export const CALL_REQUEST_SECONDS = 120;/);
    assert.doesNotMatch(lib, /\.select\(|\.from\(callRequests\)|\.update\(callRequests\)/);
    // Only a number that can be dialled is kept, and the audit entry names the page, never the number.
    assert.match(lib, /const number = dialable\(phone\);\n\s+if \(!number\)/);
    assert.match(lib, /writeAudit\(me\.email, "call\.sent_to_phone", page\?\.slice\(0, MAX_PAGE\) \?\? null\)/);
  });

  it("the action and the route take the user from the session, never from the request", () => {
    const action = read("app", "(app)", "call-actions.ts");
    assert.match(action, /const me = await requireUser\("viewer"\);\n\s+return sendToMyPhone\(me,/);
    assert.doesNotMatch(action, /form\.get\("(user|userId|email)"\)/);
    const route = read("app", "api", "call-request", "route.ts");
    assert.match(route, /me = await requireUser\("viewer"\);/);
    assert.match(route, /takeMyCallRequest\(me\)/);
    assert.match(route, /"Cache-Control": "no-store"/);
  });

  it("the action, route and components reach the table only through lib/call-requests.ts", () => {
    for (const f of ["app/(app)/call-actions.ts", "app/api/call-request/route.ts", "components/CallRequestWatcher.tsx", "components/entities/PhoneTools.tsx"]) {
      assert.doesNotMatch(read(...f.split("/")), /callRequests|call_requests/, f);
    }
  });
});
