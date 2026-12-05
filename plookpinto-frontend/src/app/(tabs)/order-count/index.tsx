import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, Text, View } from 'react-native';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
export default function OrderCountScreen() {
  const orderStats = [
    { id: 1, title: 'คำสั่งซื้อที่รอชำระเงิน', count: 2, icon: 'card-outline' as const, color: colors.star },
    { id: 2, title: 'คำสั่งซื้อที่ต้องจัดส่ง', count: 5, icon: 'car-outline' as const, color: colors.info },
    { id: 3, title: 'คำสั่งซื้อที่จัดส่งแล้ว', count: 14, icon: 'send-outline' as const, color: colors.info },
    { id: 4, title: 'คำสั่งซื้อสำเร็จแล้ว', count: 128, icon: 'checkmark-circle' as const, color: colors.brand },
    { id: 5, title: 'คำสั่งซื้อที่ถูกยกเลิก', count: 3, icon: 'close-circle-outline' as const, color: colors.sale },
  ];

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader tone="work" title={'จำนวนคำสั่งซื้อ'}/>

      <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, paddingBottom: 120, paddingTop: 16 }} showsVerticalScrollIndicator={false}>
        <View className="mx-4 bg-white rounded-card border border-line p-5 mb-4 items-center">
          <Text className="text-small font-kanit-medium text-ink-3 uppercase tracking-wider">คำสั่งซื้อรวมทั้งหมด</Text>
          <Text className="text-4xl font-kanit-medium text-ink mt-2">152</Text>
          <Text className="text-caption font-kanit-medium text-ink-3 mt-1">รายการสะสมตั้งแต่เปิดร้าน</Text>
        </View>

        <View className="mx-4 bg-white rounded-card border border-line overflow-hidden">
          {orderStats.map((stat, index) => (
            <View key={stat.id} className={`flex-row items-center justify-between p-4 ${index !== orderStats.length - 1 ? 'border-b border-line' : ''}`}>
              <View className="flex-row items-center">
                <View className="w-8 items-center">
                  <Ionicons name={stat.icon} size={16} color={stat.color} />
                </View>
                <Text className="text-small font-kanit-medium text-ink-2 ml-2">{stat.title}</Text>
              </View>
              <Text className="text-body font-kanit-medium text-ink">{stat.count} รายการ</Text>
            </View>
          ))}
        </View>
        <DoodleFill />
      </ScrollView>
    </View>
  );
}