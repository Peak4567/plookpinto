// เรียก payment server (plookpinto-backend) — ดู docs/PAYMENT_SPEC.md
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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${PAYMENT_API_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      signal: controller.signal,
    });
    let body: any = null;
    try {
      body = await res.json();
    } catch {}
    if (!res.ok) {
      throw new Error(body?.error || body?.message || 'ระบบชำระเงินขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
    return body as T;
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

export function requestQr(paymentId: number | string, userId: number | string) {
  return request<QrResult>(`/payments/checkout/${paymentId}/qr`, {
    method: 'POST',
    body: JSON.stringify({ user_id: Number(userId) }),
  });
}

export function getPaymentStatus(paymentId: number | string, userId: number | string) {
  return request<PaymentStatusResult>(`/payments/checkout/${paymentId}/status?user_id=${Number(userId)}`);
}

export function mockPay(paymentId: number | string) {
  return request<{ success?: boolean }>(`/payments/mock/${paymentId}/pay`, { method: 'POST', body: JSON.stringify({}) });
}

/** ถ้า server ไม่มี endpoint นี้ ให้ถือว่าไม่ใช่โหมดทดสอบ (หน้าชำระเงินยังเช็ก provider จาก requestQr ด้วย) */
export async function getPaymentConfig(): Promise<PaymentConfig> {
  try {
    const cfg = await request<{ mock?: boolean; provider?: string }>('/payments/config');
    return { mock: cfg?.mock === true || cfg?.provider === 'mock' };
  } catch {
    return { mock: false };
  }
}
