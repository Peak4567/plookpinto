import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluateSlipAmountMatch } from "../lib/slips/types.ts";

describe("Payment Slip Verification Logic", () => {
  it("verifies exact amount match as verified", () => {
    const res = evaluateSlipAmountMatch(12450, 12450);
    assert.equal(res.isMatch, true);
    assert.equal(res.difference, 0);
    assert.equal(res.status, "verified");
  });

  it("identifies underpaid transfer as mismatch", () => {
    const res = evaluateSlipAmountMatch(8900, 9800);
    assert.equal(res.isMatch, false);
    assert.equal(res.difference, -900);
    assert.equal(res.status, "mismatch");
  });

  it("identifies overpaid transfer as mismatch", () => {
    const res = evaluateSlipAmountMatch(1500, 1200);
    assert.equal(res.isMatch, false);
    assert.equal(res.difference, 300);
    assert.equal(res.status, "mismatch");
  });

  it("handles decimal tolerances accurately", () => {
    const res = evaluateSlipAmountMatch(1280.00, 1280.00);
    assert.equal(res.isMatch, true);
    assert.equal(res.difference, 0);
  });
});
