import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateRejectionReason } from "../lib/audits/types.ts";

describe("Farm Store Certification & Audit Logic", () => {
  it("rejects empty or whitespace rejection reason", () => {
    assert.equal(validateRejectionReason("").valid, false);
    assert.equal(validateRejectionReason("   ").valid, false);
    assert.equal(validateRejectionReason(undefined).valid, false);
  });

  it("rejects reasons longer than 500 characters", () => {
    const longReason = "A".repeat(501);
    const res = validateRejectionReason(longReason);
    assert.equal(res.valid, false);
    assert.match(res.error!, /500 ตัวอักษร/);
  });

  it("accepts valid concise rejection reasons", () => {
    const validReason = "ภาพถ่ายใบรับรอง GAP เบลอและไม่สามารถอ่านหมายเลขรับรองได้ กรุณาถ่ายใหม่ให้ชัดเจน";
    const res = validateRejectionReason(validReason);
    assert.equal(res.valid, true);
  });
});
