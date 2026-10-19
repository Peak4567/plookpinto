import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { staffPackList, type StaffPackListOutput } from '../../../../lib/api/staff';
import { toThaiMessage } from '../../../../lib/errors';

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

function shiftDate(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function formatThaiDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${THAI_MONTHS[m - 1]} ${y + 543}`;
}

/** Pack list for a pickup day: totals per product and per shop. Buyer data is never returned. */
export default function StaffPackListScreen() {
  const router = useRouter();
  const [date, setDate] = useState<string | null>(null);
  const [data, setData] = useState<StaffPackListOutput | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const requestSeqRef = useRef(0);

  const load = useCallback(
    async (targetDate: string | null) => {
      const requestId = ++requestSeqRef.current;
      setLoading(true);
      try {
        const res = await staffPackList(targetDate);
        if (requestId === requestSeqRef.current) {
          setData(res);
          setLoadError(false);
        }
      } catch (err) {
        if (requestId === requestSeqRef.current) {
          setLoadError(true);
          Alert.alert('ผิดพลาด', toThaiMessage(err));
        }
      } finally {
        if (requestId === requestSeqRef.current) setLoading(false);
      }
    },
    []
  );

  useFocusEffect(
    useCallback(() => {
      void load(date);
    }, [date, load])
  );

  const currentDate = data?.date ?? date ?? '';

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-3 border-b border-slate-100">
        <View className="flex-row items-center justify-between">
          <TouchableOpacity onPress={() => router.back()} className="flex-row items-center" accessibilityRole="button" accessibilityLabel="กลับ">
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
            <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
          </TouchableOpacity>
          <Text className="font-ibm-bold text-base text-slate-800">รายการแพ็ก</Text>
          <View style={{ width: 50 }} />
        </View>
        <View className="flex-row items-center justify-between mt-3">
          <TouchableOpacity
            onPress={() => setDate(shiftDate(currentDate, -1))}
            disabled={!currentDate}
            className="w-10 h-10 items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="วันก่อนหน้า"
          >
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          </TouchableOpacity>
          <Text className="font-ibm-bold text-sm text-slate-800">{currentDate ? formatThaiDate(currentDate) : 'กำลังโหลด...'}</Text>
          <TouchableOpacity
            onPress={() => setDate(shiftDate(currentDate, 1))}
            disabled={!currentDate}
            className="w-10 h-10 items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="วันถัดไป"
          >
            <FontAwesome name="chevron-right" size={16} color="#5b8c4d" />
          </TouchableOpacity>
        </View>
        {date !== null && (
          <TouchableOpacity onPress={() => setDate(null)} className="self-center -mt-1 mb-1">
            <Text className="font-ibm text-[11px] text-[#5b8c4d]">กลับไปวันนี้</Text>
          </TouchableOpacity>
        )}
      </View>

      {!data && loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      ) : !data ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดรายการไม่สำเร็จ</Text>
          <TouchableOpacity onPress={() => void load(date)} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load(date)} tintColor="#5b8c4d" />}
        >
          {loadError && (
            <View className="bg-red-50 border border-red-200 rounded-xl p-3 mb-3">
              <Text className="font-ibm-bold text-xs text-red-600">รีเฟรชไม่สำเร็จ แสดงข้อมูลล่าสุดที่โหลดได้</Text>
            </View>
          )}

          <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
            <Text className="font-ibm-bold text-xs text-slate-500">ออเดอร์ทั้งหมดของวันนี้</Text>
            <Text className="font-ibm-bold text-2xl text-slate-900 mt-1">{data.total_orders}</Text>
          </View>

          {data.total_orders === 0 ? (
            <View className="items-center py-16">
              <FontAwesome name="inbox" size={28} color="#94a3b8" />
              <Text className="font-ibm-bold text-sm text-slate-500 mt-3">ไม่มีออเดอร์รับที่โรงเรียนในวันนี้</Text>
            </View>
          ) : (
            <>
              <Text className="font-ibm-bold text-sm text-slate-800 mb-2">รวมตามร้านค้า</Text>
              <View className="bg-white rounded-xl border border-slate-200 mb-4">
                {data.by_shop.map((s, idx) => (
                  <View
                    key={`shop-${s.shop_id ?? 'none'}-${idx}`}
                    className={`flex-row items-center justify-between px-4 py-3 ${idx > 0 ? 'border-t border-slate-100' : ''}`}
                  >
                    <Text className="font-ibm-bold text-sm text-slate-700 flex-1 mr-2" numberOfLines={1}>
                      {s.shop_name ?? 'ไม่ระบุร้าน'}
                    </Text>
                    <Text className="font-ibm-bold text-sm text-[#5b8c4d]">{s.total_qty} ชิ้น</Text>
                  </View>
                ))}
              </View>

              <Text className="font-ibm-bold text-sm text-slate-800 mb-2">รวมตามสินค้า</Text>
              {data.by_product.map((p, idx) => (
                <View
                  key={`prod-${p.product_id}-${p.shop_id ?? 'none'}-${idx}`}
                  className="bg-white rounded-xl border border-slate-200 p-4 mb-2"
                >
                  <View className="flex-row items-start justify-between">
                    <View className="flex-1 mr-3">
                      <Text className="font-ibm-bold text-sm text-slate-900" numberOfLines={2}>{p.product_name}</Text>
                      <Text className="font-ibm text-[11px] text-slate-500 mt-0.5" numberOfLines={1}>
                        {p.shop_name ?? 'ไม่ระบุร้าน'} · {p.order_count} ออเดอร์
                      </Text>
                    </View>
                    <Text className="font-ibm-bold text-lg text-[#5b8c4d]">×{p.total_qty}</Text>
                  </View>
                  <Text className="font-ibm text-[11px] text-slate-400 mt-1">รับเข้าจุดรับแล้ว {p.received_qty} ชิ้น</Text>
                </View>
              ))}
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}
