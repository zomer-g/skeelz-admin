import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActiveRow } from "./cases";
import { caseValues } from "./copy-values";

const row = (id: string, fact: Record<string, unknown>, shownAt?: string): ActiveRow =>
  ({
    a: { fact: { id, candidateName: null, candidateEmail: null, jobTitle: null, company: null, createdAt: new Date("2026-12-01T10:00:00Z"), ...fact } },
    shown: shownAt ? { status: "נשלחו קו\"ח", at: new Date(shownAt) } : null,
    moved: new Date(),
  }) as unknown as ActiveRow;

const fmt = (d: Date) => d.toISOString().slice(0, 10);

describe("copying from /pipeline/active", () => {
  const rows = [
    row("a", { candidateName: "דנה\tלוי", candidateEmail: "Dana@X.com", jobTitle: "רכזת", company: "שכולו טוב" }, "2026-12-05T09:00:00Z"),
    row("b", { candidateName: "דנה לוי", candidateEmail: "dana@x.com", jobTitle: "מדריכה", company: "שכולו טוב" }),
    row("c", { candidateName: null, candidateEmail: null }),
  ];

  it("emails once each, lower-cased", () => {
    assert.deepEqual(caseValues(rows, "email", new Map(), null, fmt).values, ["dana@x.com"]);
  });

  it("phones once each by their digits", () => {
    const phones = new Map([["a", "054-1234567"], ["b", "+972541234567"], ["c", "03-7654321"]]);
    assert.deepEqual(caseValues(rows, "phone", phones, null, fmt).values, ["054-1234567", "03-7654321"]);
  });

  it("one tab-separated line per case with a header, and the change date when the list shows one", () => {
    const out = caseValues(rows, "people", new Map(), 'עבר ל"נשלחו קו"ח"', fmt);
    assert.equal(out.header, 'שם\tמשרה\tחברה\tתאריך הגשה\tעבר ל"נשלחו קו"ח"');
    assert.deepEqual(out.values, [
      "דנה לוי\tרכזת\tשכולו טוב\t2026-12-01\t2026-12-05",
      "דנה לוי\tמדריכה\tשכולו טוב\t2026-12-01\t",
      "(ללא שם)\t\t\t2026-12-01\t",
    ]);
    assert.equal(caseValues(rows, "people", new Map(), null, fmt).header, "שם\tמשרה\tחברה\tתאריך הגשה");
  });

  it("names carry no email or phone", () => {
    const out = caseValues(rows, "people", new Map([["a", "054-1234567"]]), null, fmt);
    assert.ok(out.values.every((v) => !v.includes("@") && !v.includes("054")));
  });
});
