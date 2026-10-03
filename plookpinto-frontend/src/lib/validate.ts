/** Pure validation/formatting helpers — no React Native imports. */

export function firstParam(p: string | string[] | undefined | null): string {
  if (Array.isArray(p)) return p[0] ?? '';
  return p ?? '';
}

export function parseMoney(
  input: string,
  opts?: { min?: number; max?: number; allowZero?: boolean }
): number | null {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/\s+/g, '');
  if (s === '') return null;

  if (s.includes(',')) {
    if (s.includes('.')) {
      // ',' is a thousands separator alongside a '.' decimal separator
      s = s.replace(/,/g, '');
    } else {
      // treat ',' as the decimal separator
      s = s.replace(',', '.');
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
  const max = opts?.max ?? 1_000_000;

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
