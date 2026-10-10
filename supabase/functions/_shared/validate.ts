// _shared/validate.ts
// Owner: BE-1
//
// ฟังก์ชันตรวจสอบ input ที่ใช้ร่วมกันทุก Edge Function ทุกตัวโยน AppError
// (VALIDATION_ERROR, 400) เมื่อไม่ผ่าน

import { AppError } from "./errors.ts";

function invalid(message: string): never {
  throw new AppError("VALIDATION_ERROR", 400, message);
}

export function str(
  v: unknown,
  opts: { min?: number; max?: number; pattern?: RegExp } = {},
): string {
  if (typeof v !== "string") {
    invalid("ข้อมูลต้องเป็นข้อความ");
  }
  const s = v as string;
  if (opts.min !== undefined && s.length < opts.min) {
    invalid(`ข้อความต้องมีความยาวอย่างน้อย ${opts.min} ตัวอักษร`);
  }
  if (opts.max !== undefined && s.length > opts.max) {
    invalid(`ข้อความต้องมีความยาวไม่เกิน ${opts.max} ตัวอักษร`);
  }
  if (opts.pattern && !opts.pattern.test(s)) {
    invalid("รูปแบบข้อความไม่ถูกต้อง");
  }
  return s;
}

export function int(v: unknown, opts: { min?: number; max?: number } = {}): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    invalid("ข้อมูลต้องเป็นเลขจำนวนเต็ม");
  }
  if (opts.min !== undefined && n < opts.min) {
    invalid(`ค่าต้องไม่น้อยกว่า ${opts.min}`);
  }
  if (opts.max !== undefined && n > opts.max) {
    invalid(`ค่าต้องไม่เกิน ${opts.max}`);
  }
  return n;
}

export function money(v: unknown, opts: { min?: number; max?: number } = {}): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) {
    invalid("ข้อมูลจำนวนเงินไม่ถูกต้อง");
  }
  const rounded = Math.round(n * 100) / 100;
  if (opts.min !== undefined && rounded < opts.min) {
    invalid(`จำนวนเงินต้องไม่น้อยกว่า ${opts.min}`);
  }
  if (opts.max !== undefined && rounded > opts.max) {
    invalid(`จำนวนเงินต้องไม่เกิน ${opts.max}`);
  }
  return rounded;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function uuid(v: unknown): string {
  if (typeof v !== "string" || !UUID_RE.test(v)) {
    invalid("รูปแบบ id ไม่ถูกต้อง");
  }
  return v as string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function email(v: unknown): string {
  if (typeof v !== "string" || !EMAIL_RE.test(v)) {
    invalid("รูปแบบอีเมลไม่ถูกต้อง");
  }
  return (v as string).trim().toLowerCase();
}

export function maskEmail(emailValue: string): string {
  const atIndex = emailValue.indexOf("@");
  if (atIndex <= 0) {
    return emailValue;
  }
  const local = emailValue.slice(0, atIndex);
  const domain = emailValue.slice(atIndex);
  if (local.length <= 2) {
    return `${local[0] ?? ""}*${domain}`;
  }
  const visible = local.slice(0, 2);
  return `${visible}${"*".repeat(Math.max(local.length - 2, 1))}${domain}`;
}
