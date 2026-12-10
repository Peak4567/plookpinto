import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { callRpc } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { getPaymentConfig, getPaymentStatus, mockPay, requestQr } from '../../../lib/payments';
import { getMyWallet, payOrderWithWallet } from '../../../lib/wallet';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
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
  const [isWalletPaying, setIsWalletPaying] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [qrUnavailableMessage, setQrUnavailableMessage] = useState<string>('');
  const [pollWarning, setPollWarning] = useState(false);

  const { ready } = useRequireAuth();
  const { refreshProfile } = useAuth();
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

      const data = await callRpc<any>('get_payment', { p_payment_id: Number(id) });
      const row = Array.isArray(data) ? data[0] : data;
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

      if (info.status === 'paid') {
        changeView('paid');
        return;
      }
      if (info.status !== 'pending') {
        changeView('expired');
        return;
      }

      const walletData = await getMyWallet().catch(() => null);
      if (walletData) setWalletBalance(walletData.balance);

      setQrUnavailableMessage('');
      try {
        const [qr, config] = await Promise.all([requestQr(info.id), getPaymentConfig()]);
        setQrPayload(qr.qr_payload);
        setIsMock(config.mock || qr.provider === 'mock');
        const expiresAt = qr.expires_at ?? info.expires_at;
        if (expiresAt) setRemainingMs(new Date(expiresAt).getTime() - Date.now());
      } catch (qrErr) {
        setQrPayload('');
        setQrUnavailableMessage(
          qrErr instanceof Error ? qrErr.message : 'ระบบสร้าง QR ชำระเงินยังไม่พร้อมใช้งาน สามารถชำระด้วยกระเป๋าเงินแทนได้',
        );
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
      await mockPay(Number(id));
      await checkStatus();
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'จำลองการชำระเงินไม่สำเร็จ');
    } finally {
      setIsMockPaying(false);
    }
  };

  const handleWalletPay = () => {
    if (!payment || isWalletPaying) return;
    if (walletBalance < payment.amount) {
      Alert.alert(
        'ยอดเงินในกระเป๋าไม่เพียงพอ',
        `ยอดเงินคงเหลือ ฿${walletBalance.toLocaleString('th-TH', { minimumFractionDigits: 2 })} ต้องการชำระ ฿${payment.amount.toLocaleString('th-TH', { minimumFractionDigits: 2 })}`,
        [
          { text: 'ยกเลิก', style: 'cancel' },
          { text: 'ไปเติมเงิน', onPress: () => router.push('/account/wallet' as any) },
        ],
      );
      return;
    }

    Alert.alert(
      'ยืนยันชำระด้วยกระเป๋าเงิน',
      `หักยอด ฿${payment.amount.toLocaleString('th-TH', { minimumFractionDigits: 2 })} จากกระเป๋าเงิน PlookPinto ของคุณ?`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ยืนยันชำระเงิน',
          onPress: async () => {
            setIsWalletPaying(true);
            try {
              const res = await payOrderWithWallet(payment.id);
              setWalletBalance(Number(res.new_balance ?? 0));
              await refreshProfile();
              changeView('paid');
            } catch (error) {
              Alert.alert('ชำระเงินไม่สำเร็จ', toThaiMessage(error));
            } finally {
              setIsWalletPaying(false);
            }
          },
        },
      ],
    );
  };

  const goBack = () => router.replace('/history' as any);
  const orderLabel = payment?.order_nos?.length ? payment.order_nos.join(', ') : '-';

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title="ชำระเงิน" onBackPress={goBack} />

      {viewState === 'loading' && (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color={colors.brand} />
          <Text className="font-kanit text-small text-ink-3 mt-3">กำลังสร้าง QR สำหรับชำระเงิน...</Text>
        </View>
      )}

      {viewState === 'error' && (
        <View className="flex-1 items-center justify-center px-8">
          <Ionicons name="alert-circle-outline" size={44} color={colors.sale} />
          <Text className="font-kanit-medium text-ink text-body mt-4 text-center">โหลดข้อมูลการชำระเงินไม่สำเร็จ</Text>
          <Text className="font-kanit text-ink-3 text-small mt-1.5 text-center leading-5">{errorMessage}</Text>
          <TouchableOpacity onPress={load} className="mt-6 bg-brand px-8 py-3 rounded-card flex-row items-center">
            <Ionicons name="refresh" size={13} color={colors.card} />
            <Text className="font-kanit-medium text-white text-body ml-2">ลองอีกครั้ง</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={goBack} className="mt-3 px-8 py-2.5">
            <Text className="font-kanit-medium text-ink-3 text-small">กลับไปประวัติการสั่งซื้อ</Text>
          </TouchableOpacity>
        </View>
      )}

      {viewState === 'paid' && (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <View className="bg-white rounded-sheet border border-line p-6 items-center">
            <View className="w-20 h-20 rounded-full bg-brand-soft items-center justify-center">
              <Ionicons name="checkmark-circle" size={52} color={colors.brand} />
            </View>
            <Text className="font-kanit-medium text-ink text-lg mt-4">ชำระเงินสำเร็จ</Text>
            {payment && (
              <Text className="font-kanit-medium text-brand text-3xl mt-1">
                ฿{payment.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </Text>
            )}

            <View className="w-full mt-5 pt-4 border-t border-dashed border-line">
              <View className="flex-row justify-between mb-2">
                <Text className="font-kanit text-small text-ink-3">สถานะ</Text>
                <Text className="font-kanit-medium text-small text-brand">ชำระเงินแล้ว</Text>
              </View>
              <View className="flex-row justify-between mb-2">
                <Text className="font-kanit text-small text-ink-3">คำสั่งซื้อ</Text>
                <Text className="font-kanit-medium text-small text-ink-2 flex-1 text-right ml-4">{orderLabel}</Text>
              </View>
              {payment && (
                <View className="flex-row justify-between">
                  <Text className="font-kanit text-small text-ink-3">เลขที่รายการชำระเงิน</Text>
                  <Text className="font-kanit-medium text-small text-ink-2">#{payment.id}</Text>
                </View>
              )}
            </View>

            <Text className="font-kanit text-ink-3 text-small mt-5 text-center leading-5">
              ร้านค้าจะได้รับแจ้งและเริ่มจัดเตรียมสินค้า
            </Text>
          </View>

          <TouchableOpacity onPress={goBack} className="mt-5 bg-brand py-3.5 rounded-card items-center">
            <Text className="font-kanit-medium text-white text-body">ดูคำสั่งซื้อ</Text>
          </TouchableOpacity>
          <DoodleFill />
        </ScrollView>
      )}

      {viewState === 'expired' && (
        <View className="flex-1 items-center justify-center px-8">
          <View className="w-20 h-20 rounded-full bg-sale-soft items-center justify-center">
            <Ionicons name="time-outline" size={46} color={colors.sale} />
          </View>
          <Text className="font-kanit-medium text-ink text-title mt-5 text-center">
            หมดเวลาชำระเงิน คำสั่งซื้อถูกยกเลิก
          </Text>
          <Text className="font-kanit text-ink-3 text-small mt-2 text-center leading-5">
            หากโอนเงินไปแล้ว ระบบจะตรวจสอบและแจ้งผลในประวัติการสั่งซื้อ
          </Text>
          <TouchableOpacity
            onPress={() => router.replace('/(tabs)/home' as any)}
            className="mt-8 bg-brand px-10 py-3.5 rounded-card"
          >
            <Text className="font-kanit-medium text-white text-body">กลับหน้าหลัก</Text>
          </TouchableOpacity>
        </View>
      )}

      {viewState === 'ready' && payment && (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {/* Pay with PlookPinto Wallet Balance Card */}
          <View className="bg-white rounded-sheet border border-brand/40 p-4 mb-3">
            <View className="flex-row items-center justify-between mb-2">
              <View className="flex-row items-center">
                <View className="w-9 h-9 rounded-full bg-brand-soft items-center justify-center">
                  <Ionicons name="wallet-outline" size={18} color={colors.brand} />
                </View>
                <View className="ml-2.5">
                  <Text className="font-kanit-medium text-body text-ink">ชำระด้วยกระเป๋าเงิน PlookPinto</Text>
                  <Text className="font-kanit text-caption text-ink-3">
                    ยอดคงเหลือ: ฿{walletBalance.toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => router.push('/account/wallet' as any)}
                className="px-2.5 py-1 rounded-full bg-brand-soft"
              >
                <Text className="font-kanit-medium text-caption text-brand">เติมเงิน</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={handleWalletPay}
              disabled={isWalletPaying}
              className={`py-3 rounded-card items-center justify-center flex-row ${
                walletBalance >= payment.amount ? 'bg-brand' : 'bg-slate-200'
              }`}
            >
              {isWalletPaying ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={16}
                    color={walletBalance >= payment.amount ? '#FFFFFF' : colors.ink3}
                  />
                  <Text
                    className={`font-kanit-medium text-small ml-1.5 ${
                      walletBalance >= payment.amount ? 'text-white' : 'text-ink-3'
                    }`}
                  >
                    {walletBalance >= payment.amount
                      ? `ชำระทันทีด้วยกระเป๋าเงิน (฿${payment.amount.toLocaleString('th-TH', { minimumFractionDigits: 2 })})`
                      : `ยอดเงินไม่พอ (ขาดอีก ฿${(payment.amount - walletBalance).toLocaleString('th-TH', { minimumFractionDigits: 2 })})`}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <View className="bg-white rounded-sheet border border-line p-5 items-center">
            <View className="bg-brand px-5 py-2 rounded-full mb-3 flex-row items-center">
              <Ionicons name="qr-code-outline" size={14} color={colors.card} />
              <Text className="font-kanit-medium text-white text-small ml-2">Thai QR Payment</Text>
            </View>

            <Text className="font-kanit text-small text-ink-3">ยอดที่ต้องชำระ</Text>
            <Text className="font-kanit-medium text-brand text-3xl mt-1">
              ฿{payment.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </Text>
            <TouchableOpacity
              onPress={async () => {
                await Clipboard.setStringAsync(payment.amount.toFixed(2));
                Alert.alert('คัดลอกแล้ว', `ยอดชำระ ฿${payment.amount.toFixed(2)}`);
              }}
              accessibilityLabel="คัดลอกยอดชำระ"
              className="flex-row items-center mt-1"
            >
              <Ionicons name="copy-outline" size={11} color={colors.ink3} />
              <Text className="font-kanit text-caption text-ink-3 ml-1">คัดลอกยอด · รายการชำระ #{payment.id}</Text>
            </TouchableOpacity>

            {qrPayload ? (
              <View className="bg-white border-2 border-line rounded-sheet p-4 mt-4 items-center justify-center">
                <QRCode value={qrPayload} size={230} color={colors.ink} backgroundColor={colors.card} />
              </View>
            ) : (
              <View className="bg-warn-soft border border-amber-200 rounded-card p-4 mt-4 w-full items-center">
                <Ionicons name="alert-circle-outline" size={24} color={colors.warn} />
                <Text className="font-kanit-medium text-small text-warn mt-1.5 text-center">
                  ระบบ QR ยังไม่สามารถใช้งานได้ชั่วคราว
                </Text>
                {!!qrUnavailableMessage && (
                  <Text className="font-kanit text-caption text-ink-3 mt-1 text-center">{qrUnavailableMessage}</Text>
                )}
              </View>
            )}

            <Text className="font-kanit text-caption text-ink-3 mt-3 text-center">
              สแกนจ่ายได้ทุกแอปธนาคาร และ TrueMoney Wallet
            </Text>

            {remainingMs != null && (
              <View className="flex-row items-center mt-4 bg-warn-soft border border-amber-200 rounded-full px-4 py-1.5">
                <Ionicons name="time-outline" size={13} color={colors.warn} />
                <Text className="font-kanit-medium text-small text-warn ml-1.5">
                  ชำระภายใน {formatCountdown(remainingMs)}
                </Text>
              </View>
            )}

            <View className="flex-row items-center mt-3">
              <ActivityIndicator size="small" color={colors.brand} />
              <Text className="font-kanit text-caption text-ink-3 ml-2">รอการชำระเงิน...</Text>
            </View>
            {pollWarning && (
              <Text className="font-kanit text-caption text-sale mt-1.5 text-center">
                ตรวจสอบสถานะไม่ได้ชั่วคราว ระบบจะลองใหม่อัตโนมัติ
              </Text>
            )}
          </View>

          <View className="bg-white rounded-sheet border border-line p-5 mt-3">
            <Text className="font-kanit-medium text-small text-ink-2">คำสั่งซื้อ</Text>
            <Text className="font-kanit text-small text-ink-3 mt-1 leading-5">{orderLabel}</Text>
            <View className="flex-row items-start mt-3 pt-3 border-t border-line">
              <Ionicons name="information-circle-outline" size={13} color={colors.brand} style={{ marginTop: 2 }} />
              <Text className="font-kanit text-caption text-ink-3 ml-2 flex-1 leading-5">
                ระบบยืนยันการชำระเงินอัตโนมัติเมื่อธนาคารแจ้งยอด ไม่ต้องกดยืนยันเอง
              </Text>
            </View>
            <View className="flex-row items-start mt-2">
              <Ionicons name="time-outline" size={13} color={colors.brand} style={{ marginTop: 2 }} />
              <Text className="font-kanit text-caption text-ink-3 ml-2 flex-1 leading-5">
                ชำระภายหลังได้ที่ประวัติการสั่งซื้อ
              </Text>
            </View>
          </View>

          {isMock && (
            <TouchableOpacity
              onPress={handleMockPay}
              disabled={isMockPaying}
              className="mt-4 py-3.5 rounded-card items-center border border-dashed border-warn bg-warn-soft"
            >
              {isMockPaying ? (
                <ActivityIndicator size="small" color={colors.warn} />
              ) : (
                <Text className="font-kanit-medium text-small text-warn">จำลองการชำระเงิน (โหมดทดสอบ)</Text>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity onPress={goBack} className="mt-4 py-2.5 items-center">
            <Text className="font-kanit-medium text-small text-ink-3">ชำระภายหลัง (ไปที่ประวัติการสั่งซื้อ)</Text>
          </TouchableOpacity>
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
