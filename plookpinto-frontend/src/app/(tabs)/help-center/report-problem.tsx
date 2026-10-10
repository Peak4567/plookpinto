import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { callRpc } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import type { CreateTicketV2Output } from '../../../types/api';

const TYPES: { key: string; label: string; icon: any }[] = [
  { key: 'payment', label: 'การชำระเงิน', icon: 'credit-card' },
  { key: 'shipping', label: 'การจัดส่ง', icon: 'truck' },
  { key: 'product', label: 'สินค้า', icon: 'cube' },
  { key: 'shop', label: 'ร้านค้า', icon: 'building' },
  { key: 'account', label: 'บัญชีผู้ใช้', icon: 'user' },
  { key: 'other', label: 'อื่นๆ', icon: 'ellipsis-h' },
];

export default function ReportProblemScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const [type, setType] = useState('other');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);

  const handleSubmit = async () => {
    if (isSubmittingRef.current) return;

    const trimmedSubject = subject.trim();
    const trimmedMessage = message.trim();

    if (!trimmedSubject || !trimmedMessage) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกหัวข้อและรายละเอียดปัญหาให้ครบถ้วน');
      return;
    }

    if (status !== 'signedIn') {
      Alert.alert('ผิดพลาด', 'กรุณาเข้าสู่ระบบก่อนแจ้งปัญหาครับ');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      // E.2 `create_ticket_v2`: server derives the reporting user from the elevated session
      // (no p_user_id param — unlike the legacy `create_ticket`).
      const result = await callRpc<CreateTicketV2Output>('create_ticket_v2', {
        p_type: type,
        p_subject: trimmedSubject,
        p_message: trimmedMessage,
      });

      Alert.alert(
        'สำเร็จ',
        `ส่งรายงานปัญหาเรียบร้อยแล้ว${result.ticket_no ? ` (เลขที่ ${result.ticket_no})` : ''}\nทีมงานจะดำเนินการโดยเร็วที่สุด`,
        [{ text: 'ตกลง', onPress: () => router.back() }]
      );
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">แจ้งรายงานปัญหา</Text>
        </View>
        <View className="w-10" />
      </View>

      <ScrollView className="flex-1 p-4" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <View className="bg-white rounded-xl border border-slate-200 p-4">
          <Text className="text-xs font-ibm-bold text-slate-500 mb-2">ประเภทปัญหา</Text>
          <View className="flex-row flex-wrap mb-4" style={{ gap: 8 }}>
            {TYPES.map((t) => (
              <TouchableOpacity
                key={t.key}
                onPress={() => setType(t.key)}
                className={`flex-row items-center px-3.5 py-2 rounded-xl border ${
                  type === t.key ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'border-slate-200'
                }`}
              >
                <FontAwesome name={t.icon} size={12} color={type === t.key ? '#fff' : '#64748b'} />
                <Text className={`text-xs font-ibm-bold ml-1.5 ${type === t.key ? 'text-white' : 'text-slate-600'}`}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">หัวข้อปัญหา <Text className="text-red-500">*</Text></Text>
          <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 mb-4">
            <TextInput
              className="text-slate-800 font-ibm-bold text-sm h-11"
              placeholder="สรุปปัญหาสั้นๆ"
              placeholderTextColor="#a0aec0"
              value={subject}
              onChangeText={setSubject}
            />
          </View>

          <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">รายละเอียดปัญหา <Text className="text-red-500">*</Text></Text>
          <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2.5">
            <TextInput
              className="text-slate-800 font-ibm-bold text-sm p-0"
              placeholder="อธิบายปัญหาที่พบให้ละเอียดที่สุดเท่าที่ทำได้"
              placeholderTextColor="#a0aec0"
              value={message}
              onChangeText={setMessage}
              multiline
              numberOfLines={5}
              maxLength={1000}
              textAlignVertical="top"
            />
          </View>
        </View>

        <TouchableOpacity
          onPress={handleSubmit}
          disabled={isSubmitting}
          className="bg-[#6b9649] rounded-xl py-3.5 items-center justify-center mt-4"
        >
          {isSubmitting ? <ActivityIndicator size="small" color="#ffffff" /> : (
            <Text className="text-base font-ibm-bold text-white">ส่งรายงานปัญหา</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}
