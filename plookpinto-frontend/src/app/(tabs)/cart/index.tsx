import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

export default function CartScreen() {
  const router = useRouter();

  return (
    <View className="flex-1 bg-white">
      {/* Header */}
      <View className="pt-14 pb-3 px-4 flex-row items-center bg-white">
        <TouchableOpacity onPress={() => router.back()} className="mr-3">
          <FontAwesome name="arrow-left" size={18} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="font-ibm-bold text-slate-800 text-base">ตะกร้าสินค้า</Text>
      </View>

      <View className="h-px bg-[#f5f5f5]" />

      {/* Empty state */}
      <View className="flex-1 items-center justify-center px-8">
        <FontAwesome name="shopping-basket" size={56} color="#d1d5db" />
        <Text className="font-ibm-bold text-slate-700 text-base mt-5 mb-2">
          ตะกร้าของคุณยังว่างอยู่
        </Text>
        <Text className="font-ibm text-slate-400 text-sm text-center leading-5">
          เลือกสินค้าเกษตรที่คุณต้องการแล้วเพิ่มลงตะกร้าได้เลย
        </Text>
        <TouchableOpacity
          onPress={() => router.push('/(tabs)/home')}
          className="mt-8 bg-[#5b8c4d] px-8 py-3 rounded-xl"
        >
          <Text className="font-ibm-bold text-white text-sm">เลือกสินค้า</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
