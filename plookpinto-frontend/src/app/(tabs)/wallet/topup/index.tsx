import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

const CHANNELS = [
  { key: 'truemoney', label: 'TrueMoney Wallet', sub: 'เติมผ่านแอป TrueMoney', icon: 'mobile' },
  { key: 'promptpay', label: 'พร้อมเพย์ (PromptPay)', sub: 'สแกนจ่ายผ่านแอปธนาคารใดก็ได้', icon: 'qrcode' },
  { key: 'kbank', label: 'ธนาคารกสิกรไทย', sub: 'K PLUS', icon: 'university' },
  { key: 'scb', label: 'ธนาคารไทยพาณิชย์', sub: 'SCB Easy', icon: 'university' },
  { key: 'ktb', label: 'ธนาคารกรุงไทย', sub: 'Krungthai NEXT', icon: 'university' },
  { key: 'bbl', label: 'ธนาคารกรุงเทพ', sub: 'Bualuang mBanking', icon: 'university' },
] as const;

export default function TopUpChannelScreen() {
  const router = useRouter();

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">เลือกช่องทางเติมเงิน</Text>
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <View className="bg-amber-50 rounded-xl px-4 py-3 mb-4 flex-row items-start">
          <FontAwesome name="info-circle" size={14} color="#d97706" style={{ marginTop: 1 }} />
          <Text className="font-ibm text-[11px] text-amber-700 ml-2 flex-1 leading-4">
            โหมดสาธิต — ยังไม่เชื่อมต่อผู้ให้บริการชำระเงินจริง ใช้สำหรับทดลองระบบเท่านั้น
          </Text>
        </View>

        {CHANNELS.map((c) => (
          <TouchableOpacity
            key={c.key}
            onPress={() => router.push(`/wallet/topup/${c.key}` as any)}
            className="bg-white rounded-xl border border-slate-200 mb-3 p-4 flex-row items-center"
          >
            <View className="w-11 h-11 rounded-xl bg-[#f5f5f5] items-center justify-center mr-3">
              <FontAwesome name={c.icon} size={18} color="#5b8c4d" />
            </View>
            <View style={{ flex: 1 }}>
              <Text className="font-ibm-bold text-sm text-slate-800">{c.label}</Text>
              <Text className="font-ibm text-xs text-slate-400 mt-0.5">{c.sub}</Text>
            </View>
            <FontAwesome name="chevron-right" size={12} color="#cbd5e1" />
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}
