import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, it } from "node:test";

/**
 * A tripwire for the most important rule of the self-reported timesheet (docs/staff.md, "דיווח שעות
 * עצמי"): an employee sees and changes only their own rows, anywhere. Like permissions.test.ts, it reads
 * the code: a change that breaks one of these is a decision for docs/staff.md, not a quick fix.
 */
const root = join(__dirname, "..", "..");
const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

const self = read("lib", "staff", "self.ts");

describe("the self timesheet shows and changes only the signed-in employee's own rows", () => {
  it("the employee comes from the session only: SelfEmployee is made in one place, from requireUser", () => {
    assert.match(self, /const u = user \?\? \(await requireUser\("viewer"\)\);/);
    assert.match(self, /return \{ ok: true, me: \{ id: u\.id, email: u\.email \} as SelfEmployee \};/);
    assert.equal([...self.matchAll(/as SelfEmployee/g)].length, 1);
    // The brand is not exported, so no other module can make a SelfEmployee.
    assert.match(self, /^declare const SELF: unique symbol;$/m);
    assert.doesNotMatch(self, /export (declare )?const SELF/);
    const elsewhere = sources(root).filter((f) => !f.endsWith(join("staff", "self.ts")) && /as SelfEmployee|\[SELF\]/.test(readFileSync(f, "utf8")));
    assert.deepEqual(elsewhere, []);
  });

  it("every exported function that reads or writes takes the SelfEmployee first", () => {
    const fns = [...self.matchAll(/export async function (\w+)\(([^)]*)\)/g)];
    const data = fns.filter(([, name]) => !["selfEmployee", "requireSelfEmployee"].includes(name!));
    assert.ok(data.length >= 5);
    for (const [, name, args] of data) assert.match(args!, /^me: SelfEmployee/, `${name} must take me: SelfEmployee first`);
  });

  it("every query on the entries is limited by mine(me) — the owner and source 'self' — and on the log by myLog(me)", () => {
    assert.match(self, /function mine\(me: SelfEmployee, \.\.\.more: \(SQL \| undefined\)\[\]\): SQL \| undefined \{\n\s+return and\(eq\(staffTimeEntries\.userId, me\.id\), eq\(staffTimeEntries\.source, "self"\), \.\.\.more\);/);
    assert.match(self, /function myLog\(me: SelfEmployee, \.\.\.more: \(SQL \| undefined\)\[\]\): SQL \| undefined \{\n\s+return and\(eq\(staffTimeEntryLog\.userId, me\.id\), \.\.\.more\);/);
    // Each select / update / delete on a table is followed by a where clause through the helper.
    const reads = [...self.matchAll(/\.from\(staffTimeEntries\)\s*\.where\((\w+)\(me/g)].map((m) => m[1]);
    assert.equal([...self.matchAll(/\.from\(staffTimeEntries\)/g)].length, reads.length);
    assert.ok(reads.every((h) => h === "mine"));
    const updates = [...self.matchAll(/\.update\(staffTimeEntries\)[\s\S]*?\.where\((\w+)\(me/g)].map((m) => m[1]);
    assert.equal([...self.matchAll(/\.update\(staffTimeEntries\)/g)].length, updates.length);
    assert.ok(updates.every((h) => h === "mine"));
    const deletes = [...self.matchAll(/\.delete\(staffTimeEntries\)\s*\.where\((\w+)\(me/g)].map((m) => m[1]);
    assert.equal([...self.matchAll(/\.delete\(staffTimeEntries\)/g)].length, deletes.length);
    assert.ok(deletes.every((h) => h === "mine"));
    const logReads = [...self.matchAll(/\.from\(staffTimeEntryLog\)\s*\.where\((\w+)\(me/g)].map((m) => m[1]);
    assert.equal([...self.matchAll(/\.from\(staffTimeEntryLog\)/g)].length, logReads.length);
    assert.ok(logReads.every((h) => h === "myLog"));
    // The running clock: every read, insert and delete is the employee's own.
    assert.match(self, /function myClock\(me: SelfEmployee\): SQL \{\n\s+return eq\(staffTimeClock\.userId, me\.id\);/);
    const clockUses = [...self.matchAll(/\.(?:from|delete)\(staffTimeClock\)\s*\.where\((\w+)\(me\)/g)].map((m) => m[1]);
    assert.equal([...self.matchAll(/\.(?:from|delete)\(staffTimeClock\)/g)].length, clockUses.length);
    assert.ok(clockUses.length >= 3 && clockUses.every((h) => h === "myClock"));
    assert.doesNotMatch(self, /\.update\(staffTimeClock\)/);
    assert.match(self, /insert\(staffTimeClock\)\.values\(\{ userId: me\.id, startedAt: now \}\)/);
    // The log is only appended to, and always as the employee about themself.
    assert.doesNotMatch(self, /\.(update|delete)\(staffTimeEntryLog\)/);
    assert.match(self, /insert\(staffTimeEntryLog\)\.values\(\{ userId: me\.id, actorId: me\.id, actorEmail: me\.email,/);
    // New rows are always the employee's own and always 'self'.
    assert.match(self, /\.values\(\{ userId: me\.id, source: "self",/);
    // Rows read go through ownRowsOnly / the owner check once more.
    assert.match(self, /return ownRowsOnly\(rows, me\.id\)/);
    assert.match(self, /rows\.filter\(\(r\) => r\.userId === me\.id\)/);
  });

  it("the page and its actions take the employee from the session, never an id from the URL or the form", () => {
    const page = read("app", "(app)", "timesheet", "page.tsx");
    assert.match(page, /const auth = await pageAuth\("viewer", /);
    assert.match(page, /const access = await selfEmployee\(auth\.user\);/);
    assert.doesNotMatch(page, /userId|user_id|params\b/);
    const actions = read("app", "(app)", "timesheet", "actions.ts");
    const exported = [...actions.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n\s+(.+)/g)];
    assert.equal(exported.length, 6);
    for (const [, name, first] of exported) assert.equal(first, "const me = await requireSelfEmployee();", `${name} must start with requireSelfEmployee`);
    assert.doesNotMatch(actions, /form\.get\("(user|userId|user_id|who|email)"\)|staffTimeEntries|getDb/);
  });

  it("outside lib/staff and the staff managers' screens, only the timesheet page reaches the self timesheet", () => {
    // The privacy texts name the tables in words (the database definition), and the schema defines them. The
    // staff:read API (lib/api/staff.ts) goes through lib/staff/timesheet.ts and data.ts, never self.ts.
    const allowed = [join(root, "lib", "staff"), join(root, "app", "(app)", "staff"), join(root, "app", "(app)", "timesheet"), join(root, "lib", "db", "schema.ts"), join(root, "lib", "texts", "registry.ts")];
    const pattern = /@\/lib\/staff\/self["']|staffTimeEntryLog|staff_time_entry_log|staffTimeEntries|staff_time_entries/;
    const hits = sources(root).filter((f) => !allowed.some((a) => f === a || f.startsWith(a + sep)) && pattern.test(readFileSync(f, "utf8")));
    assert.deepEqual(hits, []);
  });

  it("staff managers read the edit log only behind their own gate", () => {
    const page = read("app", "(app)", "staff", "[id]", "page.tsx");
    assert.match(page, /loadSelfEditLog/);
    assert.match(page, /const auth = await pageAuthStaff\(/);
  });

  it("the edit log is append-only in the database", () => {
    const migrations = readdirSync(join(root, "..", "drizzle")).filter((f) => f.endsWith(".sql"));
    const sql = migrations.map((f) => readFileSync(join(root, "..", "drizzle", f), "utf8")).join("\n");
    assert.match(sql, /CREATE TRIGGER staff_time_entry_log_append_only_rows BEFORE UPDATE OR DELETE ON "staff_time_entry_log" FOR EACH ROW/);
    assert.match(sql, /CREATE TRIGGER staff_time_entry_log_no_truncate BEFORE TRUNCATE ON "staff_time_entry_log"/);
  });
});
