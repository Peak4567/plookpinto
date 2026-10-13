/**
 * Buyer refund-request screen (package FE-3, supabase/DESIGN-V2.md F.2 / E.4 `request_refund`).
 * Shows the order's existing refund request (if any, with cancel) or a form to submit a new one:
 * reason, amount (defaults to the remaining refundable amount), up to 3 evidence images uploaded
 * to the private `refunds` category.
 */
import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { cancelRefundRequest, getOrderDetail, requestRefund } from '../../../../lib/api/orders';
import { toThaiMessage } from '../../../../lib/errors';
import { prepareImage } from '../../../../lib/image';
import { uploadPrivateFile } from '../../../../lib/supabase';
import { firstParam, parseIntStrict, parseMoney } from '../../../../lib/validate';
import { formatDateTime } from '../../../../lib/format';
import type { GetOrderDetailOutput, OrderDetailRefund } from '../../../../types/api';

const MAX_EVIDENCE = 3;

const REFUND_STATUS_LABEL: Record<OrderDetailRefund['status'], string> = {
  pending: 'รอตรวจสอบ',
  approved: 'อนุมัติแล้ว',
  rejected: 'ถูกปฏิเสธ',
  cancelled: 'ยกเลิกแล้ว',
};

/**
 * Amount the buyer may still claim. Paid orders: total − refunded. C8 free orders (total 0, paid fully
 * by coupon): capped at the coupon discount that was used, minus what was already refunded.
 */
function refundableAmount(o: GetOrderDetailOutput['order']): number {
  if (o.total_amount <= 0) return Math.max(0, o.coupon_discount_amount - o.refunded_amount);
  return Math.max(0, o.total_amount - o.refunded_amount);
}

