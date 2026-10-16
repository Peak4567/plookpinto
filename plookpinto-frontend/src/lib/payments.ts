// เรียก payment server (plookpinto-backend) — ดู docs/PAYMENT_SPEC.md และ AUTH-MIGRATION-DESIGN §E/§F.3
//
// ทุก request ส่ง `Authorization: Bearer <access_token>` ของ Supabase session (ต้องเป็น 2FA-elevated).
// ไม่มีการส่ง user_id ใน body/query อีกแล้ว server ระบุตัวตนจาก JWT เอง.
import { router } from 'expo-router';
import { supabase } from './supabase';

export const PAYMENT_API_URL = process.env.EXPO_PUBLIC_PAYMENT_API_URL ?? 'http://localhost:8001/api';

export type PaymentStatus = 'pending' | 'paid' | 'expired' | 'failed' | 'cancelled';

export interface QrResult {
  qr_payload: string;
  amount: number;
  expires_at: string;
  provider: string;
}

export interface PaymentStatusResult {
  status: PaymentStatus;
}

export interface PaymentConfig {
  mock: boolean;
}

const REQUEST_TIMEOUT_MS = 15000;
const NOT_SIGNED_IN_MESSAGE = 'กรุณาเข้าสู่ระบบก่อนใช้งาน';

async function currentAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

interface RawResponse {
  status: number;
  ok: boolean;
  body: any;
}

/** One HTTP attempt with the timeout applied. Throws the Thai network messages on failure. */
async function send(path: string, init: RequestInit | undefined, token: string): Promise<RawResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${PAYMENT_API_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });
    let body: any = null;
    try {
      body = await res.json();
    } catch {}
    return { status: res.status, ok: res.ok, body };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('เชื่อมต่อระบบชำระเงินไม่ได้ กรุณาลองใหม่อีกครั้ง');
    }
    if (error instanceof TypeError) {
      throw new Error('เชื่อมต่อระบบชำระเงินไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Session rejected by the server even after a refresh: sign out locally and go to login. */
async function handleUnauthorized(): Promise<void> {
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // ignore: the redirect below still happens
  }
  try {
    router.replace('/login');
  } catch {
    // navigator not ready (e.g. during boot); the auth state change already signs the UI out
  }
}

/**
 * Authenticated request. On HTTP 401: refresh the Supabase session once and retry. A second 401
 * signs the user out and routes to /login (design F.3).
 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let token = await currentAccessToken();
  if (!token) throw new Error(NOT_SIGNED_IN_MESSAGE);

  let res = await send(path, init, token);

  if (res.status === 401) {
    const { data } = await supabase.auth.refreshSession();
    token = data.session?.access_token ?? null;
    if (!token) {
      await handleUnauthorized();
      throw new Error(NOT_SIGNED_IN_MESSAGE);
    }
    res = await send(path, init, token);
    if (res.status === 401) {
      await handleUnauthorized();
      throw new Error(NOT_SIGNED_IN_MESSAGE);
    }
  }

  if (!res.ok) {
    throw new Error(res.body?.error || res.body?.message || 'ระบบชำระเงินขัดข้อง กรุณาลองใหม่อีกครั้ง');
  }
  return res.body as T;
}

/** ขอ QR สำหรับชำระเงิน. ownership ตรวจที่ server (payment.user_id ต้องเป็นผู้เรียก). */
export function requestQr(paymentId: number | string) {
  return request<QrResult>(`/payments/checkout/${paymentId}/qr`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

/** สถานะการชำระเงิน. ownership ตรวจที่ server. */
export function getPaymentStatus(paymentId: number | string) {
  return request<PaymentStatusResult>(`/payments/checkout/${paymentId}/status`);
}

/** จ่ายจำลอง (server รับเฉพาะเมื่อ provider=mock + ALLOW_MOCK_PAY=true + ไม่ใช่ production). */
export function mockPay(paymentId: number | string) {
  return request<{ success?: boolean }>(`/payments/mock/${paymentId}/pay`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

/**
 * โหมดทดสอบ/ค่าการตั้งค่า. ต้อง login แล้ว ถ้าไม่ได้ login หรือ server ไม่มี endpoint
 * จะถือว่าไม่ใช่โหมดทดสอบ.
 */
export async function getPaymentConfig(): Promise<PaymentConfig> {
  try {
    const cfg = await request<{ mock?: boolean; provider?: string }>('/payments/config');
    return { mock: cfg?.mock === true || cfg?.provider === 'mock' };
  } catch {
    return { mock: false };
  }
}

/**
 * Admin only. Returns a one-time URL (valid ~60 s) for the payouts CSV. The screen opens it with
 * `Linking.openURL(url)`, because a browser cannot send the Bearer header (design E.2).
 */
export async function exportPayoutsCsvUrl(status: PaymentStatus | string | null = null): Promise<string> {
  const res = await request<{ url: string }>('/payments/admin/payouts/export-link', {
    method: 'POST',
    body: JSON.stringify({ status }),
  });
  if (!res?.url) throw new Error('ไม่สามารถสร้างลิงก์ดาวน์โหลดได้ กรุณาลองใหม่อีกครั้ง');
  return res.url;
}
