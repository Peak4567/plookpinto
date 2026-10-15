import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { BUYER_CAN_REQUEST_RETURN, type OrderStatus, type ReturnStatus } from '../lib/shipping';
import { supabase } from '../lib/supabase';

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
      const userId = await SecureStore.getItemAsync('userId');
      if (!userId) throw new Error('กรุณาเข้าสู่ระบบก่อนครับ');
      const { data, error } = await supabase.rpc('request_return', {
        p_order_id: Number(orderId),
        p_user_id: Number(userId),
        p_reason: text,
      });
      if (error) throw new Error(error.message);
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
      Alert.alert('ส่งคำขอไม่สำเร็จ', error instanceof Error ? error.message : 'เกิดข้อผิดพลาด');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 justify-end bg-black/40">
        <View className="bg-white rounded-t-3xl p-5 pb-8">
          <View className="flex-row items-center justify-between mb-3">
            <Text className="font-ibm-bold text-base text-slate-800">ขอคืนสินค้า</Text>
            <TouchableOpacity onPress={onClose} disabled={isSubmitting}>
              <FontAwesome name="times" size={18} color="#94a3b8" />
            </TouchableOpacity>
          </View>
          <Text className="font-ibm text-xs text-slate-500 mb-3">คำสั่งซื้อ {orderNo}</Text>
          <TextInput
            value={reason}
            onChangeText={setReason}
            placeholder="ระบุเหตุผล เช่น สินค้าเสียหาย สินค้าไม่ตรงปก"
            placeholderTextColor="#a0aec0"
            multiline
            textAlignVertical="top"
            className="border border-slate-200 rounded-xl px-3 py-2.5 font-ibm text-sm text-slate-800 min-h-[100px]"
          />
          <Text className="font-ibm text-[10px] text-slate-400 mt-2 leading-4">
            ระหว่างรอแอดมินตรวจสอบ ระบบจะหยุดปิดยอดอัตโนมัติของคำสั่งซื้อนี้
          </Text>
          <TouchableOpacity
            onPress={submit}
            disabled={isSubmitting}
            className={`mt-4 py-3.5 rounded-xl items-center ${isSubmitting ? 'bg-slate-300' : 'bg-[#5b8c4d]'}`}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text className="font-ibm-bold text-white text-sm">ส่งคำขอคืนสินค้า</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
