/**
 * Wallet top-up via PromptPay QR (package FE-3, supabase/DESIGN-V2.md F.2 / E.5
 * `payment-qr {purpose:'wallet_topup'}`). Replaces the old demo "free top-up" flow
 * (`adjust_wallet_balance`) with the real QR + slip-verify flow shared via `PaymentSlipFlow`.
 */
import { FontAwesome } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { PaymentSlipFlow } from '../../../../components/PaymentSlipFlow';
import { paymentQr } from '../../../../lib/api/payments';
import { toThaiMessage } from '../../../../lib/errors';
import { getPublicSettings } from '../../../../lib/settings';
import { parseMoney } from '../../../../lib/validate';
import type { PaymentQrOutput } from '../../../../types/api';

const DEFAULT_MIN = 20;
const DEFAULT_MAX = 50000;
const QUICK_AMOUNTS = [100, 300, 500, 1000, 2000];

export default function TopUpAmountScreen() {
  const router = useRouter();

  const [amount, setAmount] = useState('');
  const [minAmount, setMinAmount] = useState(DEFAULT_MIN);
  const [maxAmount, setMaxAmount] = useState(DEFAULT_MAX);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [payment, setPayment] = useState<PaymentQrOutput | null>(null);
  const isSubmittingRef = useRef(false);
  // Kept ONLY for retries of the same amount (`payment-qr` returns the existing live payment for
  // the same key — E.5). A new key is generated when the amount changes, when the previous QR has
  // expired, and after a successful top-up, so a key is never reused for a different payment.
  const idempotencyKeyRef = useRef<string>(Crypto.randomUUID());
  const keyAmountRef = useRef<number | null>(null);
  const lastPaymentRef = useRef<PaymentQrOutput | null>(null);

  useEffect(() => {
    getPublicSettings().then((settings) => {
      if (settings?.payment) {
        setMinAmount(settings.payment.topup_min);
        setMaxAmount(settings.payment.topup_max);
      }
    });
  }, []);

  // Same parsing as submit (accepts "1,000" / "100,50"); anything unparseable counts as 0.
  const numAmount = parseMoney(amount) ?? 0;

  const handleGenerateQr = async () => {
    if (isSubmittingRef.current) return;
    const parsed = parseMoney(amount, { min: minAmount, max: maxAmount });
    if (parsed === null) {
      Alert.alert(
        'แจ้งเตือน',
        `กรุณากรอกจำนวนเงินให้ถูกต้อง (ขั้นต่ำ ฿${minAmount.toLocaleString()} สูงสุด ฿${maxAmount.toLocaleString()})`
      );
      return;
    }
    // New key when the amount differs from the one the current key was issued for, or when the
    // previous QR has already expired (a fresh payment must not reuse an expired idempotency key).
    const prev = lastPaymentRef.current;
    const prevExpired = prev !== null && new Date(prev.expires_at).getTime() <= Date.now();
    if (keyAmountRef.current !== parsed || prevExpired) {
      idempotencyKeyRef.current = Crypto.randomUUID();
    }
    keyAmountRef.current = parsed;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const qr = await paymentQr({
        purpose: 'wallet_topup',
        amount: parsed,
        idempotency_key: idempotencyKeyRef.current,
      });
      lastPaymentRef.current = qr;
      if (new Date(qr.expires_at).getTime() <= Date.now()) {
        // Server handed back an already-expired QR: rotate the key for the next attempt.
        idempotencyKeyRef.current = Crypto.randomUUID();
        keyAmountRef.current = null;
      }
      setPayment(qr);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handlePaid = () => {
    idempotencyKeyRef.current = Crypto.randomUUID();
    keyAmountRef.current = null;
    lastPaymentRef.current = null;
    router.replace('/wallet');
    Alert.alert('เติมเงินสำเร็จ', 'เติมเงินเข้ากระเป๋าเรียบร้อยแล้ว');
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity
          onPress={() => (payment ? setPayment(null) : router.back())}
          className="pr-3"
        >
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">เติมเงินด้วยพร้อมเพย์</Text>
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {!payment ? (
          <>
            <Text className="font-ibm-bold text-sm text-slate-600 mb-2">จำนวนเงินที่ต้องการเติม</Text>
            <View className="bg-white rounded-xl border border-slate-200 flex-row items-center px-4 mb-4">
              <Text className="font-ibm-bold text-2xl text-[#5b8c4d] mr-2">฿</Text>
              <TextInput
                className="flex-1 font-ibm-bold text-2xl text-slate-800 py-4"
                placeholder="0.00"
                placeholderTextColor="#cbd5e1"
                keyboardType="decimal-pad"
                value={amount}
                onChangeText={setAmount}
              />
            </View>

            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {QUICK_AMOUNTS.map((a) => (
                <TouchableOpacity
                  key={a}
                  onPress={() => setAmount(String(a))}
                  className="bg-white border border-slate-200 rounded-xl px-4 py-2"
                >
                  <Text className="font-ibm-bold text-xs text-slate-600">+{a.toLocaleString()}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text className="font-ibm text-[11px] text-slate-400 mt-4">
              ขั้นต่ำ ฿{minAmount.toLocaleString()} สูงสุด ฿{maxAmount.toLocaleString()} ต่อครั้ง
            </Text>

            <TouchableOpacity
              onPress={handleGenerateQr}
              disabled={numAmount <= 0 || isSubmitting}
              className={`mt-8 rounded-xl py-3.5 items-center ${numAmount > 0 ? 'bg-[#5b8c4d]' : 'bg-slate-200'}`}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text className={`font-ibm-bold text-sm ${numAmount > 0 ? 'text-white' : 'text-slate-400'}`}>
                  สร้าง QR สำหรับชำระเงิน
                </Text>
              )}
            </TouchableOpacity>
          </>
        ) : (
          <PaymentSlipFlow payment={payment} onPaid={handlePaid} />
        )}
      </ScrollView>
    </View>
  );
}
