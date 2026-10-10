import { FontAwesome } from '@expo/vector-icons';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, DimensionValue, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { toThaiMessage } from '../../../lib/errors';
import { sellerSalesSummary } from '../../../lib/api/seller';
import type { SellerSalesSummaryOutput } from '../../../types/api';

type RangeKey = '7' | '30' | '90';
const RANGES: { key: RangeKey; label: string; days: number }[] = [
  { key: '7', label: '7 วัน', days: 7 },
  { key: '30', label: '30 วัน', days: 30 },
  { key: '90', label: '90 วัน', days: 90 },
];

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function IncomeScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const [range, setRange] = useState<RangeKey>('30');
  const [summary, setSummary] = useState<SellerSalesSummaryOutput | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setHasError(false);
    try {
      const days = RANGES.find((r) => r.key === range)?.days ?? 30;
      const to = new Date();
      const from = new Date();
      from.setDate(from.getDate() - (days - 1));
      const data = await sellerSalesSummary({
        p_from: toDateStr(from),
        p_to: toDateStr(to),
        p_group: days > 60 ? 'month' : 'day',
      });
      setSummary(data);
    } catch (error) {
      console.error('ดึงข้อมูลรายได้ล้มเหลว:', error, toThaiMessage(error));
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  }, [range]);

  useFocusEffect(
    useCallback(() => {
      if (status === 'signedIn') load();
    }, [load, status])
  );

  const maxGross = useMemo(() => {
    if (!summary || summary.series.length === 0) return 0;
    return Math.max(...summary.series.map((s) => s.gross), 1);
  }, [summary]);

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
          <Text className="text-xl font-ibm-bold text-[#5b8c4d]">รายได้ของร้าน</Text>
        </View>
        <View className="w-10" />
      </View>

      <View className="flex-row mx-4 mt-4" style={{ gap: 8 }}>
        {RANGES.map((r) => (
          <TouchableOpacity
            key={r.key}
            onPress={() => setRange(r.key)}
            className={`flex-1 py-2 rounded-xl border items-center ${
              range === r.key ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'
            }`}
          >
            <Text className={`text-xs font-ibm-bold ${range === r.key ? 'text-white' : 'text-slate-600'}`}>{r.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : hasError || !summary ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-sm font-ibm-bold text-slate-600 text-center mb-4">ไม่สามารถดึงข้อมูลรายได้ได้</Text>
          <TouchableOpacity onPress={load} className="bg-[#5b8c4d] rounded-xl px-6 py-3 active:bg-[#4a733e]">
            <Text className="text-sm font-ibm-bold text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: 120, paddingTop: 16 }}
          showsVerticalScrollIndicator={false}
        >
          <View className="mx-4 bg-[#5b8c4d] rounded-xl p-5">
            <Text className="text-xs font-ibm-bold text-emerald-100 uppercase tracking-wider">
              รายได้สุทธิช่วงที่เลือก
            </Text>
            <Text className="text-3xl font-ibm-bold text-white mt-2">
              ฿{summary.totals.net.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </Text>
            <View className="flex-row justify-between items-center mt-4 pt-4 border-t border-emerald-600/50">
              <View>
                <Text className="text-[10px] font-ibm-bold text-emerald-100">ยอดขายรวม (ก่อนค่าธรรมเนียม)</Text>
                <Text className="text-sm font-ibm-bold text-white mt-0.5">
                  ฿{summary.totals.gross.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </Text>
              </View>
              <View className="items-end">
                <Text className="text-[10px] font-ibm-bold text-emerald-100">ค่าธรรมเนียม ({summary.totals.commission_rate}%)</Text>
                <Text className="text-sm font-ibm-bold text-white mt-0.5">
                  -฿{summary.totals.commission.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </Text>
              </View>
            </View>
          </View>

          <View className="flex-row mx-4 mt-3">
            <View className="flex-1 bg-white rounded-xl border border-slate-200 p-3.5 mr-1.5 items-center">
              <Text className="text-lg font-ibm-bold text-slate-800">{summary.totals.orders}</Text>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">คำสั่งซื้อ</Text>
            </View>
            <View className="flex-1 bg-white rounded-xl border border-slate-200 p-3.5 mx-1.5 items-center">
              <Text className="text-lg font-ibm-bold text-slate-800">{summary.totals.items_sold}</Text>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">สินค้าที่ขายได้</Text>
            </View>
            <View className="flex-1 bg-white rounded-xl border border-slate-200 p-3.5 ml-1.5 items-center">
              <Text className="text-lg font-ibm-bold text-rose-500">
                ฿{summary.totals.refunded.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </Text>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">คืนเงิน</Text>
            </View>
          </View>

          <View className="mx-4 mt-4 bg-amber-50 border border-amber-200 rounded-xl p-3.5">
            <Text className="text-[11px] font-ibm-bold text-amber-700">
              ยอดโอนเข้าบัญชีโดยประมาณ: ฿{summary.totals.estimated_payout.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </Text>
          </View>

          {summary.series.length > 0 && (
            <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 p-4">
              <Text className="text-xs font-ibm-bold text-slate-400 uppercase tracking-wider mb-4">
                กราฟสรุปยอดขายตามช่วงเวลา
              </Text>

              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View className="h-44 flex-row items-end" style={{ paddingHorizontal: 4 }}>
                  {summary.series.map((point, index) => {
                    const heightPct: DimensionValue = maxGross > 0 ? `${Math.max(4, (point.gross / maxGross) * 100)}%` : '4%';
                    return (
                      <View key={point.period} className="items-center justify-end h-full mx-1.5" style={{ width: 36 }}>
                        <Text className="text-[9px] font-ibm-bold text-slate-700 mb-1">
                          {point.gross >= 1000 ? `${(point.gross / 1000).toFixed(1)}k` : Math.round(point.gross)}
                        </Text>
                        <View
                          style={{ height: heightPct }}
                          className={`w-6 rounded-t-lg ${index === summary.series.length - 1 ? 'bg-[#5b8c4d]' : 'bg-[#b1c2a3]'}`}
                        />
                        <Text className="text-[9px] font-ibm-bold text-slate-400 mt-2">{point.period.slice(5)}</Text>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          )}

          <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
            <View className="border-b border-slate-100 p-3.5 bg-slate-50/50">
              <Text className="text-xs font-ibm-bold text-slate-700">สินค้าขายดี</Text>
            </View>
            {summary.top_products.length === 0 ? (
              <View className="p-4 items-center">
                <Text className="text-xs font-ibm-bold text-slate-400">ยังไม่มีข้อมูลการขายในช่วงนี้</Text>
              </View>
            ) : (
              summary.top_products.map((p, index) => (
                <View
                  key={p.product_id}
                  className={`flex-row items-center justify-between p-4 ${
                    index !== summary.top_products.length - 1 ? 'border-b border-slate-100' : ''
                  }`}
                >
                  <View className="flex-1 pr-3">
                    <Text className="text-xs font-ibm-bold text-slate-800" numberOfLines={1}>{p.name}</Text>
                    <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">ขายได้ {p.qty} ชิ้น</Text>
                  </View>
                  <Text className="text-sm font-ibm-bold text-[#5b8c4d]">฿{p.gross.toLocaleString()}</Text>
                </View>
              ))
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}
