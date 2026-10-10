/**
 * Typed wrappers for the PromptPay payment Edge Functions (package FE-3,
 * supabase/DESIGN-V2.md E.5). Used by `order/pay/[id].tsx`, `wallet/topup/[channel].tsx` and
 * `src/components/PaymentSlipFlow.tsx`.
 */
import { callEdge } from './core';
import type { PaymentQrInput, PaymentQrOutput, PaymentSlipVerifyInput, PaymentSlipVerifyOutput } from '../../types/api';

export function paymentQr(input: PaymentQrInput): Promise<PaymentQrOutput> {
  return callEdge<PaymentQrOutput>('payment-qr', { ...input });
}

export function paymentSlipVerify(input: PaymentSlipVerifyInput): Promise<PaymentSlipVerifyOutput> {
  return callEdge<PaymentSlipVerifyOutput>('payment-slip-verify', { ...input });
}
