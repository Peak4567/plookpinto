import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { staffListPickupOrders, type StaffPickupCounts } from '../../../lib/api/staff';
import { formatThaiDateLong } from '../../../lib/labels';

/** Staff home: day summary counts (from `staff_list_pickup_orders().counts`) and entry points. */
export default function StaffHomeScreen() {
  const router = useRouter();
  const [counts, setCounts] = useState<StaffPickupCounts | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      // Counts ignore filters; a 1-row page keeps the payload small.
      const res = await staffListPickupOrders({ p_limit: 1 });
      setCounts(res.counts);
      setDate(res.date);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const tiles: { key: keyof StaffPickupCounts; label: string; color: string; bg: string }[] = [
    { key: 'paid', label: 'รอแพ็ก', color: 'text-sky-700', bg: 'bg-sky-50 border-sky-200' },
    { key: 'ready_for_pickup', label: 'พร้อมรับ', color: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200' },
    { key: 'picked_up', label: 'รับแล้ว', color: 'text-[#5b8c4d]', bg: 'bg-[#f1f7ec] border-[#c9dfbb]' },
    { key: 'unclaimed', label: 'ไม่มารับ', color: 'text-orange-700', bg: 'bg-orange-50 border-orange-200' },
  ];

  const actions: { id: number; title: string; subtitle: string; icon: any; href: string }[] = [
    { id: 1, title: 'รายการรับสินค้าวันนี้', subtitle: 'ส่งมอบ / พร้อมรับ / เลื่อนรอบ', icon: 'id-badge', href: '/staff/pickup' },
    { id: 2, title: 'ใบแพ็กสินค้า', subtitle: 'รวมจำนวนสินค้าที่ต้องแพ็กตามวัน', icon: 'cubes', href: '/staff/pack-list' },
    { id: 3, title: 'ตรวจรับ / ตีกลับสินค้า', subtitle: 'บันทึกผลตรวจรับและรูปหลักฐาน', icon: 'check-square-o', href: '/staff/qc' },
  ];

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="flex-1 text-center font-ibm-bold text-lg text-slate-800 mr-10">งานหน้างาน</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <View className="mx-4 mt-5">
          <Text className="font-ibm-bold text-sm text-slate-500">วันนี้</Text>
          <Text className="font-ibm-bold text-base text-slate-800 mt-0.5">
            {date ? formatThaiDateLong(date) : '—'}
          </Text>
        </View>

        {loading ? (
          <View className="items-center mt-10">
            <ActivityIndicator size="small" color="#5b8c4d" />
          </View>
        ) : loadError || !counts ? (
          <View className="mx-4 mt-4 bg-red-50 border border-red-200 rounded-xl p-3.5 flex-row items-center justify-between">
            <Text className="flex-1 text-xs font-ibm-bold text-red-600 mr-2">
              โหลดสรุปงานวันนี้ไม่สำเร็จ กรุณาลองใหม่
            </Text>
            <TouchableOpacity onPress={() => void load()} className="bg-red-100 rounded-lg px-3 py-1.5">
              <Text className="text-xs font-ibm-bold text-red-600">ลองใหม่</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View className="mx-4 mt-4 flex-row flex-wrap" style={{ gap: 10 }}>
            {tiles.map((tile) => (
              <View
                key={tile.key}
                className={`rounded-xl border p-3.5 ${tile.bg}`}
                style={{ width: '48%' }}
              >
                <Text className={`text-2xl font-ibm-bold ${tile.color}`}>{counts[tile.key]}</Text>
                <Text className="text-xs font-ibm-bold text-slate-600 mt-1">{tile.label}</Text>
              </View>
            ))}
          </View>
        )}

        <View className="mx-4 mt-6" style={{ gap: 12 }}>
          {actions.map((item) => (
            <Link key={item.id} href={item.href as any} asChild>
              <TouchableOpacity className="bg-white rounded-xl border border-slate-200 p-4 flex-row items-center active:bg-slate-50">
                <View className="w-12 h-12 rounded-full bg-[#e2edd9] items-center justify-center">
                  <FontAwesome name={item.icon} size={20} color="#5b8c4d" />
                </View>
                <View className="flex-1 ml-3">
                  <Text className="font-ibm-bold text-base text-slate-800">{item.title}</Text>
                  <Text className="font-ibm text-xs text-slate-500 mt-0.5">{item.subtitle}</Text>
                </View>
                <FontAwesome name="chevron-right" size={14} color="#b1c2a3" />
              </TouchableOpacity>
            </Link>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
