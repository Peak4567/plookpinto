import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { searchPlatform, getSuggestionParts } from "../lib/search/types.ts";

describe("Global Platform Search Logic (Google / YouTube Style)", () => {
  it("matches 'ตรวจสลิป' and 'ตรวจสอบฟาร์ม' when searching for prefix 'ตร'", () => {
    const results = searchPlatform("ตร");
    const titles = results.map((r) => r.title);

    assert.ok(
      titles.some((t) => t.includes("ตรวจสลิป")),
      "Should include 'ตรวจสลิป'"
    );
    assert.ok(
      titles.some((t) => t.includes("ตรวจสอบฟาร์ม")),
      "Should include 'ตรวจสอบฟาร์ม'"
    );

    // Verify ranking places items starting with 'ตร' at the top
    assert.ok(results[0].title.startsWith("ตรวจ"));
  });

  it("splits title into before, match, and after for YouTube-style suggestion highlights", () => {
    const parts = getSuggestionParts("ตรวจสลิป", "ตร");
    assert.equal(parts.before, "");
    assert.equal(parts.match, "ตร");
    assert.equal(parts.after, "วจสลิป");
  });

  it("finds specific order by partial number '0901'", () => {
    const results = searchPlatform("0901");
    assert.ok(results.length > 0);
    assert.equal(results[0].id, "rec-order-0901");
    assert.equal(results[0].href, "/orders");
  });

  it("finds produce catalog when searching 'เมลอน' or 'มะม่วง'", () => {
    const results = searchPlatform("เมลอน");
    assert.ok(results.some((r) => r.href === "/products" || r.title.includes("เมลอน")));
  });

  it("returns default top shortcuts when query is empty", () => {
    const results = searchPlatform("");
    assert.equal(results.length, 6);
  });
});
