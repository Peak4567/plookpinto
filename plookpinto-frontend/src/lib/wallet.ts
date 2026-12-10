import { callRpc } from './api/core';
import { PAYMENT_API_URL } from './payments';
import { supabase } from './supabase';

export type WalletGatewayId = 'kbank_qr' | 'truemoney_qr';

export interface WalletGatewayStatus {
  provider: WalletGatewayId;
  display_name: string;
  enabled: boolean;
  is_sandbox: boolean;
  ready: boolean;
  status: 'unconfigured' | 'ready' | 'error';
  message: string;
}

export interface WalletTransaction {
  id: number;
  amount: number;
  type: 'credit' | 'debit' | string;
  reason: string | null;
  created_by: string | null;
  created_at: string;
}

export interface MyWalletData {
  balance: number;
  transactions: WalletTransaction[];
  gateways: WalletGatewayStatus[];
}

export interface TopupQrData {
  id: number;
  amount: number;
  provider: WalletGatewayId;
  qr_payload: string;
  expires_at: string;
  status: 'pending' | 'paid' | 'expired' | 'failed' | 'cancelled';
}

export interface TopupStatusData {
  status: 'pending' | 'paid' | 'expired' | 'failed' | 'cancelled';
  amount: number;
  new_balance: number;
}

export async function getMyWallet(): Promise<MyWalletData> {
  const data = await callRpc<MyWalletData>('get_my_wallet');
  return {
    balance: Number(data?.balance ?? 0),
    transactions: Array.isArray(data?.transactions) ? data.transactions : [],
    gateways: Array.isArray(data?.gateways) ? data.gateways : [],
  };
}

export async function payOrderWithWallet(paymentId: number): Promise<{
  success: boolean;
  payment_id: number;
  new_balance: number;
}> {
  return callRpc('pay_order_with_wallet', { p_payment_id: paymentId });
}

async function getBearerToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('กรุณาเข้าสู่ระบบก่อนใช้งาน');
  return token;
}

async function walletFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getBearerToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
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
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(body?.error || body?.message || 'ระบบเติมเงินยังไม่สามารถใช้งานได้ในขณะนี้');
    }
    return body as T;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('เชื่อมต่อระบบเติมเงินไม่ได้ กรุณาลองใหม่อีกครั้ง');
    }
    if (err instanceof TypeError) {
      throw new Error('เชื่อมต่อเซิร์ฟเวอร์ชำระเงินไม่ได้ กรุณาตรวจสอบการเชื่อมต่อ');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function createWalletTopup(
  amount: number,
  provider: WalletGatewayId,
): Promise<TopupQrData> {
  const res = await walletFetch<{ success: boolean; topup: TopupQrData }>('/wallet/topup', {
    method: 'POST',
    body: JSON.stringify({ amount, provider }),
  });
  return res.topup;
}

export async function getWalletTopupStatus(topupId: number): Promise<TopupStatusData> {
  return walletFetch<TopupStatusData>(`/wallet/topup/${topupId}/status`);
}
