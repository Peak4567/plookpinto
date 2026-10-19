import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { describeCouponDiscount, listMyCoupons, type Coupon } from '../../../lib/api/coupons';
import { toThaiMessage } from '../../../lib/errors';

/** Buyer view of personal coupons (`list_my_coupons`). Funder and sponsor are never shown. */
export default function MyCouponsScreen() {
  const router = useRouter();
  const { ready } = useRequireAuth();
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const rows = await listMyCoupons();
      setCoupons(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setCoupons([]);
      setError(toThaiMessage(err));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      setIsLoading(true);
      load();
    }, [ready, load])
  );

  const onRefresh = () => {
    setIsRefreshing(true);
    load();
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center" accessibilityRole="button">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">คูปองของฉัน</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor="#5b8c4d" />}
        >
          {error ? (
            <View className="bg-white rounded-xl border border-red-100 p-6 items-center">
              <FontAwesome name="exclamation-circle" size={24} color="#ef4444" />
              <Text className="text-xs font-ibm-bold text-slate-600 mt-2 text-center">{error}</Text>
              <TouchableOpacity
                onPress={() => {
                  setIsLoading(true);
                  load();
                }}
                className="mt-4 bg-[#5b8c4d] rounded-xl px-5 py-2"
              >
                <Text className="text-xs font-ibm-bold text-white">ลองอีกครั้ง</Text>
              </TouchableOpacity>
            </View>
          ) : coupons.length === 0 ? (
            <View className="bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="ticket" size={26} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2 text-center">
                ตอนนี้ยังไม่มีคูปองสำหรับคุณ
              </Text>
            </View>
          ) : (
            coupons.map((c) => (
              <View key={c.id} className="bg-white rounded-xl border border-slate-200 p-4 mb-3 flex-row">
                <View className="mr-3 items-center justify-center">
                  <FontAwesome name="ticket" size={24} color="#d97706" />
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-ibm-bold text-slate-800">{describeCouponDiscount(c)}</Text>
                  {c.min_order_amount > 0 && (
                    <Text className="text-[11px] font-ibm-bold text-slate-500 mt-1">
                      เมื่อซื้อขั้นต่ำ ฿{Number(c.min_order_amount).toLocaleString('th-TH')}
                    </Text>
                  )}
                  <View className="flex-row items-center justify-between mt-2.5">
                    <View className="border border-dashed rounded-xl px-2 py-1 border-amber-500">
                      <Text className="text-[10px] font-ibm-bold text-amber-600">{c.code}</Text>
                    </View>
                    <Text className="text-[10px] font-ibm-bold text-slate-400">
                      หมดเขต {new Date(c.expires_at).toLocaleDateString('th-TH')}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => router.push('/cart' as any)}
                    accessibilityRole="button"
                    className="mt-3 self-end flex-row items-center bg-[#5b8c4d] rounded-xl px-3 py-1.5"
                  >
                    <Text className="text-[11px] font-ibm-bold text-white">ไปที่ตะกร้า</Text>
                    <FontAwesome name="chevron-right" size={9} color="#ffffff" style={{ marginLeft: 6 }} />
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}

          {!error && coupons.length > 0 && (
            <Text className="text-[11px] font-ibm-bold text-slate-400 text-center mt-2">
              กรอกรหัสคูปองในหน้าตะกร้าสินค้าตอนชำระเงินเพื่อรับส่วนลด
            </Text>
          )}
        </ScrollView>
      )}
    </View>
  );
}
