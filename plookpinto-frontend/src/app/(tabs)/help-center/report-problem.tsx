import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { callRpc } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
const TYPES: { key: string; label: string; icon: any }[] = [
  { key: 'payment', label: 'การชำระเงิน', icon: 'card-outline' },
  { key: 'shipping', label: 'การจัดส่ง', icon: 'car-outline' },
  { key: 'product', label: 'สินค้า', icon: 'cube-outline' },
  { key: 'shop', label: 'ร้านค้า', icon: 'business-outline' },
  { key: 'account', label: 'บัญชีผู้ใช้', icon: 'person-outline' },
  { key: 'other', label: 'อื่นๆ', icon: 'ellipsis-horizontal' },
];

export default function ReportProblemScreen() {
  const router = useRouter();
  const { ready } = useRequireAuth();
  const [type, setType] = useState('other');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!subject.trim() || !message.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกหัวข้อและรายละเอียดปัญหาให้ครบถ้วน');
      return;
    }

    if (!ready) {
      Alert.alert('ผิดพลาด', 'กรุณาเข้าสู่ระบบก่อนแจ้งปัญหาครับ');
      return;
    }

    setIsSubmitting(true);
    try {
      // Identity comes from the JWT server-side (create_ticket takes no user argument).
      const data = await callRpc<{ ticket: { ticket_no: string } }>('create_ticket', {
        p_type: type,
        p_subject: subject.trim(),
        p_message: message.trim(),
      });

      Alert.alert('สำเร็จ', `ส่งรายงานปัญหาเรียบร้อยแล้ว (เลขที่ ${data.ticket.ticket_no})\nทีมงานจะดำเนินการโดยเร็วที่สุด`, [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title={'แจ้งรายงานปัญหา'}/>

      <ScrollView className="flex-1 p-4" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }}>
        <View className="bg-white rounded-card border border-line p-4">
          <Text className="text-small font-kanit-medium text-ink-3 mb-2">ประเภทปัญหา</Text>
          <View className="flex-row flex-wrap mb-4" style={{ gap: 8 }}>
            {TYPES.map((t) => (
              <TouchableOpacity
                key={t.key}
                onPress={() => setType(t.key)}
                className={`flex-row items-center px-3.5 py-2 rounded-card border ${
                  type === t.key ? 'bg-brand border-brand' : 'border-line'
                }`}
              >
                <Ionicons name={t.icon} size={12} color={type === t.key ? colors.card : colors.ink3} />
                <Text className={`text-small font-kanit-medium ml-1.5 ${type === t.key ? 'text-white' : 'text-ink-2'}`}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">หัวข้อปัญหา <Text className="text-sale">*</Text></Text>
          <View className="bg-page rounded-card border border-line px-3 mb-4">
            <TextInput
              className="text-ink font-kanit-medium text-body h-11"
              placeholder="สรุปปัญหาสั้นๆ"
              placeholderTextColor={colors.ink4}
              value={subject}
              onChangeText={setSubject}
            />
          </View>

          <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">รายละเอียดปัญหา <Text className="text-sale">*</Text></Text>
          <View className="bg-page rounded-card border border-line px-3 py-2.5">
            <TextInput
              className="text-ink font-kanit-medium text-body p-0"
              placeholder="อธิบายปัญหาที่พบให้ละเอียดที่สุดเท่าที่ทำได้"
              placeholderTextColor={colors.ink4}
              value={message}
              onChangeText={setMessage}
              multiline
              numberOfLines={5}
              textAlignVertical="top"
            />
          </View>
        </View>

        <TouchableOpacity
          onPress={handleSubmit}
          disabled={isSubmitting}
          className="bg-brand rounded-card py-3.5 items-center justify-center mt-4"
        >
          {isSubmitting ? <ActivityIndicator size="small" color={colors.card} /> : (
            <Text className="text-title font-kanit-medium text-white">ส่งรายงานปัญหา</Text>
          )}
        </TouchableOpacity>
        <DoodleFill />
      </ScrollView>
    </View>
  );
}
