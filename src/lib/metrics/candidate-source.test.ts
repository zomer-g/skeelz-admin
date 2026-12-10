import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchSignups, type GaSignupRow } from "./candidate-source";

const attrs = { source: "google", medium: "organic", campaign: "(organic)", channelGroup: "Organic Search", deviceCategory: "mobile" };
const row = (minute: string, extra: Partial<GaSignupRow> = {}): GaSignupRow => ({
  minute: new Date(minute),
  eventName: "sign_up_second_phase_complete",
  count: 1,
  ...attrs,
  ...extra,
});

describe("matchSignups", () => {
  it("takes the sign-up in the Contact's minute, and none farther than 90 seconds", () => {
    const rows = [row("2026-12-01T10:00:00Z"), row("2026-12-01T12:00:00Z", { source: "facebook" })];
    const out = matchSignups(
      [
        { id: "a", createdAt: new Date("2026-12-01T10:00:20Z") },
        { id: "b", createdAt: new Date("2026-12-01T11:00:00Z") },
      ],
      rows,
    );
    assert.equal(out.length, 1);
    assert.equal(out[0]!.contactId, "a");
    assert.equal(out[0]!.deltaSeconds, 10);
    assert.equal(out[0]!.ambiguous, false);
  });

  it("gives each event to one Contact, the nearest first", () => {
    const out = matchSignups(
      [
        { id: "far", createdAt: new Date("2026-12-01T10:01:20Z") },
        { id: "near", createdAt: new Date("2026-12-01T10:00:35Z") },
      ],
      [row("2026-12-01T10:00:00Z")],
    );
    assert.deepEqual(out.map((m) => m.contactId), ["near"]);
  });

  it("marks the match ambiguous when another close sign-up came from elsewhere", () => {
    const out = matchSignups(
      [{ id: "a", createdAt: new Date("2026-12-01T10:00:30Z") }],
      [row("2026-12-01T10:00:00Z"), row("2026-12-01T10:01:00Z", { source: "facebook", channelGroup: "Paid Social" })],
    );
    assert.equal(out.length, 1);
    assert.equal(out[0]!.ambiguous, true);
  });

  it("an event counted twice serves two Contacts", () => {
    const out = matchSignups(
      [
        { id: "a", createdAt: new Date("2026-12-01T10:00:10Z") },
        { id: "b", createdAt: new Date("2026-12-01T10:00:50Z") },
      ],
      [row("2026-12-01T10:00:00Z", { count: 2 })],
    );
    assert.equal(out.length, 2);
  });
});
