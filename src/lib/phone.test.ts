import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dialable, telHref, uniquePhones } from "./phone";

describe("phone numbers turn into dialable tel: links", () => {
  it("Israeli numbers in every shape become +972", () => {
    for (const raw of ["054-1234567", "0541234567", "054 123 4567", "+972 54-123-4567", "972541234567", "+972-054-1234567", "(054) 1234567"]) {
      assert.equal(dialable(raw), "+972541234567", raw);
    }
    assert.equal(dialable("03-1234567"), "+97231234567");
    assert.equal(dialable("077-1234567"), "+972771234567");
  });

  it("other international numbers keep their country code", () => {
    assert.equal(dialable("+1 (212) 555-0100"), "+12125550100");
  });

  it("anything that is not a number gives null", () => {
    for (const raw of [null, undefined, "", "אין", "12345", "054-123", "1234567890", "+972 12"]) assert.equal(dialable(raw), null, String(raw));
  });

  it("telHref wraps it, or gives null", () => {
    assert.equal(telHref("054-1234567"), "tel:+972541234567");
    assert.equal(telHref("לא ידוע"), null);
  });

  it("uniquePhones keeps each dialled number once, as typed, in order", () => {
    assert.deepEqual(uniquePhones(["054-1234567", null, "+972541234567", "03-1234567", "x"]), ["054-1234567", "03-1234567"]);
  });
});
