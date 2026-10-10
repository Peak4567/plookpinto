/**
 * Pure presentational PromptPay QR card (F.1). Takes an already-built EMVCo payload string
 * (from the `payment-qr` Edge Function's `qr_payload`, built server-side by
 * `_shared/promptpay.ts` per E.5) and renders it with amount + receiver — it does not build or
 * validate the payload itself, and it has no knowledge of orders/payments/countdowns (that logic
 * lives in FE-3's `order/pay/[id].tsx` and `PaymentSlipFlow.tsx`).
 */
import React from 'react';
import { Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

export interface PromptPayQrProps {
  /** EMVCo QR payload string, e.g. from `payment-qr` output `qr_payload`. */
  payload: string;
  /** Amount in THB to display under the code (already formatted upstream, or raw number). */
  amount: number;
  /** Receiver name to display, e.g. `payment-qr` output `receiver_name`. */
  receiverName: string;
  /** Masked receiver account/proxy, e.g. `payment-qr` output `receiver_masked` ("xxx-xxx-1234"). */
  receiverMasked?: string | null;
  /** QR module size in px. Defaults to 220. */
  size?: number;
}

export function PromptPayQr({ payload, amount, receiverName, receiverMasked, size = 220 }: PromptPayQrProps) {
  const formattedAmount = amount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <View
      className="bg-white rounded-2xl p-5 items-center"
      accessible
      accessibilityLabel={`คิวอาร์โค้ดพร้อมเพย์ จำนวน ${formattedAmount} บาท ผู้รับ ${receiverName}`}
    >
      <Text className="font-ibm-bold text-sm text-slate-700 mb-1">สแกนเพื่อชำระผ่านพร้อมเพย์</Text>
      <View className="my-3 p-3 bg-white rounded-xl border border-slate-100">
        <QRCode value={payload} size={size} />
      </View>
      <Text className="font-ibm-bold text-xl text-slate-800">{formattedAmount} บาท</Text>
      <Text className="font-ibm text-sm text-slate-500 mt-1">ผู้รับเงิน: {receiverName}</Text>
      {receiverMasked ? <Text className="font-ibm text-xs text-slate-400 mt-0.5">{receiverMasked}</Text> : null}
    </View>
  );
}
