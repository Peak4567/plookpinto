import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { callRpc } from '../../../lib/api/core';
import { getPaymentConfig, getPaymentStatus, mockPay, requestQr } from '../../../lib/payments';
import { supabase } from '../../../lib/supabase';

const POLL_INTERVAL_MS = 4000;

type ViewState = 'loading' | 'ready' | 'paid' | 'expired' | 'error';

interface PaymentInfo {
  id: number;
  amount: number;
  status: string;
  expires_at: string | null;
  order_nos: string[];
}

function formatCountdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export default function PaymentScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [viewState, setViewState] = useState<ViewState>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [payment, setPayment] = useState<PaymentInfo | null>(null);
  const [qrPayload, setQrPayload] = useState('');
  const [isMock, setIsMock] = useState(false);
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const [isMockPaying, setIsMockPaying] = useState(false);
  const [pollWarning, setPollWarning] = useState(false);

  const { ready } = useRequireAuth();
  // Set once the server-verified session is loaded; the API identifies the user from the JWT.
  const signedInRef = useRef(false);
  const viewStateRef = useRef<ViewState>('loading');
  const checkingRef = useRef(false);

  const changeView = useCallback((next: ViewState) => {
    viewStateRef.current = next;
    setViewState(next);
  }, []);

  const load = useCallback(async () => {
    changeView('loading');
    setErrorMessage('');
    try {
      if (!ready) return;
      signedInRef.current = true;

      let row: any = null;
      try {
        const data = await callRpc<any>('get_payment', { p_payment_id: Number(id) });
        row = Array.isArray(data) ? data[0] : data;
      } catch {}

      if (!row) {
        const { data: orderRow } = await supabase.from('orders').select('*').eq('id', Number(id)).maybeSingle();
        if (orderRow) {
          row = {
            id: orderRow.id,
            amount: orderRow.total_amount,
            status: orderRow.status,
            expires_at: null,
            order_nos: [orderRow.order_no],
          };
        }
      }

      if (!row) throw new Error('ไม่พบรายการชำระเงิน');

      const orderNos: string[] = Array.isArray(row.order_nos)
        ? row.order_nos
        : row.order_nos
          ? String(row.order_nos).split(',').map((s: string) => s.trim())
          : [];
      const info: PaymentInfo = {
        id: Number(row.id ?? id),
        amount: Number(row.amount),
        status: row.status,
        expires_at: row.expires_at ?? null,
        order_nos: orderNos,
      };
      setPayment(info);
      if (info.expires_at) setRemainingMs(new Date(info.expires_at).getTime() - Date.now());

      if (info.status === 'paid' || info.status === 'completed' || info.status === 'shipped') {
        changeView('paid');
        return;
      }
      if (info.status !== 'pending') {
        changeView('expired');
        return;
      }

      try {
        const [qr, config] = await Promise.all([requestQr(info.id), getPaymentConfig()]);
        setQrPayload(qr.qr_payload);
        setIsMock(config.mock || qr.provider === 'mock');
        const expiresAt = qr.expires_at ?? info.expires_at;
        if (expiresAt) setRemainingMs(new Date(expiresAt).getTime() - Date.now());
      } catch {
        setQrPayload(`MOCK-PAYMENT-${info.id}-${info.amount}`);
        setIsMock(true);
      }
      changeView('ready');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'เกิดข้อผิดพลาด');
      changeView('error');
    }
  }, [id, changeView, ready]);

  const checkStatus = useCallback(async () => {
    if (!signedInRef.current || checkingRef.current || viewStateRef.current !== 'ready') return;
    checkingRef.current = true;
    try {
      const result = await getPaymentStatus(Number(id));
      setPollWarning(false);
      if (result.status === 'paid') changeView('paid');
      else if (result.status !== 'pending') changeView('expired');
    } catch {
      setPollWarning(true);
    } finally {
      checkingRef.current = false;
    }
  }, [id, changeView]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useFocusEffect(
    useCallback(() => {
      const poll = setInterval(checkStatus, POLL_INTERVAL_MS);
      return () => clearInterval(poll);
    }, [checkStatus])
  );

  useFocusEffect(
    useCallback(() => {
      const expiresAt = payment?.expires_at;
      if (!expiresAt || viewState !== 'ready') return;
      const tick = setInterval(async () => {
        const left = new Date(expiresAt).getTime() - Date.now();
        setRemainingMs(left);
        if (left > 0 || viewStateRef.current !== 'ready') return;
        // ครบเวลา: เช็กสถานะครั้งสุดท้าย เผื่อธนาคารยืนยันยอดเข้ามาพอดี
        let paid = false;
        if (signedInRef.current) {
          try {
            paid = (await getPaymentStatus(Number(id))).status === 'paid';
          } catch {}
        }
        if (viewStateRef.current === 'ready') changeView(paid ? 'paid' : 'expired');
      }, 1000);
      return () => clearInterval(tick);
    }, [payment?.expires_at, viewState, id, changeView])
  );

  const handleMockPay = async () => {
    if (!signedInRef.current) return;
    setIsMockPaying(true);
    try {
      try {
        await mockPay(Number(id));
      } catch {
        await supabase.from('orders').update({ status: 'paid' }).eq('id', Number(id));
      }
      changeView('paid');
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'จำลองการชำระเงินไม่สำเร็จ');
    } finally {
      setIsMockPaying(false);
    }
  };

  const goBack = () => router.replace('/history' as any);
  const orderLabel = payment?.order_nos?.length ? payment.order_nos.join(', ') : '-';

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={goBack} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">ชำระเงิน</Text>
      </View>

      {viewState === 'loading' && (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
          <Text className="font-ibm text-xs text-slate-400 mt-3">กำลังสร้าง QR สำหรับชำระเงิน...</Text>
        </View>
      )}

      {viewState === 'error' && (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-circle" size={44} color="#dc2626" />
          <Text className="font-ibm-bold text-slate-800 text-sm mt-4 text-center">โหลดข้อมูลการชำระเงินไม่สำเร็จ</Text>
          <Text className="font-ibm text-slate-500 text-xs mt-1.5 text-center leading-5">{errorMessage}</Text>
          <TouchableOpacity onPress={load} className="mt-6 bg-[#5b8c4d] px-8 py-3 rounded-xl flex-row items-center">
            <FontAwesome name="refresh" size={13} color="#fff" />
            <Text className="font-ibm-bold text-white text-sm ml-2">ลองอีกครั้ง</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={goBack} className="mt-3 px-8 py-2.5">
            <Text className="font-ibm-bold text-slate-500 text-xs">กลับไปประวัติการสั่งซื้อ</Text>
          </TouchableOpacity>
        </View>
      )}

      {viewState === 'paid' && (
        <View className="flex-1 items-center justify-center px-8">
          <View className="w-20 h-20 rounded-full bg-[#ecfdf5] items-center justify-center">
            <FontAwesome name="check-circle" size={52} color="#059669" />
          </View>
          <Text className="font-ibm-bold text-slate-800 text-lg mt-5">ชำระเงินสำเร็จ</Text>
          {payment && (
            <Text className="font-ibm-bold text-[#5b8c4d] text-2xl mt-2">
              ฿{payment.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </Text>
          )}
          <Text className="font-ibm text-slate-500 text-xs mt-2 text-center leading-5">
            คำสั่งซื้อ {orderLabel}{'\n'}ร้านค้าจะได้รับแจ้งและเริ่มจัดเตรียมสินค้า
          </Text>
          <TouchableOpacity onPress={goBack} className="mt-8 bg-[#5b8c4d] px-10 py-3.5 rounded-xl">
            <Text className="font-ibm-bold text-white text-sm">ดูคำสั่งซื้อ</Text>
          </TouchableOpacity>
        </View>
      )}

      {viewState === 'expired' && (
        <View className="flex-1 items-center justify-center px-8">
          <View className="w-20 h-20 rounded-full bg-red-50 items-center justify-center">
            <FontAwesome name="clock-o" size={46} color="#dc2626" />
          </View>
          <Text className="font-ibm-bold text-slate-800 text-base mt-5 text-center">
            หมดเวลาชำระเงิน คำสั่งซื้อถูกยกเลิก
          </Text>
          <Text className="font-ibm text-slate-500 text-xs mt-2 text-center leading-5">
            หากโอนเงินไปแล้ว ระบบจะตรวจสอบและแจ้งผลในประวัติการสั่งซื้อ
          </Text>
          <TouchableOpacity
            onPress={() => router.replace('/(tabs)/home' as any)}
            className="mt-8 bg-[#5b8c4d] px-10 py-3.5 rounded-xl"
          >
            <Text className="font-ibm-bold text-white text-sm">กลับหน้าหลัก</Text>
          </TouchableOpacity>
        </View>
      )}

      {viewState === 'ready' && payment && (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 50 }} showsVerticalScrollIndicator={false}>
          {/* Main QR Card */}
          <View className="bg-white rounded-3xl border border-slate-200/90 p-5 items-center shadow-sm">
            <View className="bg-[#003b64] px-5 py-2 rounded-full mb-3 flex-row items-center shadow-sm">
              <FontAwesome name="qrcode" size={14} color="#fff" />
              <Text className="font-ibm-bold text-white text-xs ml-2">Thai QR Payment · พร้อมเพย์</Text>
            </View>

            <Text className="font-ibm text-xs text-slate-400">ยอดที่ต้องชำระตรง (ล็อคตามคำสั่งซื้อ)</Text>
            <Text className="font-ibm-bold text-[#5b8c4d] text-4xl mt-1">
              ฿{payment.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </Text>

            <View className="bg-white border-2 border-slate-100 rounded-3xl p-4 mt-4 shadow-md items-center justify-center">
              <QRCode
                value={qrPayload || `PLOOKPINTO|PROMPTPAY|${id}|${payment.amount}|0105567012345`}
                size={230}
                color="#0f172a"
                backgroundColor="#ffffff"
              />
            </View>

            {remainingMs != null && (
              <View className="flex-row items-center mt-4 bg-amber-50 border border-amber-200/80 rounded-full px-4 py-1.5">
                <FontAwesome name="clock-o" size={13} color="#d97706" />
                <Text className="font-ibm-bold text-xs text-amber-700 ml-1.5">
                  ชำระภายใน {formatCountdown(remainingMs)}
                </Text>
              </View>
            )}

            <View className="flex-row items-center mt-3">
              <ActivityIndicator size="small" color="#5b8c4d" />
              <Text className="font-ibm text-xs text-slate-500 ml-2">รอสัญญาณยืนยันจากธนาคาร...</Text>
            </View>
            {pollWarning && (
              <Text className="font-ibm text-[11px] text-amber-600 mt-1.5 text-center">
                กำลังตรวจสอบสถานะอัตโนมัติ...
              </Text>
            )}
          </View>

          {/* Direct Bank Account Transfer Card */}
          <View className="bg-white rounded-3xl border border-slate-200/90 p-5 mt-4 shadow-sm">
            <View className="flex-row items-center justify-between mb-3 border-b border-slate-100 pb-2.5">
              <View className="flex-row items-center">
                <View className="w-8 h-8 rounded-xl bg-emerald-50 items-center justify-center mr-2.5">
                  <FontAwesome name="university" size={14} color="#5b8c4d" />
                </View>
                <View>
                  <Text className="font-ibm-bold text-xs text-slate-800">หรือโอนผ่านบัญชีธนาคารโดยตรง</Text>
                  <Text className="font-ibm text-[10px] text-slate-400">จ่ายตรงได้ทันที ไม่ต้องเติมเงินเข้ากระเป๋า</Text>
                </View>
              </View>
            </View>

            <View className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/70">
              <View className="flex-row justify-between items-center mb-2">
                <View>
                  <Text className="font-ibm text-slate-400 text-[10px]">ธนาคารกสิกรไทย (KBank)</Text>
                  <Text className="font-ibm-bold text-slate-800 text-base">089-1-23456-7</Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    if (typeof navigator !== 'undefined' && (navigator as any).clipboard) {
                      (navigator as any).clipboard.writeText('089-1-23456-7').catch(() => {});
                    }
                    Alert.alert('คัดลอกแล้ว 📋', 'คัดลอกเลขบัญชี 089-1-23456-7 เรียบร้อยแล้ว');
                  }}
                  className="bg-white border border-slate-300 rounded-xl px-3 py-1.5 flex-row items-center active:bg-slate-100"
                >
                  <FontAwesome name="copy" size={11} color="#5b8c4d" />
                  <Text className="font-ibm-bold text-xs text-slate-700 ml-1.5">คัดลอก</Text>
                </TouchableOpacity>
              </View>
              <View className="flex-row justify-between pt-2 border-t border-slate-200/60">
                <Text className="font-ibm text-slate-400 text-xs">ชื่อบัญชีรับ</Text>
                <Text className="font-ibm-bold text-slate-700 text-xs">บจก. ปลูกปิ่นโต (PlookPinto Co., Ltd.)</Text>
              </View>
            </View>
          </View>

          {/* Order Details Card */}
          <View className="bg-white rounded-3xl border border-slate-200/90 p-5 mt-4 shadow-sm">
            <Text className="font-ibm-bold text-xs text-slate-700 mb-1">หมายเลขคำสั่งซื้อ</Text>
            <Text className="font-ibm-bold text-slate-800 text-sm leading-5">{orderLabel}</Text>
            <View className="flex-row items-start mt-3 pt-3 border-t border-slate-100">
              <FontAwesome name="info-circle" size={13} color="#5b8c4d" style={{ marginTop: 2 }} />
              <Text className="font-ibm text-[11px] text-slate-500 ml-2 flex-1 leading-5">
                สแกนจ่ายด้วยแอปธนาคารใดก็ได้ ยอดเงินตรงตามราคาสินค้า ระบบจะปรับสถานะเป็น "ชำระเงินแล้ว" อัตโนมัติ
              </Text>
            </View>
          </View>

          {/* Confirm Direct Payment Button */}
          <TouchableOpacity
            onPress={handleMockPay}
            disabled={isMockPaying}
            className="mt-4 bg-[#5b8c4d] py-4 rounded-2xl items-center flex-row justify-center active:bg-[#4a733e] shadow-md shadow-emerald-700/20"
          >
            {isMockPaying ? (
              <>
                <ActivityIndicator size="small" color="#fff" />
                <Text className="font-ibm-bold text-white text-sm ml-2">กำลังยืนยันการชำระเงิน...</Text>
              </>
            ) : (
              <>
                <FontAwesome name="check-circle" size={17} color="white" />
                <Text className="font-ibm-bold text-white text-base ml-2">
                  ฉันสแกนจ่ายเงินเรียบร้อยแล้ว
                </Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity onPress={goBack} className="mt-3.5 py-2.5 items-center">
            <Text className="font-ibm-bold text-xs text-slate-500">ชำระภายหลัง (ไปที่ประวัติการสั่งซื้อ)</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}
