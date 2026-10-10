/**
 * PromptPay QR payment screen for an order (package FE-3, supabase/DESIGN-V2.md F.2).
 * Fetches/creates the live payment via `payment-qr` (idempotent — returns the existing live
 * payment if one exists) and renders `PaymentSlipFlow` for the countdown + slip upload +
 * verification-result handling.
 */
import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { PaymentSlipFlow } from '../../../../components/PaymentSlipFlow';
import { getOrderDetail } from '../../../../lib/api/orders';
import { paymentQr } from '../../../../lib/api/payments';
import { toThaiMessage } from '../../../../lib/errors';
import { firstParam, parseIntStrict } from '../../../../lib/validate';
import type { GetOrderDetailOutput, PaymentQrOutput } from '../../../../types/api';

export default function OrderPayScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const orderId = parseIntStrict(firstParam(params.id));

  const [orderDetail, setOrderDetail] = useState<GetOrderDetailOutput | null>(null);
  const [payment, setPayment] = useState<PaymentQrOutput | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    if (orderId === null) {
      setErrorMessage('ไม่พบคำสั่งซื้อที่ต้องการ');
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const detail = await getOrderDetail({ p_order_id: orderId });
      setOrderDetail(detail);

      if (detail.order.status !== 'awaiting_payment') {
        // Already paid/shipped/cancelled/etc — nothing to pay here.
        setPayment(null);
        return;
      }

      const qr = await paymentQr({ purpose: 'order', order_id: orderId });
      setPayment(qr);
    } catch (err) {
      setErrorMessage(toThaiMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const goToTrack = () => {
    if (orderId !== null) router.replace(`/order/track/${orderId}` as any);
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">ชำระเงินด้วยพร้อมเพย์</Text>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : errorMessage ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-circle" size={40} color="#cbd5e1" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">{errorMessage}</Text>
          <TouchableOpacity onPress={() => setReloadKey((k) => k + 1)} className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl">
            <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : orderDetail && orderDetail.order.status !== 'awaiting_payment' ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="info-circle" size={40} color="#cbd5e1" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">
            คำสั่งซื้อนี้ไม่ได้อยู่ในสถานะรอชำระเงินแล้ว
          </Text>
          <TouchableOpacity onPress={goToTrack} className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl">
            <Text className="font-ibm-bold text-white text-sm">ดูสถานะคำสั่งซื้อ</Text>
          </TouchableOpacity>
        </View>
      ) : payment && orderDetail ? (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <PaymentSlipFlow payment={payment} onPaid={goToTrack}>
            <View className="bg-white rounded-xl border border-slate-200 p-4 mt-4">
              <View className="flex-row justify-between">
                <Text className="font-ibm text-xs text-slate-500">คำสั่งซื้อ</Text>
                <Text className="font-ibm-bold text-xs text-slate-800">{orderDetail.order.order_no}</Text>
              </View>
            </View>
          </PaymentSlipFlow>
        </ScrollView>
      ) : null}
    </View>
  );
}
