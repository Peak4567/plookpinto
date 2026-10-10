/**
 * Shared PromptPay QR + countdown + slip-upload + verification-result UI (package FE-3,
 * supabase/DESIGN-V2.md F.2: `order/pay/[id].tsx` and `wallet/topup/[channel].tsx` both render
 * this with the `PaymentQrOutput` they already fetched from `payment-qr`). Handles every outcome
 * of `payment-slip-verify` (E.5): paid, rejected (+ reject_code), manual_review, late, and the
 * thrown-error cases `TOO_MANY_ATTEMPTS` (429), `VERIFY_IN_PROGRESS` (409) and
 * `LATE_PAYMENT_REVIEW` (409).
 *
 * Never trusts a client-held amount: the amount shown is always `payment.amount` as returned by
 * `payment-qr`, not anything computed locally.
 */
import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Text, TouchableOpacity, View } from 'react-native';
import { prepareImage } from '../lib/image';
import { uploadPrivateFile } from '../lib/supabase';
import { ApiError } from '../lib/api/core';
import { toThaiMessage } from '../lib/errors';
import { paymentSlipVerify } from '../lib/api/payments';
import { PromptPayQr } from './PromptPayQr';
import type { PaymentQrOutput, PaymentStatus } from '../types/api';

export interface PaymentSlipFlowProps {
  payment: PaymentQrOutput;
  /** Called once the payment reaches `status:'paid'` (via an accepted slip). */
  onPaid: () => void;
  /** Optional extra content rendered under the QR card (e.g. order summary). */
  children?: React.ReactNode;
}

type ResultKind = 'rejected' | 'manual_review' | 'late' | 'too_many_attempts' | 'verify_in_progress' | 'error' | null;

function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Network-level or upstream failures where re-running verify with the same slip path is safe. */
function isTransientError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.code === 'UPSTREAM_ERROR' || err.code === 'INTERNAL';
  }
  // Non-ApiError (e.g. fetch/TypeError, storage upload failure) — treat as transient.
  return true;
}

