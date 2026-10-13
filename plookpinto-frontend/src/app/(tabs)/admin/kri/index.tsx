import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { adminKriDashboard, type AdminKriDashboardOutput, type KriGroup } from '../../../../lib/api/finance';
import { formatThaiDateShort } from '../../../../lib/labels';

/** DESIGN-V3 A16 / C.10 (FE-5): operational KPIs for admin.
 * Targets: handover avg ≤ 120 s, unclaimed rate < 5 %, QC reject rate shown per shop.
 * Every metric can be `null` (no data) and is rendered as "—". */
const HANDOVER_TARGET_SECONDS = 120;
const UNCLAIMED_TARGET_PCT = 5;

const RANGES: { key: number; label: string }[] = [
  { key: 7, label: '7 วัน' },
  { key: 30, label: '30 วัน' },
  { key: 90, label: '90 วัน' },
];

/** Bangkok calendar date `YYYY-MM-DD` offset by `days` (pure UTC arithmetic). */
function bkkDateOffset(days: number): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000 + days * 86400000).toISOString().slice(0, 10);
}

/** Seconds → `mm:ss`; `—` when null. */
function formatMmSs(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Fraction 0..1 → `x.xx%`; `—` when null. */
function formatRate(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(2)}%`;
}

export default function AdminKriScreen() {
  const router = useRouter();
  const [days, setDays] = useState(7);
  const [group, setGroup] = useState<KriGroup>('day');
  const [data, setData] = useState<AdminKriDashboardOutput | null>(null);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const fetchKri = useCallback(async () => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const result = await adminKriDashboard({
        p_from: bkkDateOffset(-(days - 1)),
        p_to: bkkDateOffset(0),
        p_group: group,
      });
      setData(result);
    } catch {
      setData(null);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, [days, group]);

  useEffect(() => {
    fetchKri();
  }, [fetchKri]);

  const header = (
    <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
      <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
        <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
      </TouchableOpacity>
      <View className="flex-row items-center">
        <FontAwesome name="line-chart" size={18} color="#5b8c4d" />
        <Text className="font-ibm-bold text-base text-slate-800 ml-2">ตัวชี้วัด KRI</Text>
      </View>
      <View className="w-14" />
    </View>
  );

  const controls = (
    <View className="px-4 pt-4 pb-2">
      <View className="flex-row mb-2" style={{ gap: 8 }}>
        {RANGES.map((r) => (
          <TouchableOpacity
            key={r.key}
            onPress={() => setDays(r.key)}
            className={`flex-1 py-2.5 rounded-xl border items-center ${days === r.key ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
          >
            <Text className={`font-ibm-bold text-xs ${days === r.key ? 'text-white' : 'text-slate-500'}`}>{r.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View className="flex-row" style={{ gap: 8 }}>
        {(['day', 'week'] as KriGroup[]).map((g) => (
          <TouchableOpacity
            key={g}
            onPress={() => setGroup(g)}
            className={`flex-1 py-2 rounded-xl border items-center ${group === g ? 'bg-slate-700 border-slate-700' : 'bg-white border-slate-200'}`}
          >
            <Text className={`font-ibm-bold text-xs ${group === g ? 'text-white' : 'text-slate-500'}`}>
              {g === 'day' ? 'รายวัน' : 'รายสัปดาห์'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  if (isFetching && !data) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        {header}
        {controls}
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      </View>
    );
  }

  if (loadError || !data) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        {header}
        {controls}
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดตัวชี้วัดไม่สำเร็จ</Text>
          <TouchableOpacity onPress={fetchKri} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const { handover, unclaimed, qc, series } = data;
  const handoverColor = handover.meets_target === null ? 'slate' : handover.meets_target ? 'emerald' : 'red';
  const unclaimedColor = unclaimed.meets_target === null ? 'slate' : unclaimed.meets_target ? 'emerald' : 'red';

  const toneClass = (tone: string) =>
    tone === 'emerald' ? 'text-emerald-600' : tone === 'red' ? 'text-red-500' : 'text-slate-800';
  const badgeClass = (tone: string) =>
    tone === 'emerald' ? 'bg-emerald-50 border-emerald-100' : tone === 'red' ? 'bg-red-50 border-red-100' : 'bg-slate-50 border-slate-200';
  const badgeText = (meets: boolean | null) => (meets === null ? 'ไม่มีข้อมูล' : meets ? 'ผ่านเป้าหมาย' : 'ไม่ผ่านเป้าหมาย');

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {header}
      {controls}
      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <Text className="font-ibm text-[10px] text-slate-400 mb-3">
          ช่วง {formatThaiDateShort(data.range.from)} – {formatThaiDateShort(data.range.to)} · จัดกลุ่ม{group === 'day' ? 'รายวัน' : 'รายสัปดาห์'}
        </Text>

        {/* เวลาส่งมอบเฉลี่ย */}
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
          <View className="flex-row items-center justify-between mb-2">
            <Text className="font-ibm-bold text-sm text-slate-800">เวลาส่งมอบเฉลี่ย</Text>
            <View className={`border rounded-lg px-2 py-0.5 ${badgeClass(handoverColor)}`}>
              <Text className={`font-ibm-bold text-[10px] ${toneClass(handoverColor)}`}>{badgeText(handover.meets_target)}</Text>
            </View>
          </View>
          <Text className={`font-ibm-bold text-3xl ${toneClass(handoverColor)}`}>{formatMmSs(handover.avg_seconds)}</Text>
          <Text className="font-ibm text-[11px] text-slate-500 mt-1">
            เป้าหมาย ≤ {formatMmSs(handover.target_seconds || HANDOVER_TARGET_SECONDS)} นาที · มัธยฐาน {formatMmSs(handover.median_seconds)} · {handover.samples} รายการ
          </Text>
          <Text className="font-ibm text-[10px] text-slate-400 mt-1">วัดจากเวลาที่กดถึงแล้ว จนถึงเวลารับสินค้า</Text>
        </View>

        {/* อัตราสินค้าตกค้าง */}
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
          <View className="flex-row items-center justify-between mb-2">
            <Text className="font-ibm-bold text-sm text-slate-800">อัตราไม่ได้มารับ (ตกค้าง)</Text>
            <View className={`border rounded-lg px-2 py-0.5 ${badgeClass(unclaimedColor)}`}>
              <Text className={`font-ibm-bold text-[10px] ${toneClass(unclaimedColor)}`}>{badgeText(unclaimed.meets_target)}</Text>
            </View>
          </View>
          <Text className={`font-ibm-bold text-3xl ${toneClass(unclaimedColor)}`}>{formatRate(unclaimed.rate)}</Text>
          <Text className="font-ibm text-[11px] text-slate-500 mt-1">
            เป้าหมาย &lt; {UNCLAIMED_TARGET_PCT}% · ไม่ได้มารับ {unclaimed.unclaimed} / จัดการแล้ว {unclaimed.handled} รายการ
          </Text>
        </View>

        {/* อัตราตีกลับ QC */}
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <Text className="font-ibm-bold text-sm text-slate-800 mb-2">อัตราตีกลับของ QC</Text>
          <Text className="font-ibm-bold text-3xl text-slate-800">{formatRate(qc.reject_rate)}</Text>
          <Text className="font-ibm text-[11px] text-slate-500 mt-1">
            ตีกลับ {qc.rejected_qty.toLocaleString()} / ตรวจทั้งหมด {(qc.accepted_qty + qc.rejected_qty).toLocaleString()} ชิ้น
          </Text>
          <View className="mt-3 border-t border-slate-100 pt-3">
            {qc.by_shop.length === 0 ? (
              <Text className="font-ibm text-xs text-slate-400">ไม่มีข้อมูลรายร้านค้า</Text>
            ) : (
              qc.by_shop.map((shop) => (
                <View key={shop.shop_id} className="flex-row items-center justify-between py-1.5">
                  <View className="flex-1 pr-3">
                    <Text className="font-ibm-bold text-xs text-slate-700" numberOfLines={1}>{shop.shop_name}</Text>
                    <Text className="font-ibm text-[10px] text-slate-400">{shop.records} ครั้ง · ตีกลับ {shop.rejected_qty} ชิ้น</Text>
                  </View>
                  <Text className="font-ibm-bold text-xs text-slate-700">{formatRate(shop.reject_rate)}</Text>
                </View>
              ))
            )}
          </View>
        </View>

        <Text className="font-ibm-bold text-sm text-slate-800 mb-2">แนวโน้มตามช่วงเวลา</Text>
        {series.length === 0 ? (
          <View className="bg-white rounded-xl border border-slate-200 p-6 items-center">
            <Text className="font-ibm text-xs text-slate-400">ไม่มีข้อมูลในช่วงนี้</Text>
          </View>
        ) : (
          <View className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            {series.map((point, idx) => (
              <View key={point.period} className={`p-3.5 ${idx > 0 ? 'border-t border-slate-100' : ''}`}>
                <Text className="font-ibm-bold text-xs text-slate-700 mb-1">
                  {group === 'week' ? `สัปดาห์ของ ${formatThaiDateShort(point.period)}` : formatThaiDateShort(point.period)}
                </Text>
                <Text className="font-ibm text-[11px] text-slate-500">
                  ส่งมอบเฉลี่ย {formatMmSs(point.handover_avg_seconds)} ({point.handover_samples} รายการ) · ตกค้าง {formatRate(point.unclaimed_rate)} ({point.unclaimed}/{point.handled})
                </Text>
                <Text className="font-ibm text-[11px] text-slate-500 mt-0.5">
                  QC ตีกลับ {formatRate(point.qc_reject_rate)} (ผ่าน {point.qc_accepted} / ตีกลับ {point.qc_rejected})
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
