import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { adminSalesSummary } from '../../../../lib/api/admin';
import { toThaiMessage } from '../../../../lib/errors';
import type { AdminSalesSummaryOutput } from '../../../../types/api';

type RangeKey = 7 | 30 | 90;
const RANGES: { key: RangeKey; label: string }[] = [
  { key: 7, label: '7 วัน' },
  { key: 30, label: '30 วัน' },
  { key: 90, label: '90 วัน' },
];

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function AdminSalesScreen() {
  const router = useRouter();
  const [range, setRange] = useState<RangeKey>(30);
  const [isFetching, setIsFetching] = useState(true);
  const [summary, setSummary] = useState<AdminSalesSummaryOutput | null>(null);

  const fetchSummary = useCallback(async (days: RangeKey) => {
    setIsFetching(true);
    try {
      const to = new Date();
      const from = new Date();
      from.setDate(from.getDate() - (days - 1));
      const data = await adminSalesSummary({
        p_from: toDateStr(from),
        p_to: toDateStr(to),
        p_group: days > 60 ? 'month' : 'day',
      });
      setSummary(data);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
      setSummary(null);
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchSummary(range);
  }, [range, fetchSummary]);

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="bar-chart" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">รายงานสรุปยอดขาย</Text>
        </View>
        <View className="w-14" />
      </View>

      <View className="flex-row px-4 pt-4 pb-2" style={{ gap: 8 }}>
        {RANGES.map((r) => (
          <TouchableOpacity
            key={r.key}
            onPress={() => setRange(r.key)}
            className={`flex-1 py-2.5 rounded-xl border items-center ${range === r.key ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
          >
            <Text className={`font-ibm-bold text-xs ${range === r.key ? 'text-white' : 'text-slate-500'}`}>{r.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {isFetching ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      ) : !summary ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดรายงานไม่สำเร็จ</Text>
          <TouchableOpacity onPress={() => fetchSummary(range)} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <View className="flex-row flex-wrap justify-between">
            {[
              { label: 'คำสั่งซื้อ', value: summary.totals.orders.toLocaleString(), icon: 'shopping-cart', color: '#3b82f6' },
              { label: 'ยอดขายรวม (Gross)', value: `฿${summary.totals.gross.toLocaleString()}`, icon: 'money', color: '#10b981' },
              { label: 'ส่วนลด', value: `฿${summary.totals.discount.toLocaleString()}`, icon: 'tag', color: '#f59e0b' },
              { label: 'คืนเงิน', value: `฿${summary.totals.refunded.toLocaleString()}`, icon: 'undo', color: '#dc2626' },
              { label: 'ยอดสุทธิ (Net)', value: `฿${summary.totals.net.toLocaleString()}`, icon: 'line-chart', color: '#059669' },
              { label: 'ชำระด้วยกระเป๋าเงิน', value: `฿${summary.totals.wallet_paid.toLocaleString()}`, icon: 'credit-card', color: '#8b5cf6' },
              { label: 'ชำระด้วยพร้อมเพย์', value: `฿${summary.totals.promptpay_paid.toLocaleString()}`, icon: 'qrcode', color: '#0ea5e9' },
              { label: 'เติมเงินเข้าระบบ', value: `฿${summary.totals.topups.toLocaleString()}`, icon: 'plus-circle', color: '#14b8a6' },
            ].map((stat) => (
              <View key={stat.label} className="bg-white w-[48%] p-4 rounded-xl mb-4 border border-slate-200">
                <FontAwesome name={stat.icon as any} size={16} color={stat.color} />
                <Text className="font-ibm-bold text-[10px] text-slate-500 mt-2 mb-0.5">{stat.label}</Text>
                <Text className="font-ibm-bold text-base text-slate-800">{stat.value}</Text>
              </View>
            ))}
          </View>

          <Text className="font-ibm-bold text-sm text-slate-800 mb-2 mt-2">ยอดขายตามร้านค้า</Text>
          <View className="bg-white rounded-xl border border-slate-200 overflow-hidden mb-6">
            {summary.by_shop.length === 0 ? (
              <Text className="font-ibm text-xs text-slate-400 p-4 text-center">ไม่มีข้อมูล</Text>
            ) : (
              summary.by_shop.map((shop, idx) => (
                <View
                  key={shop.shop_id}
                  className={`p-3.5 flex-row items-center justify-between ${idx > 0 ? 'border-t border-slate-100' : ''}`}
                >
                  <View className="flex-1 pr-2">
                    <Text className="font-ibm-bold text-xs text-slate-800" numberOfLines={1}>{shop.shop_name}</Text>
                    <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">{shop.orders} คำสั่งซื้อ</Text>
                  </View>
                  <View className="items-end">
                    <Text className="font-ibm-bold text-xs text-[#5b8c4d]">฿{shop.net.toLocaleString()}</Text>
                    {shop.refunded > 0 && (
                      <Text className="font-ibm text-[10px] text-red-400">คืนเงิน ฿{shop.refunded.toLocaleString()}</Text>
                    )}
                  </View>
                </View>
              ))
            )}
          </View>

          <Text className="font-ibm-bold text-sm text-slate-800 mb-2">แนวโน้มรายช่วงเวลา</Text>
          <View className="bg-white rounded-xl border border-slate-200 overflow-hidden mb-6">
            {summary.series.length === 0 ? (
              <Text className="font-ibm text-xs text-slate-400 p-4 text-center">ไม่มีข้อมูล</Text>
            ) : (
              summary.series.map((row, idx) => (
                <View
                  key={row.period}
                  className={`p-3 flex-row items-center justify-between ${idx > 0 ? 'border-t border-slate-100' : ''}`}
                >
                  <Text className="font-ibm text-xs text-slate-600">{row.period}</Text>
                  <Text className="font-ibm text-[10px] text-slate-400">{row.orders} คำสั่งซื้อ</Text>
                  <Text className="font-ibm-bold text-xs text-[#5b8c4d]">฿{row.net.toLocaleString()}</Text>
                </View>
              ))
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}
