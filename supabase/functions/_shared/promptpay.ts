// _shared/promptpay.ts — Owner: BE-3 (supabase/DESIGN-V2.md §E.5)
//
// Pure, dependency-free functions for building a PromptPay EMVCo QR payload
// with a fixed ("dynamic QR") amount, generated server-side so the amount can
// never be edited by the client / wallet app before paying.
//
// Spec (copied from DESIGN-V2.md §E.5):
//   00 02 "01"                       payload format indicator
//   01 02 "12"                       dynamic QR (amount present)
//   29 LL  00 16 "A000000677010111"  PromptPay AID
//          01 13 "0066" + phone without leading 0   (proxyType phone)
//       or 02 13 national id / tax id               (proxyType national_id)
//       or 03 15 e-wallet id                         (proxyType ewallet)
//   53 03 "764"                      THB
//   54 LL amount with 2 decimals (e.g. "150.00")
//   58 02 "TH"
//   63 04 CRC16-CCITT-FALSE (poly 0x1021, init 0xFFFF) over the whole string
//          including "6304", uppercase hex
//
// VERIFY: the exact byte layout matches the EMVCo / Bank of Thailand
// PromptPay QR spec as commonly implemented by other open-source libraries,
// but this has NOT been scanned by a real banking app. Peak4567 must scan a
// generated QR with a banking app before go-live (see DESIGN-V2.md §E.5).

export type PromptPayProxyType = "phone" | "national_id" | "ewallet";

export interface BuildPromptPayPayloadInput {
  proxyType: PromptPayProxyType;
  /** Digits only. phone: 10 digits starting with 0. national_id: 13 digits. ewallet: 15 digits. */
  proxyValue: string;
  /** THB amount, > 0, at most 2 decimal places. */
  amount: number;
}

const PROMPTPAY_AID = "A000000677010111";

/** Builds one EMVCo TLV field: 2-digit id + 2-digit length + value. */
function tlv(id: string, value: string): string {
  const length = value.length.toString().padStart(2, "0");
  if (value.length > 99) {
    // EMVCo length field is exactly 2 digits; guard against programmer error.
    throw new Error(`promptpay: TLV value too long for id ${id}`);
  }
  return `${id}${length}${value}`;
}

/** Keeps only ASCII digits. */
function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * CRC16-CCITT-FALSE (poly 0x1021, init 0xFFFF, no final XOR, MSB-first),
 * returned as 4 uppercase hex characters. This is the checksum variant used
 * by the EMVCo QR Code spec (and thus PromptPay).
 */
export function crc16ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= (input.charCodeAt(i) & 0xff) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function buildProxyField(proxyType: PromptPayProxyType, proxyValue: string): string {
  const digits = digitsOnly(proxyValue);

  if (proxyType === "phone") {
    if (digits.length !== 10 || digits[0] !== "0") {
      throw new Error("promptpay: phone proxy must be 10 digits starting with 0");
    }
    // "0066" + phone without leading 0 => 4 + 9 = 13 chars (tag 01, length 13)
    const withoutLeadingZero = digits.slice(1);
    return tlv("01", `0066${withoutLeadingZero}`);
  }

  if (proxyType === "national_id") {
    if (digits.length !== 13) {
      throw new Error("promptpay: national_id proxy must be 13 digits");
    }
    return tlv("02", digits);
  }

  if (proxyType === "ewallet") {
    if (digits.length !== 15) {
      throw new Error("promptpay: ewallet proxy must be 15 digits");
    }
    return tlv("03", digits);
  }

  throw new Error(`promptpay: unknown proxyType ${proxyType as string}`);
}

/**
 * Builds the full EMVCo PromptPay payload string for a fixed amount
 * ("dynamic QR"). Pure function — no I/O, safe to unit test.
 */
export function buildPromptPayPayload(input: BuildPromptPayPayloadInput): string {
  const { proxyType, proxyValue, amount } = input;

  if (!(amount > 0) || !Number.isFinite(amount)) {
    throw new Error("promptpay: amount must be a positive finite number");
  }
  // At most 2 decimal places (THB has no smaller denomination here).
  const amountStr = amount.toFixed(2);
  if (!/^\d+\.\d{2}$/.test(amountStr)) {
    throw new Error("promptpay: amount formatting failed");
  }

  const merchantAccountInfo = tlv("00", PROMPTPAY_AID) + buildProxyField(proxyType, proxyValue);

  const withoutCrc =
    tlv("00", "01") +
    tlv("01", "12") +
    tlv("29", merchantAccountInfo) +
    tlv("53", "764") +
    tlv("54", amountStr) +
    tlv("58", "TH") +
    "6304"; // CRC tag id ("63") + length ("04"), value appended after checksum

  const crc = crc16ccitt(withoutCrc);
  return `${withoutCrc}${crc}`;
}

/**
 * Masks a PromptPay proxy value for display to the buyer, e.g. "xxx-xxx-1234".
 * Never reveals more than the last 4 digits.
 */
export function maskProxy(_proxyType: PromptPayProxyType, proxyValue: string): string {
  const digits = digitsOnly(proxyValue);
  const last4 = digits.slice(-4).padStart(4, "x");
  return `xxx-xxx-${last4}`;
}