export function PaymentSlipFlow({ payment, onPaid, children }: PaymentSlipFlowProps) {
  const [status, setStatus] = useState<PaymentStatus>(payment.status);
  const [remainingMs, setRemainingMs] = useState(() => new Date(payment.expires_at).getTime() - Date.now());
  const [slipUri, setSlipUri] = useState<string | null>(null);
  const [isPicking, setIsPicking] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [resultKind, setResultKind] = useState<ResultKind>(null);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const isVerifyingRef = useRef(false);
  // Storage path of the slip already uploaded for the current `slipUri`. Kept across transient
  // verify failures so a retry re-verifies the same path instead of uploading the file again.
  const uploadedSlipPathRef = useRef<string | null>(null);

  useEffect(() => {
    const expiresAtMs = new Date(payment.expires_at).getTime();
    const timer = setInterval(() => {
      setRemainingMs(expiresAtMs - Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [payment.expires_at]);

  const isExpired = remainingMs <= 0;
  const isPaid = status === 'paid';
  const isDeadEnd = status === 'expired' || status === 'cancelled' || status === 'rejected';

  const pickSlip = async (fromCamera: boolean) => {
    if (isPicking) return;
    setIsPicking(true);
    try {
      let result: ImagePicker.ImagePickerResult;
      if (fromCamera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('ไม่ได้รับสิทธิ์', 'กรุณาอนุญาตให้เข้าถึงกล้องเพื่อถ่ายภาพสลิป');
          return;
        }
        result = await ImagePicker.launchCameraAsync({ quality: 0.9 });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
      }
      if (!result.canceled && result.assets[0]) {
        uploadedSlipPathRef.current = null;
        setSlipUri(result.assets[0].uri);
        setResultKind(null);
        setResultMessage(null);
      }
    } finally {
      setIsPicking(false);
    }
  };

  const submitSlip = async () => {
    if (!slipUri || isVerifyingRef.current) return;
    isVerifyingRef.current = true;
    setIsVerifying(true);
    setResultKind(null);
    setResultMessage(null);
    try {
      let slipPath = uploadedSlipPathRef.current;
      if (!slipPath) {
        const prepared = await prepareImage(slipUri, 'slip');
        const { path } = await uploadPrivateFile(prepared.uri, 'slips', prepared.mimeType);
        slipPath = path;
        uploadedSlipPathRef.current = path;
      }
      const result = await paymentSlipVerify({ payment_id: payment.payment_id, slip_path: slipPath });

      // Final result from the server: the uploaded slip is no longer needed for a retry.
      uploadedSlipPathRef.current = null;
      setStatus(result.status);
      setResultMessage(result.message_th);

      if (result.status === 'paid') {
        setResultKind(null);
        onPaid();
        return;
      }

      if (result.slip_result === 'manual_review') {
        setResultKind('manual_review');
      } else if (result.slip_result === 'late') {
        setResultKind('late');
      } else {
        // 'rejected' — allow the user to pick a new slip and try again.
        setResultKind('rejected');
        setSlipUri(null);
      }
    } catch (err) {
      const message = toThaiMessage(err);
      setResultMessage(message);
      if (err instanceof ApiError && err.code === 'TOO_MANY_ATTEMPTS') {
        uploadedSlipPathRef.current = null;
        setResultKind('too_many_attempts');
      } else if (err instanceof ApiError && err.code === 'VERIFY_IN_PROGRESS') {
        // Transient: keep the slip and its uploaded path so the retry re-verifies it.
        setResultKind('verify_in_progress');
      } else if (err instanceof ApiError && err.code === 'LATE_PAYMENT_REVIEW') {
        uploadedSlipPathRef.current = null;
        setResultKind('late');
      } else if (isTransientError(err)) {
        // Network / upstream failure: keep slipUri and uploaded path; the retry button re-verifies.
        setResultKind('error');
      } else {
        uploadedSlipPathRef.current = null;
        setResultKind('error');
        setSlipUri(null);
      }
    } finally {
      isVerifyingRef.current = false;
      setIsVerifying(false);
    }
  };

  if (isPaid) {
    return (
      <View className="items-center py-6">
        <View className="w-16 h-16 rounded-full bg-[#e2edd9] items-center justify-center mb-3">
          <FontAwesome name="check" size={26} color="#5b8c4d" />
        </View>
        <Text className="font-ibm-bold text-base text-slate-800">ชำระเงินสำเร็จแล้ว</Text>
        <Text className="font-ibm text-xs text-slate-400 mt-1 text-center">{resultMessage}</Text>
      </View>
    );
  }

  const uploadDisabled = isExpired || isDeadEnd || resultKind === 'too_many_attempts';

  return (
    <View>
      <PromptPayQr
        payload={payment.qr_payload}
        amount={payment.amount}
        receiverName={payment.receiver_name}
        receiverMasked={payment.receiver_masked}
      />

      <View className="items-center mt-3">
        {isExpired || isDeadEnd ? (
          <Text className="font-ibm-bold text-sm text-red-500">คิวอาร์โค้ดนี้หมดอายุหรือไม่สามารถใช้ชำระเงินได้แล้ว</Text>
        ) : (
          <>
            <Text className="font-ibm text-xs text-slate-500">เหลือเวลาชำระเงิน</Text>
            <Text className="font-ibm-bold text-xl text-[#5b8c4d] mt-0.5">{formatCountdown(remainingMs)}</Text>
          </>
        )}
      </View>

      {children}

      {!uploadDisabled && (
        <View className="mt-5">
          <Text className="font-ibm-bold text-sm text-slate-700 mb-2">แนบสลิปการโอนเงิน</Text>

          {slipUri ? (
            <View className="items-center mb-3">
              <Image source={{ uri: slipUri }} style={{ width: 160, height: 220 }} className="rounded-xl" resizeMode="cover" />
            </View>
          ) : null}

          <View className="flex-row" style={{ gap: 10 }}>
            <TouchableOpacity
              onPress={() => pickSlip(false)}
              disabled={isPicking || isVerifying}
              className="flex-1 bg-white border border-slate-200 rounded-xl py-3 items-center flex-row justify-center"
            >
              <FontAwesome name="image" size={14} color="#5b8c4d" />
              <Text className="font-ibm-bold text-xs text-slate-700 ml-2">เลือกรูปสลิป</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => pickSlip(true)}
              disabled={isPicking || isVerifying}
              className="flex-1 bg-white border border-slate-200 rounded-xl py-3 items-center flex-row justify-center"
            >
              <FontAwesome name="camera" size={14} color="#5b8c4d" />
              <Text className="font-ibm-bold text-xs text-slate-700 ml-2">ถ่ายภาพสลิป</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={submitSlip}
            disabled={!slipUri || isVerifying}
            className={`mt-3 rounded-xl py-3.5 items-center ${slipUri && !isVerifying ? 'bg-[#5b8c4d]' : 'bg-slate-200'}`}
          >
            {isVerifying ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text className={`font-ibm-bold text-sm ${slipUri ? 'text-white' : 'text-slate-400'}`}>ยืนยันการชำระเงิน</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {resultMessage && resultKind && (
        <View
          className={`mt-4 rounded-xl px-4 py-3 flex-row items-start ${
            resultKind === 'manual_review' || resultKind === 'late'
              ? 'bg-amber-50'
              : resultKind === 'verify_in_progress'
                ? 'bg-sky-50'
                : 'bg-red-50'
          }`}
        >
          <FontAwesome
            name={resultKind === 'manual_review' || resultKind === 'late' ? 'clock-o' : resultKind === 'verify_in_progress' ? 'refresh' : 'exclamation-circle'}
            size={14}
            color={resultKind === 'manual_review' || resultKind === 'late' ? '#d97706' : resultKind === 'verify_in_progress' ? '#0284c7' : '#ef4444'}
            style={{ marginTop: 1 }}
          />
          <Text
            className={`font-ibm text-xs ml-2 flex-1 leading-5 ${
              resultKind === 'manual_review' || resultKind === 'late'
                ? 'text-amber-700'
                : resultKind === 'verify_in_progress'
                  ? 'text-sky-700'
                  : 'text-red-600'
            }`}
          >
            {resultMessage}
          </Text>
        </View>
      )}
    </View>
  );
}
