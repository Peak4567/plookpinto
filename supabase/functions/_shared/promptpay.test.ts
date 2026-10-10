// _shared/promptpay.test.ts — Owner: BE-3
// Run with: deno test supabase/functions/_shared/promptpay.test.ts
//
// crc16ccitt is checked against the well-known CRC-16/CCITT-FALSE standard
// check value for ASCII "123456789" (0x29B1) — this is a documented
// standard test vector, not specific to PromptPay, so it is NOT a VERIFY item.
//
// buildPromptPayPayload full-string vectors ARE marked VERIFY: the TLV
// layout follows DESIGN-V2.md §E.5 exactly, but has not been scanned by a
// real banking app. Peak4567 must confirm with a live scan before go-live.

import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildPromptPayPayload, crc16ccitt, maskProxy } from "./promptpay.ts";

Deno.test("crc16ccitt matches CRC-16/CCITT-FALSE standard check value", () => {
  // Standard check value for input "123456789" under CRC-16/CCITT-FALSE
  // (poly 0x1021, init 0xFFFF, no reflect, no final xor) is 0x29B1.
  assertEquals(crc16ccitt("123456789"), "29B1");
});

Deno.test("crc16ccitt is deterministic and 4 uppercase hex chars", () => {
  const out = crc16ccitt("00020101021229370016A000000677010111011300668123456785802TH530376454061.006304");
  assertEquals(out.length, 4);
  assertEquals(out, out.toUpperCase());
});

Deno.test("buildPromptPayPayload: phone proxy — structure and CRC (VERIFY vs real scan)", () => {
  const payload = buildPromptPayPayload({ proxyType: "phone", proxyValue: "0812345678", amount: 1.0 });

  // Format indicator (tag 00, len 02, "01" -> "000201") + point-of-
  // initiation method (tag 01, len 02, "12" -> "010212"). BUGFIX (found by
  // `deno test`): this assertion previously expected "00020102", which
  // drops the "01" tag id byte of the point-of-initiation field — that
  // string never appears in a real EMVCo/PromptPay QR (the well-known
  // real-world prefix is "000201010212..."), so the test itself was wrong,
  // not promptpay.ts.
  assertEquals(payload.startsWith("000201010212"), true);
  // Merchant account info (tag 29) contains the AID and the phone subfield
  // "0066" + phone without leading 0 (0812345678 -> 812345678)
  assertEquals(payload.includes("A000000677010111"), true);
  assertEquals(payload.includes("0066812345678"), true);
  // Currency THB (764) and country TH present
  assertEquals(payload.includes("5303764"), true);
  assertEquals(payload.includes("5802TH"), true);
  // Amount field present with 2 decimals
  assertEquals(payload.includes("54041.00") || payload.includes("5404") && payload.includes("1.00"), true);
  // CRC tag present and payload ends with 4 hex chars matching our own crc16ccitt
  const withoutCrc = payload.slice(0, -4);
  const crc = payload.slice(-4);
  assertEquals(withoutCrc.endsWith("6304"), true);
  assertEquals(crc16ccitt(withoutCrc), crc);
});

Deno.test("buildPromptPayPayload: national_id proxy uses tag 02 length 13", () => {
  const payload = buildPromptPayPayload({ proxyType: "national_id", proxyValue: "1234567890123", amount: 25.5 });
  assertEquals(payload.includes("02131234567890123"), true);
});

Deno.test("buildPromptPayPayload: ewallet proxy uses tag 03 length 15", () => {
  const payload = buildPromptPayPayload({ proxyType: "ewallet", proxyValue: "123456789012345", amount: 100 });
  assertEquals(payload.includes("03" + "15" + "123456789012345"), true);
});

Deno.test("buildPromptPayPayload: rejects invalid proxy lengths", () => {
  assertThrows(() => buildPromptPayPayload({ proxyType: "phone", proxyValue: "081234", amount: 10 }));
  assertThrows(() => buildPromptPayPayload({ proxyType: "national_id", proxyValue: "123", amount: 10 }));
  assertThrows(() => buildPromptPayPayload({ proxyType: "ewallet", proxyValue: "123", amount: 10 }));
});

Deno.test("buildPromptPayPayload: rejects non-positive amount", () => {
  assertThrows(() => buildPromptPayPayload({ proxyType: "phone", proxyValue: "0812345678", amount: 0 }));
  assertThrows(() => buildPromptPayPayload({ proxyType: "phone", proxyValue: "0812345678", amount: -5 }));
});

Deno.test("maskProxy never reveals more than last 4 digits", () => {
  assertEquals(maskProxy("phone", "0812345678"), "xxx-xxx-5678");
  assertEquals(maskProxy("national_id", "1234567890123"), "xxx-xxx-0123");
});
