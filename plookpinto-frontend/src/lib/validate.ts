/** Pure validation/formatting helpers — no React Native imports. */

export function firstParam(p: string | string[] | undefined | null): string {
  if (Array.isArray(p)) return p[0] ?? '';
  return p ?? '';
}

/** Thousands-grouped amount: "1,000", "12,345,678", optionally with ".xx" decimals. */
const THOUSANDS_RE = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/;
/** Comma as decimal separator: "100,5" / "100,50" (no dot, at most 2 digits after the comma). */
const DECIMAL_COMMA_RE = /^\d+,\d{1,2}$/;

export function parseMoney(
  input: string,
  opts?: { min?: number; max?: number; allowZero?: boolean }
): number | null {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/\s+/g, '');
  if (s === '') return null;

  if (s.includes(',')) {
    if (THOUSANDS_RE.test(s)) {
      // ',' used as thousands grouping, e.g. "1,000" or "1,000.50"
      s = s.replace(/,/g, '');
    } else if (!s.includes('.') && DECIMAL_COMMA_RE.test(s)) {
      // ',' used as the decimal separator, e.g. "100,50"
      s = s.replace(',', '.');
    } else {
      return null;
    }
  }

  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;

  const n = Number(s);
  if (!Number.isFinite(n) || Number.isNaN(n)) return null;

  const allowZero = opts?.allowZero ?? false;
  const max = opts?.max ?? 10_000_000;
  const defaultMin = allowZero ? 0 : 0;
  const min = opts?.min ?? defaultMin;

  if (!allowZero && n <= 0) return null;
  if (n < min) return null;
  if (n > max) return null;

  return roundMoney(n);
}

export function parseIntStrict(
  input: string,
  opts?: { min?: number; max?: number }
): number | null {
  if (typeof input !== 'string') return null;
  const s = input.trim();
  if (!/^\d+$/.test(s)) return null;

  const n = Number(s);
  if (!Number.isFinite(n) || Number.isNaN(n)) return null;

  const min = opts?.min ?? 0;
  const max = opts?.max ?? 2_147_483_647; // int4 upper bound (DB ids)

  if (n < min || n > max) return null;

  return n;
}

export function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&');
}

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function isValidEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

export function isValidThaiPhone(s: string): boolean {
  const digits = s.replace(/[\s-]/g, '');
  if (!/^\d+$/.test(digits)) return false;
  if (digits.length !== 9 && digits.length !== 10) return false;
  return digits.startsWith('0');
}
