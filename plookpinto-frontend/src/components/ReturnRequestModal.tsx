import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { BUYER_CAN_REQUEST_RETURN, type OrderStatus, type ReturnStatus } from '../lib/shipping';
import { callRpc } from '../lib/api/core';
import { toThaiMessage } from '../lib/errors';

import { colors } from '../theme/tokens';
const RETURN_WINDOW_MS = 24 * 60 * 60 * 1000;

export function canRequestReturn(order: {
  status: string;
  return_status?: ReturnStatus | null;
  completed_at?: string | null;
}) {
  if (!BUYER_CAN_REQUEST_RETURN.includes(order.status as OrderStatus)) return false;
  if (order.return_status) return false;
  if (order.status === 'completed') {
    if (!order.completed_at) return false;
    return Date.now() - new Date(order.completed_at).getTime() <= RETURN_WINDOW_MS;
  }
  return true;
}

interface Props {
  visible: boolean;
  orderId: number | string | null;
  orderNo: string;
  onClose: () => void;
  onSubmitted: () => void;
}

export default function ReturnRequestModal({ visible, orderId, orderNo, onClose, onSubmitted }: Props) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (visible) setReason('');
  }, [visible]);

  const submit = async () => {
    const text = reason.trim();
    if (!text) {
      Alert.alert('กรุณาระบุเหตุผล', 'ระบุเหตุผลที่ต้องการคืนสินค้า');
      return;
    }
    if (orderId == null) return;
    setIsSubmitting(true);
    try {
      // Identity comes from the JWT server-side (request_return takes no user argument).
      const data = await callRpc<{ ticket_no?: string } | null>('request_return', {
        p_order_id: Number(orderId),
        p_reason: text,
      });
      const ticketNo = data?.ticket_no ?? '-';
      onClose();
      onSubmitted();
      Alert.alert(
        'ส่งคำขอคืนสินค้าแล้ว',
        `เลขที่คำขอ ${ticketNo}\nแอดมินจะตรวจสอบและแจ้งผลให้ทราบ`,
        [
          { text: 'แชทกับแอดมิน', onPress: () => router.push('/chat' as any) },
          { text: 'ตกลง', style: 'cancel' },
        ]
      );
    } catch (error) {
      Alert.alert('ส่งคำขอไม่สำเร็จ', toThaiMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 justify-end bg-black/40">
        <View className="bg-white rounded-t-3xl p-5 pb-8">
          <View className="flex-row items-center justify-between mb-3">
            <Text className="font-kanit-medium text-title text-ink">ขอคืนสินค้า</Text>
            <TouchableOpacity onPress={onClose} disabled={isSubmitting}>
              <Ionicons name="close" size={18} color={colors.ink4} />
            </TouchableOpacity>
          </View>
          <Text className="font-kanit text-small text-ink-3 mb-3">คำสั่งซื้อ {orderNo}</Text>
          <TextInput
            value={reason}
            onChangeText={setReason}
            placeholder="ระบุเหตุผล เช่น สินค้าเสียหาย สินค้าไม่ตรงปก"
            placeholderTextColor={colors.ink4}
            multiline
            textAlignVertical="top"
            className="border border-line rounded-card px-3 py-2.5 font-kanit text-body text-ink min-h-[100px]"
          />
          <Text className="font-kanit text-caption text-ink-3 mt-2 leading-4">
            ระหว่างรอแอดมินตรวจสอบ ระบบจะหยุดปิดยอดอัตโนมัติของคำสั่งซื้อนี้
          </Text>
          <TouchableOpacity
            onPress={submit}
            disabled={isSubmitting}
            className={`mt-4 py-3.5 rounded-card items-center ${isSubmitting ? 'bg-slate-300' : 'bg-brand'}`}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color={colors.card} />
            ) : (
              <Text className="font-kanit-medium text-white text-body">ส่งคำขอคืนสินค้า</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
