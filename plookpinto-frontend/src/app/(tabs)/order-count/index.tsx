import { FontAwesome } from '@expo/vector-icons';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { sellerDashboardCounts } from '../../../lib/api/seller';
import type { SellerDashboardCountsOutput, SellerOrderListStatus } from '../../../types/api';

export default function OrderCountScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const [counts, setCounts] = useState<SellerDashboardCountsOutput | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setHasError(false);
    try {
      const data = await sellerDashboardCounts();
      setCounts(data);
    } catch (error) {
      console.error('ดึงจำนวนคำสั่งซื้อล้มเหลว:', error);
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (status === 'signedIn') load();
    }, [load, status])
  );

  if (status === 'loading') {
    return (
      <View className="flex-1 bg-[#f8f9fa] items-center justify-center">
        <ActivityIndicator size="small" color="#5b8c4d" />
      </View>
    );
  }
  if (status === 'signedOut') {
    return <Redirect href="/login" />;
  }

  const goToOrders = (orderStatus: SellerOrderListStatus | null) => {
    router.push({ pathname: '/account/open-shop/orders', params: orderStatus ? { status: orderStatus } : {} });
  };

  const orderStats: { key: string; title: string; count: number; icon: any; color: string; status: SellerOrderListStatus | null }[] = counts
    ? [
        { key: 'to_ship', title: 'คำสั่งซื้อที่ต้องจัดส่ง', count: counts.to_ship, icon: 'truck', color: '#3b82f6', status: 'paid' },
        // C7: same set as seller_list_orders(p_status='pickup_pending') (pickup + paid/ready_for_pickup).
        { key: 'pickup_pending', title: 'รอรับที่โรงเรียน', count: counts.pickup_pending, icon: 'map-marker', color: '#0d9488', status: 'pickup_pending' },
        { key: 'shipping', title: 'คำสั่งซื้อที่จัดส่งแล้ว', count: counts.shipping, icon: 'send', color: '#6366f1', status: 'shipped' },
        { key: 'completed', title: 'คำสั่งซื้อสำเร็จแล้ว', count: counts.completed, icon: 'check-circle', color: '#5b8c4d', status: 'completed' },
        { key: 'refunded', title: 'คำสั่งซื้อที่คืนเงิน', count: counts.refunded, icon: 'undo', color: '#f59e0b', status: 'refunded' },
        { key: 'cancelled', title: 'คำสั่งซื้อที่ถูกยกเลิก', count: counts.cancelled, icon: 'times-circle', color: '#ef4444', status: 'cancelled' },
      ]
    : [];

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/account/open-shop/manage'))}
          className="flex-row items-center"
        >
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center -z-10">
          <Text className="text-xl font-ibm-bold text-[#5b8c4d]">จำนวนคำสั่งซื้อ</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : hasError || !counts ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-sm font-ibm-bold text-slate-600 text-center mb-4">ไม่สามารถดึงข้อมูลคำสั่งซื้อได้</Text>
          <TouchableOpacity onPress={load} className="bg-[#5b8c4d] rounded-xl px-6 py-3 active:bg-[#4a733e]">
            <Text className="text-sm font-ibm-bold text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 120, paddingTop: 16 }} showsVerticalScrollIndicator={false}>
          <TouchableOpacity onPress={() => goToOrders(null)} className="mx-4 bg-white rounded-xl border border-slate-200 p-5 mb-4 items-center">
            <Text className="text-xs font-ibm-bold text-slate-400 uppercase tracking-wider">คำสั่งซื้อรวมทั้งหมด</Text>
            <Text className="text-4xl font-ibm-bold text-slate-800 mt-2">{counts.total}</Text>
            <Text className="text-[10px] font-ibm-bold text-slate-400 mt-1">แตะเพื่อดูรายการทั้งหมด</Text>
          </TouchableOpacity>

          <View className="mx-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
            {orderStats.map((stat, index) => (
              <TouchableOpacity
                key={stat.key}
                onPress={() => goToOrders(stat.status)}
                className={`flex-row items-center justify-between p-4 ${index !== orderStats.length - 1 ? 'border-b border-slate-100' : ''}`}
              >
                <View className="flex-row items-center">
                  <View className="w-8 items-center">
                    <FontAwesome name={stat.icon} size={16} color={stat.color} />
                  </View>
                  <Text className="text-xs font-ibm-bold text-slate-700 ml-2">{stat.title}</Text>
                </View>
                <Text className="text-sm font-ibm-bold text-slate-800">{stat.count} รายการ</Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}
