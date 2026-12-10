import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { describeCouponDiscount, listMyCoupons, type Coupon } from '../../../lib/api/coupons';
import { toThaiMessage } from '../../../lib/errors';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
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
    <View className="flex-1 bg-page">
      <ScreenHeader title={'คูปองของฉัน'}/>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 60 }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={colors.brand} />}
        >
          {error ? (
            <View className="bg-white rounded-card border border-red-100 p-6 items-center">
              <Ionicons name="alert-circle-outline" size={24} color={colors.sale} />
              <Text className="text-small font-kanit-medium text-ink-2 mt-2 text-center">{error}</Text>
              <TouchableOpacity
                onPress={() => {
                  setIsLoading(true);
                  load();
                }}
                className="mt-4 bg-brand rounded-card px-5 py-2"
              >
                <Text className="text-small font-kanit-medium text-white">ลองอีกครั้ง</Text>
              </TouchableOpacity>
            </View>
          ) : coupons.length === 0 ? (
            <View className="bg-white rounded-card border border-dashed border-line p-8 items-center">
              <Ionicons name="ticket-outline" size={26} color={colors.ink4} />
              <Text className="text-small font-kanit-medium text-ink-3 mt-2 text-center">
                ตอนนี้ยังไม่มีคูปองสำหรับคุณ
              </Text>
            </View>
          ) : (
            coupons.map((c) => (
              <View key={c.id} className="bg-white rounded-card border border-line p-4 mb-3 flex-row">
                <View className="mr-3 items-center justify-center">
                  <Ionicons name="ticket-outline" size={24} color={colors.warn} />
                </View>
                <View className="flex-1">
                  <Text className="text-body font-kanit-medium text-ink">{describeCouponDiscount(c)}</Text>
                  {c.min_order_amount > 0 && (
                    <Text className="text-caption font-kanit-medium text-ink-3 mt-1">
                      เมื่อซื้อขั้นต่ำ ฿{Number(c.min_order_amount).toLocaleString('th-TH')}
                    </Text>
                  )}
                  <View className="flex-row items-center justify-between mt-2.5">
                    <View className="border border-dashed rounded-card px-2 py-1 border-amber-500">
                      <Text className="text-caption font-kanit-medium text-warn">{c.code}</Text>
                    </View>
                    <Text className="text-caption font-kanit-medium text-ink-3">
                      หมดเขต {new Date(c.expires_at).toLocaleDateString('th-TH')}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => router.push('/cart' as any)}
                    accessibilityRole="button"
                    className="mt-3 self-end flex-row items-center bg-brand rounded-card px-3 py-1.5"
                  >
                    <Text className="text-caption font-kanit-medium text-white">ไปที่ตะกร้า</Text>
                    <Ionicons name="chevron-forward" size={9} color={colors.card} style={{ marginLeft: 6 }} />
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}

          {!error && coupons.length > 0 && (
            <Text className="text-caption font-kanit-medium text-ink-3 text-center mt-2">
              กรอกรหัสคูปองในหน้าตะกร้าสินค้าตอนชำระเงินเพื่อรับส่วนลด
            </Text>
          )}
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
