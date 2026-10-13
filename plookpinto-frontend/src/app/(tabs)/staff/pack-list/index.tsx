import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';
import { staffPackList, type StaffPackListOutput } from '../../../../lib/api/staff';
import { toThaiMessage } from '../../../../lib/errors';
import { formatThaiDateLong } from '../../../../lib/labels';

/** Adds (`delta` > 0) or subtracts days from a `YYYY-MM-DD` string. */
function shiftDate(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

/** Packing list: total quantity per product for the day's pickup orders (paid / ready_for_pickup). */
export default function StaffPackListScreen() {
  const router = useRouter();
  const [date, setDate] = useState<string | null>(null); // null = server's Bangkok today
  const [grouped, setGrouped] = useState(false);
  const [data, setData] = useState<StaffPackListOutput | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async () => {
      setError(null);
      try {
        const res = await staffPackList({ p_date: date });
        setData(res);
      } catch (err) {
        setError(toThaiMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [date]
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const currentDate = data?.date ?? date ?? '';

  const renderProduct = (p: StaffPackListOutput['by_product'][number]) => (
    <View key={p.product_id} className="bg-white rounded-xl border border-slate-200 p-4 mb-3 flex-row items-center">
      <View className="flex-1 mr-3">
        <Text className="font-ibm-bold text-base text-slate-800" numberOfLines={2}>
          {p.product_name}
        </Text>
        <Text className="font-ibm text-xs text-slate-500 mt-0.5" numberOfLines={1}>
          {p.shop_name ?? 'ไม่ระบุร้าน'} · {p.order_count} ออเดอร์
        </Text>
      </View>
      <View className="items-end">
        <Text className="font-ibm-bold text-4xl text-[#5b8c4d]">{p.total_qty}</Text>
        <Text className="font-ibm text-[10px] text-slate-400">ชิ้น</Text>
      </View>
    </View>
  );

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 border-b border-slate-100">
        <View className="flex-row items-center justify-between">
          <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
            <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
          </TouchableOpacity>
          <Text className="font-ibm-bold text-base text-slate-800">ใบแพ็กสินค้า</Text>
          <View style={{ width: 60 }} />
        </View>

        <View className="flex-row items-center justify-between mt-3">
          <TouchableOpacity
            onPress={() => setDate(shiftDate(currentDate, -1))}
            disabled={!currentDate}
            className="w-10 h-10 items-center justify-center"
          >
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          </TouchableOpacity>
          <Text className="font-ibm-bold text-sm text-slate-800">
            {currentDate ? formatThaiDateLong(currentDate) : 'กำลังโหลด...'}
          </Text>
          <TouchableOpacity
            onPress={() => setDate(shiftDate(currentDate, 1))}
            disabled={!currentDate}
            className="w-10 h-10 items-center justify-center"
          >
            <FontAwesome name="chevron-right" size={16} color="#5b8c4d" />
          </TouchableOpacity>
        </View>
        {date !== null && (
          <TouchableOpacity onPress={() => setDate(null)} className="self-center mt-1">
            <Text className="font-ibm text-[11px] text-[#5b8c4d]">กลับไปวันนี้</Text>
          </TouchableOpacity>
        )}

        <View className="flex-row items-center justify-between mt-4">
          <Text className="font-ibm-bold text-xs text-slate-600">จัดกลุ่มตามร้าน</Text>
          <Switch value={grouped} onValueChange={setGrouped} trackColor={{ true: '#5b8c4d' }} />
        </View>
      </View>

      {loading && data === null ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
              tintColor="#5b8c4d"
            />
          }
        >
          {error && (
            <View className="bg-red-50 border border-red-200 rounded-xl p-3 mb-3 flex-row items-center justify-between">
              <Text className="flex-1 font-ibm-bold text-xs text-red-600 mr-2">{error}</Text>
              <TouchableOpacity onPress={() => void load()} className="bg-red-100 rounded-lg px-3 py-1.5">
                <Text className="font-ibm-bold text-xs text-red-600">ลองใหม่</Text>
              </TouchableOpacity>
            </View>
          )}

          {data && (
            <View className="bg-[#e2edd9] rounded-xl px-4 py-3 mb-4 flex-row items-center justify-between">
              <Text className="font-ibm-bold text-sm text-[#3f6632]">ออเดอร์ทั้งหมด</Text>
              <Text className="font-ibm-bold text-xl text-[#3f6632]">{data.total_orders}</Text>
            </View>
          )}

          {data && data.by_product.length === 0 && (
            <View className="items-center py-20">
              <FontAwesome name="cubes" size={28} color="#94a3b8" />
              <Text className="font-ibm-bold text-sm text-slate-500 mt-3">ไม่มีสินค้าที่ต้องแพ็กในวันนี้</Text>
            </View>
          )}

          {data && data.by_product.length > 0 && !grouped && data.by_product.map(renderProduct)}

          {data &&
            data.by_product.length > 0 &&
            grouped &&
            data.by_shop.map((shop) => {
              const items = data.by_product.filter((p) => p.shop_id === shop.shop_id);
              return (
                <View key={String(shop.shop_id ?? 'none')} className="mb-4">
                  <View className="flex-row items-center justify-between mb-2 px-1">
                    <Text className="font-ibm-bold text-sm text-slate-700">{shop.shop_name ?? 'ไม่ระบุร้าน'}</Text>
                    <Text className="font-ibm-bold text-xs text-[#5b8c4d]">รวม {shop.total_qty} ชิ้น</Text>
                  </View>
                  {items.map(renderProduct)}
                </View>
              );
            })}
        </ScrollView>
      )}
    </View>
  );
}
