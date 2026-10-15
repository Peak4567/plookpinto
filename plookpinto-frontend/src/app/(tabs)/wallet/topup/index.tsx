import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

export default function TopUpDisabledScreen() {
  const router = useRouter();

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">ระบบการเติมเงิน</Text>
      </View>

      <View className="flex-1 items-center justify-center px-6">
        <View className="w-20 h-20 rounded-full bg-emerald-100 items-center justify-center mb-4">
          <FontAwesome name="bolt" size={36} color="#059669" />
        </View>

        <Text className="font-ibm-bold text-slate-800 text-lg text-center mb-2">
          ไม่ต้องเติมเงินเข้าสู่ระบบแล้ว!
        </Text>

        <Text className="font-ibm text-slate-600 text-xs text-center leading-5 mb-6">
          ระบบใหม่เปลี่ยนเป็นการกดสั่งซื้อสินค้าแล้วจ่ายเงินได้ทันทีผ่าน PromptPay QR หรือโอนผ่านธนาคารโดยตรงตามราคาสินค้าจริงเป๊ะๆ ไม่ต้องเติมเงินเข้ากระเป๋าอีกต่อไป
          {'\n\n'}
          สำหรับการเพิ่มเงินใน MyWallet จะดำเนินการจากระบบหลังบ้านของแอดมินเท่านั้น (เช่น เงินคืน, รางวัลพิเศษ หรือโปรโมชั่น)
        </Text>

        <TouchableOpacity
          onPress={() => router.replace('/wallet')}
          className="w-full bg-[#5b8c4d] py-3.5 rounded-2xl items-center mb-3"
        >
          <Text className="font-ibm-bold text-white text-sm">กลับไปยัง MyWallet</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => router.replace('/(tabs)/home')}
          className="w-full bg-slate-100 py-3 rounded-2xl items-center"
        >
          <Text className="font-ibm-bold text-slate-600 text-xs">ไปเลือกซื้อสินค้าทันที</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
