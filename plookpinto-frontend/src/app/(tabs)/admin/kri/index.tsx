import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { type AdminKriDashboardOutput, adminKriDashboard, type KriGroup } from '../../../../lib/api/kri';
import { toThaiMessage } from '../../../../lib/errors';

/** KRI การรับสินค้า (PORT-V3-PLAN §3.10): เวลาส่งมอบ ≤ 2 นาที, อัตราไม่มารับ < 5%, อัตราตีกลับ QC (ไม่มีเป้า). */

const RANGES: { days: number; label: string }[] = [
  { days: 7, label: '7 วัน' },
  { days: 30, label: '30 วัน' },
  { days: 90, label: '90 วัน' },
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

/** `YYYY-MM-DD` → `D/M` for compact series rows. */
function shortPeriod(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${Number(d)}/${Number(m)}`;
}

function MeetsBadge({ meets }: { meets: boolean | null }) {
  if (meets === null) {
    return (
      <View className="bg-slate-100 rounded-full px-2.5 py-1">
        <Text className="font-ibm-bold text-[10px] text-slate-500">ไม่มีข้อมูล</Text>
      </View>
    );
  }
  return meets ? (
    <View className="bg-emerald-50 rounded-full px-2.5 py-1">
      <Text className="font-ibm-bold text-[10px] text-emerald-700">ผ่านเป้า</Text>
    </View>
  ) : (
    <View className="bg-red-50 rounded-full px-2.5 py-1">
      <Text className="font-ibm-bold text-[10px] text-red-600">ไม่ผ่านเป้า</Text>
    </View>
  );
}

function KpiCard({
  title,
  icon,
  value,
  caption,
  badge,
  children,
}: {
  title: string;
  icon: React.ComponentProps<typeof FontAwesome>['name'];
  value: string;
  caption: string;
  badge?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
      <View className="flex-row items-center justify-between mb-2">
        <View className="flex-row items-center flex-1 pr-2">
          <FontAwesome name={icon} size={14} color="#5b8c4d" />
          <Text className="font-ibm-bold text-xs text-slate-700 ml-2 flex-1">{title}</Text>
        </View>
        {badge}
      </View>
      <Text className="font-ibm-bold text-2xl text-slate-800">{value}</Text>
      <Text className="font-ibm text-[10px] text-slate-400 mt-1">{caption}</Text>
      {children}
    </View>
  );
}

export default function AdminKriScreen() {
  const router = useRouter();
  const [days, setDays] = useState(7);
  const [group, setGroup] = useState<KriGroup>('day');
  const [data, setData] = useState<AdminKriDashboardOutput | null>(null);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchKri = useCallback(async () => {
    setIsFetching(true);
    setLoadError(null);
    try {
      const result = await adminKriDashboard({
        p_from: bkkDateOffset(-(days - 1)),
        p_to: bkkDateOffset(0),
        p_group: group,
      });
      setData(result);
    } catch (err) {
      setData(null);
      setLoadError(toThaiMessage(err));
    } finally {
      setIsFetching(false);
    }
  }, [days, group]);

  useEffect(() => {
    fetchKri();
  }, [fetchKri]);

  const header = (
    <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
      <TouchableOpacity onPress={() => router.back()} className="flex-row items-center" accessibilityRole="button" accessibilityLabel="กลับ">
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
            key={r.days}
            onPress={() => setDays(r.days)}
            accessibilityRole="button"
            accessibilityState={{ selected: days === r.days }}
            className={`flex-1 py-2.5 rounded-xl border items-center ${days === r.days ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
          >
            <Text className={`font-ibm-bold text-xs ${days === r.days ? 'text-white' : 'text-slate-500'}`}>{r.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View className="flex-row" style={{ gap: 8 }}>
        {(['day', 'week'] as KriGroup[]).map((g) => (
          <TouchableOpacity
            key={g}
            onPress={() => setGroup(g)}
            accessibilityRole="button"
            accessibilityState={{ selected: group === g }}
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

  if (!data) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        {header}
        {controls}
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={26} color="#ef4444" />
          <Text className="font-ibm-bold text-sm text-slate-700 mt-3">โหลดข้อมูล KRI ไม่สำเร็จ</Text>
          {loadError && <Text className="font-ibm text-xs text-slate-500 mt-2 text-center">{loadError}</Text>}
          <TouchableOpacity onPress={fetchKri} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5" accessibilityRole="button">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const { handover, unclaimed, qc, series } = data;
  const handoverTargetLabel = `เป้า ≤ ${Math.round(handover.target_seconds / 60)} นาที`;
  const unclaimedTargetPct = Math.round(unclaimed.target_rate * 10000) / 100;

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {header}
      {controls}

      <ScrollView className="flex-1" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {isFetching && (
          <Text className="font-ibm text-[10px] text-slate-400 mb-2">กำลังรีเฟรชข้อมูล...</Text>
        )}
        {loadError && (
          <Text className="font-ibm text-[10px] text-red-500 mb-2">รีเฟรชไม่สำเร็จ แสดงข้อมูลชุดก่อนหน้า: {loadError}</Text>
        )}

        <Text className="font-ibm text-[10px] text-slate-400 mb-3">
          ช่วง {data.range.from} ถึง {data.range.to} (เวลาไทย) · จัดกลุ่ม{data.range.group === 'day' ? 'รายวัน' : 'รายสัปดาห์'}
        </Text>

        <KpiCard
          title="เวลาส่งมอบที่โรงเรียน (เฉลี่ย)"
          icon="clock-o"
          value={formatMmSs(handover.avg_seconds)}
          caption={`${handoverTargetLabel} · จากการแจ้งถึง → ส่งมอบ · มัธยฐาน ${formatMmSs(handover.median_seconds)} · ${handover.samples} รายการ`}
          badge={<MeetsBadge meets={handover.meets_target} />}
        />

        <KpiCard
          title="อัตราไม่มารับสินค้า"
          icon="user-times"
          value={formatRate(unclaimed.rate)}
          caption={`เป้า < ${unclaimedTargetPct}% · ${unclaimed.unclaimed} จาก ${unclaimed.handled} รายการที่มีผลลัพธ์`}
          badge={<MeetsBadge meets={unclaimed.meets_target} />}
        />

        <KpiCard
          title="อัตราตีกลับจากการตรวจรับ (QC)"
          icon="check-square-o"
          value={formatRate(qc.reject_rate)}
          caption={`รับ ${qc.accepted_qty} ชิ้น · ตีกลับ ${qc.rejected_qty} ชิ้น (ไม่มีเป้าหมายกำหนดไว้)`}
        >
          {qc.by_shop.length > 0 && (
            <View className="mt-3 border-t border-slate-100 pt-2">
              <Text className="font-ibm-bold text-[11px] text-slate-600 mb-1.5">รายร้าน</Text>
              {qc.by_shop.map((s) => (
                <View key={`${s.shop_id ?? 'none'}`} className="flex-row items-center py-1.5">
                  <Text className="font-ibm text-xs text-slate-700 flex-1 pr-2" numberOfLines={1}>
                    {s.shop_name ?? 'ไม่ระบุร้าน'}
                  </Text>
                  <Text className="font-ibm text-[10px] text-slate-400 mr-3">
                    {s.accepted_qty}/{s.rejected_qty}
                  </Text>
                  <Text className="font-ibm-bold text-xs text-slate-800" style={{ minWidth: 56, textAlign: 'right' }}>
                    {formatRate(s.reject_rate)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </KpiCard>

        <View className="bg-white rounded-xl border border-slate-200 p-4 mt-1 mb-6">
          <Text className="font-ibm-bold text-sm text-slate-800 mb-3">แนวโน้มรายช่วง</Text>
          {series.length === 0 ? (
            <Text className="font-ibm text-xs text-slate-400">ไม่มีข้อมูลในช่วงนี้</Text>
          ) : (
            <>
              <View className="flex-row pb-2 border-b border-slate-100">
                <Text className="font-ibm-bold text-[10px] text-slate-500 flex-1">ช่วง</Text>
                <Text className="font-ibm-bold text-[10px] text-slate-500 w-16 text-right">ส่งมอบ</Text>
                <Text className="font-ibm-bold text-[10px] text-slate-500 w-16 text-right">ไม่มารับ</Text>
                <Text className="font-ibm-bold text-[10px] text-slate-500 w-16 text-right">ตีกลับ QC</Text>
              </View>
              {series.map((p) => (
                <View key={p.period} className="flex-row py-2 border-b border-slate-50">
                  <Text className="font-ibm text-xs text-slate-700 flex-1">{shortPeriod(p.period)}</Text>
                  <Text className="font-ibm text-xs text-slate-700 w-16 text-right">
                    {p.handover_samples > 0 ? formatMmSs(p.handover_avg_seconds) : '—'}
                  </Text>
                  <Text className="font-ibm text-xs text-slate-700 w-16 text-right">{formatRate(p.unclaimed_rate)}</Text>
                  <Text className="font-ibm text-xs text-slate-700 w-16 text-right">{formatRate(p.qc_reject_rate)}</Text>
                </View>
              ))}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