export default function OrderRefundScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const orderId = parseIntStrict(firstParam(params.id));

  const [order, setOrder] = useState<GetOrderDetailOutput | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [reason, setReason] = useState('');
  const [amountText, setAmountText] = useState('');
  const [evidenceUris, setEvidenceUris] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const submittingRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      (async () => {
        setIsLoading(true);
        setHasError(false);
        if (orderId === null) {
          if (isActive) {
            setHasError(true);
            setIsLoading(false);
          }
          return;
        }
        try {
          const detail = await getOrderDetail({ p_order_id: orderId });
          if (!isActive) return;
          setOrder(detail);
          const remaining = refundableAmount(detail.order);
          setAmountText(remaining > 0 ? remaining.toFixed(2) : '');
        } catch {
          if (isActive) setHasError(true);
        } finally {
          if (isActive) setIsLoading(false);
        }
      })();
      return () => {
        isActive = false;
      };
    }, [orderId, reloadKey])
  );

  const pendingRefund = order?.refunds.find((r) => r.status === 'pending') ?? null;

  const pickEvidence = async () => {
    if (evidenceUris.length >= MAX_EVIDENCE) {
      Alert.alert('แจ้งเตือน', `แนบรูปหลักฐานได้สูงสุด ${MAX_EVIDENCE} รูป`);
      return;
    }
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
      if (!result.canceled && result.assets[0]) {
        setEvidenceUris((prev) => [...prev, result.assets[0].uri]);
      }
    } catch (error) {
      Alert.alert('เลือกรูปไม่สำเร็จ', toThaiMessage(error));
    }
  };

  const removeEvidence = (uri: string) => {
    setEvidenceUris((prev) => prev.filter((u) => u !== uri));
  };

  const handleSubmit = async () => {
    if (submittingRef.current || orderId === null || !order) return;
    const remaining = refundableAmount(order.order);
    const amount = remaining > 0 ? parseMoney(amountText, { min: 0.01, max: remaining }) : null;
    if (reason.trim().length < 5) {
      Alert.alert('แจ้งเตือน', 'กรุณาระบุเหตุผลการขอคืนเงินอย่างน้อย 5 ตัวอักษร');
      return;
    }
    if (amount === null) {
      Alert.alert('แจ้งเตือน', `กรุณากรอกจำนวนเงินที่ถูกต้อง (ไม่เกิน ฿${remaining.toLocaleString()})`);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const evidencePaths: string[] = [];
      for (const uri of evidenceUris) {
        const prepared = await prepareImage(uri, 'document');
        const { path } = await uploadPrivateFile(prepared.uri, 'refunds', prepared.mimeType);
        evidencePaths.push(path);
      }

      await requestRefund({
        p_order_id: orderId,
        p_reason: reason.trim(),
        p_amount: amount,
        p_evidence_paths: evidencePaths,
      });

      Alert.alert('สำเร็จ', 'ส่งคำขอคืนเงินเรียบร้อยแล้ว กรุณารอการตรวจสอบ');
      setReloadKey((k) => k + 1);
      setReason('');
      setEvidenceUris([]);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleCancelRequest = () => {
    if (!pendingRefund) return;
    Alert.alert('ยกเลิกคำขอคืนเงิน', 'คุณต้องการยกเลิกคำขอคืนเงินนี้ใช่หรือไม่?', [
      { text: 'ไม่ยกเลิก', style: 'cancel' },
      {
        text: 'ยืนยันยกเลิก',
        style: 'destructive',
        onPress: async () => {
          setIsCancelling(true);
          try {
            await cancelRefundRequest({ p_refund_id: pendingRefund.id });
            setReloadKey((k) => k + 1);
          } catch (error) {
            Alert.alert('ผิดพลาด', toThaiMessage(error));
          } finally {
            setIsCancelling(false);
          }
        },
      },
    ]);
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">ขอคืนเงิน</Text>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : hasError || !order ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-circle" size={40} color="#cbd5e1" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">ไม่พบข้อมูลคำสั่งซื้อ</Text>
          <TouchableOpacity onPress={() => setReloadKey((k) => k + 1)} className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl">
            <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
            <Text className="font-ibm-bold text-sm text-slate-800">{order.order.order_no}</Text>
            <Text className="font-ibm text-xs text-slate-500 mt-1">
              {order.order.total_amount <= 0
                ? `ชำระด้วยคูปอง ฿${order.order.coupon_discount_amount.toLocaleString()}`
                : `ยอดชำระ ฿${order.order.total_amount.toLocaleString()}`}
              {' · '}คืนเงินแล้ว ฿{order.order.refunded_amount.toLocaleString()}
            </Text>
          </View>

          {order.refunds.length > 0 && (
            <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
              <Text className="font-ibm-bold text-sm text-slate-800 mb-2">ประวัติคำขอคืนเงิน</Text>
              {order.refunds.map((r) => (
                <View key={r.id} className="flex-row justify-between items-center mb-1.5">
                  <Text className="font-ibm text-xs text-slate-600">
                    ฿{r.requested_amount.toLocaleString()} ({formatDateTime(r.created_at)})
                  </Text>
                  <Text className="font-ibm-bold text-xs text-slate-700">{REFUND_STATUS_LABEL[r.status]}</Text>
                </View>
              ))}
              {pendingRefund && (
                <TouchableOpacity
                  onPress={handleCancelRequest}
                  disabled={isCancelling}
                  className="mt-3 bg-white border border-red-300 py-2.5 rounded-xl items-center flex-row justify-center"
                >
                  {isCancelling ? <ActivityIndicator size="small" color="#ef4444" /> : (
                    <Text className="font-ibm-bold text-xs text-red-500">ยกเลิกคำขอที่รอดำเนินการ</Text>
                  )}
                </TouchableOpacity>
              )}
            </View>
          )}

          {!pendingRefund && order.can_request_refund && (
            <View className="bg-white rounded-xl border border-slate-200 p-4">
              <Text className="font-ibm-bold text-sm text-slate-700 mb-2">เหตุผลในการขอคืนเงิน</Text>
              <TextInput
                value={reason}
                onChangeText={setReason}
                placeholder="อธิบายปัญหาที่พบ เช่น สินค้าเสียหาย ไม่ครบ ฯลฯ"
                placeholderTextColor="#a0aec0"
                multiline
                numberOfLines={4}
                className="bg-[#f8f9fa] rounded-xl border border-slate-200 p-3 font-ibm text-sm text-slate-800 mb-4"
                style={{ textAlignVertical: 'top', minHeight: 90 }}
              />

              <Text className="font-ibm-bold text-sm text-slate-700 mb-2">จำนวนเงินที่ขอคืน (บาท)</Text>
              <TextInput
                value={amountText}
                onChangeText={setAmountText}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor="#a0aec0"
                className="bg-[#f8f9fa] rounded-xl border border-slate-200 p-3 font-ibm-bold text-sm text-slate-800 mb-4"
              />

              <Text className="font-ibm-bold text-sm text-slate-700 mb-2">รูปหลักฐาน (ไม่เกิน {MAX_EVIDENCE} รูป)</Text>
              <View className="flex-row mb-3" style={{ gap: 8, flexWrap: 'wrap' }}>
                {evidenceUris.map((uri) => (
                  <View key={uri} className="relative">
                    <Image source={{ uri }} style={{ width: 80, height: 80 }} className="rounded-xl" resizeMode="cover" />
                    <TouchableOpacity
                      onPress={() => removeEvidence(uri)}
                      className="absolute -top-1.5 -right-1.5 bg-red-500 rounded-full w-5 h-5 items-center justify-center"
                    >
                      <FontAwesome name="times" size={10} color="#fff" />
                    </TouchableOpacity>
                  </View>
                ))}
                {evidenceUris.length < MAX_EVIDENCE && (
                  <TouchableOpacity
                    onPress={pickEvidence}
                    className="w-20 h-20 rounded-xl border border-dashed border-slate-300 items-center justify-center"
                  >
                    <FontAwesome name="plus" size={16} color="#b1c2a3" />
                  </TouchableOpacity>
                )}
              </View>

              <TouchableOpacity
                onPress={handleSubmit}
                disabled={isSubmitting}
                className="mt-2 bg-[#5b8c4d] py-3.5 rounded-xl items-center flex-row justify-center"
              >
                {isSubmitting ? <ActivityIndicator size="small" color="#fff" /> : (
                  <Text className="font-ibm-bold text-sm text-white">ส่งคำขอคืนเงิน</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {!pendingRefund && !order.can_request_refund && (
            <View className="bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="info-circle" size={20} color="#b1c2a3" />
              <Text className="font-ibm-bold text-xs text-slate-400 mt-2 text-center">
                คำสั่งซื้อนี้ไม่สามารถขอคืนเงินได้แล้ว
              </Text>
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}
