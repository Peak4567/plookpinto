import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { QUICK_REPLIES, formatTimeAgo } from "../lib/chat/types.ts";

describe("Live Chat Logic", () => {
  it("provides pre-configured agricultural quick replies", () => {
    assert.ok(QUICK_REPLIES.length >= 3);
    assert.ok(QUICK_REPLIES.includes("ได้รับเอกสารตรวจแปลงแล้ว"));
    assert.ok(QUICK_REPLIES.includes("ผ่านเกณฑ์ตรวจรับเข้า KRI"));
    assert.ok(QUICK_REPLIES.includes("ขอสลิปเพิ่มเติม"));
  });

  it("formats time ago appropriately", () => {
    assert.equal(formatTimeAgo("14:32"), "14:32");
    assert.equal(formatTimeAgo(""), "เมื่อสักครู่");
  });
});
