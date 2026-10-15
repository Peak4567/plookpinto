import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

export default function TopUpChannelRedirectScreen() {
  const router = useRouter();

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.replace('/wallet')} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">การชำระเงิน</Text>
      </View>

      <View className="flex-1 items-center justify-center px-6">
        <View className="w-16 h-16 rounded-full bg-emerald-100 items-center justify-center mb-3">
          <FontAwesome name="check-circle" size={32} color="#059669" />
        </View>

        <Text className="font-ibm-bold text-slate-800 text-base text-center mb-2">
          ระบบเปลี่ยนเป็นชำระเงินตรงเมื่อสั่งซื้อ
        </Text>

        <Text className="font-ibm text-slate-500 text-xs text-center leading-5 mb-6">
          คุณสามารถเลือกซื้อสินค้าและชำระเงินผ่าน PromptPay QR หรือโอนผ่านธนาคารได้ทันที โดยไม่ต้องเติมเงินเข้าสู่ระบบก่อน
        </Text>

        <TouchableOpacity
          onPress={() => router.replace('/wallet')}
          className="w-full bg-[#5b8c4d] py-3.5 rounded-2xl items-center"
        >
          <Text className="font-ibm-bold text-white text-sm">กลับไปยัง MyWallet</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
