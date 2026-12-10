import { Ionicons } from '@expo/vector-icons';
import { Link } from 'expo-router';
import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
export default function HelpCenterScreen() {
  const faqs = [
    { id: 1, question: 'วิธีลงทะเบียนเปิดร้านค้าสำหรับผู้ขายใหม่' },
    { id: 2, question: 'ช่องทางการชำระเงินและเงื่อนไขการถอนเงิน' },
    { id: 3, question: 'การเคลมสินค้ากรณีสินค้าเสียหายจากขนส่ง' },
    { id: 4, question: 'ติดต่อฝ่ายสนับสนุนลูกค้าของ Plook Pinto' },
  ];

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title={'ศูนย์ช่วยเหลือ'}/>

      <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, paddingBottom: 120, paddingTop: 16 }} showsVerticalScrollIndicator={false}>
        <View className="mx-4 bg-white rounded-card border border-line p-4 mb-4">
          <Text className="text-small font-kanit-medium text-ink-3 uppercase tracking-wider mb-3">คำถามที่พบบ่อย (FAQ)</Text>
          <View className="border border-line rounded-card overflow-hidden">
            {faqs.map((faq, index) => (
              <TouchableOpacity key={faq.id} className={`flex-row items-center justify-between p-3.5 bg-white active:bg-page ${index !== faqs.length - 1 ? 'border-b border-line' : ''}`}>
                <Text className="text-small font-kanit-medium text-ink-2 flex-1 pr-2">{faq.question}</Text>
                <Ionicons name="chevron-forward" size={12} color={colors.ink4} />
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View className="mx-4 bg-white rounded-card border border-line p-4 items-center">
          <Text className="text-small font-kanit-medium text-ink-2 text-center mb-3">หากยังพบปัญหาการใช้งาน สามารถติดต่อเราได้โดยตรง</Text>
          <Link href="/help-center/report-problem" asChild>
            <TouchableOpacity className="bg-brand rounded-card py-2.5 w-full flex-row items-center justify-center active:bg-brand-dark mb-2.5">
              <Ionicons name="alert-circle-outline" size={16} color="white" />
              <Text className="text-small font-kanit-medium text-white ml-2">แจ้งรายงานปัญหา</Text>
            </TouchableOpacity>
          </Link>
          <Link href="/chat" asChild>
            <TouchableOpacity className="border border-line rounded-card py-2.5 w-full flex-row items-center justify-center active:bg-page">
              <Ionicons name="chatbubble-outline" size={16} color={colors.brand} />
              <Text className="text-small font-kanit-medium text-brand ml-2">แชทติดต่อเจ้าหน้าที่</Text>
            </TouchableOpacity>
          </Link>
        </View>
        <DoodleFill />
      </ScrollView>
    </View>
  );
}