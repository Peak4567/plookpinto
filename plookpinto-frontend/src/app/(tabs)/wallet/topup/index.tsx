/**
 * Top-up channel picker (package FE-3, supabase/DESIGN-V2.md F.2). PromptPay QR is the only
 * channel the design defines (`payment-qr {purpose:'wallet_topup'}` — E.5); the old demo
 * TrueMoney/bank channels (which called the removed `adjust_wallet_balance` "free top-up" RPC)
 * are gone.
 */
import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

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
        <TouchableOpacity
          onPress={() => router.push('/wallet/topup/promptpay' as any)}
          className="bg-white rounded-xl border border-slate-200 p-4 flex-row items-center"
        >
          <View className="w-11 h-11 rounded-xl bg-[#f5f5f5] items-center justify-center mr-3">
            <FontAwesome name="qrcode" size={18} color="#5b8c4d" />
          </View>
          <View style={{ flex: 1 }}>
            <Text className="font-ibm-bold text-sm text-slate-800">พร้อมเพย์ (PromptPay)</Text>
            <Text className="font-ibm text-xs text-slate-400 mt-0.5">สแกนจ่ายผ่านแอปธนาคารใดก็ได้ แล้วแนบสลิปเพื่อยืนยัน</Text>
          </View>
          <FontAwesome name="chevron-right" size={12} color="#cbd5e1" />
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}
