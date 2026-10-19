import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { formatPickupDateThai } from '../../../../components/PickupPreviewCard';
import { type ClosedDate, adminRemoveClosedDate, adminSetClosedDate, listClosedDates } from '../../../../lib/api/pickup';
import { toThaiMessage } from '../../../../lib/errors';
import { getPublicSettings } from '../../../../lib/settings';

/** PORT-V3-PLAN §3.2 / BE-1: วันหยุดรับสินค้าที่โรงเรียน. เสาร์-อาทิตย์ไม่ใช่แถวในตาราง (คำนวณจาก weekends_closed). */
const WINDOW_DAYS = 120;
const REASON_MAX = 120;

/** วันที่ตามเวลาไทย + offset วัน (YYYY-MM-DD) — คำนวณด้วย UTC จึงไม่ขึ้นกับ timezone เครื่อง */
function bkkDateOffset(offset: number): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000 + offset * 86400000).toISOString().slice(0, 10);
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function weekdayOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

interface CalendarRow {
  date: string;
  kind: 'closed' | 'weekend' | 'open';
  reason: string | null;
}

export default function AdminClosedDatesScreen() {
  const router = useRouter();
  const [today] = useState(() => bkkDateOffset(0));
  const windowEnd = useMemo(() => bkkDateOffset(WINDOW_DAYS - 1), []);

  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [weekendsClosed, setWeekendsClosed] = useState(true);
  const [closed, setClosed] = useState<ClosedDate[]>([]);

  const [dateInput, setDateInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchAll = useCallback(async () => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const [settings, rows] = await Promise.all([
        getPublicSettings({ force: true }),
        listClosedDates({ from: today, to: windowEnd }),
      ]);
      setWeekendsClosed(settings?.fulfillment?.weekends_closed ?? true);
      setClosed(rows);
    } catch {
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, [today, windowEnd]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const calendar: CalendarRow[] = useMemo(() => {
    const reasonByDate = new Map(closed.map((c) => [c.closed_date, c.reason]));
    const rows: CalendarRow[] = [];
    for (let i = 0; i < WINDOW_DAYS; i++) {
      const date = bkkDateOffset(i);
      const reason = reasonByDate.get(date) ?? null;
      const dow = weekdayOf(date);
      const isWeekend = dow === 0 || dow === 6;
      if (reason !== null) {
        rows.push({ date, kind: 'closed', reason });
      } else if (weekendsClosed && isWeekend) {
        rows.push({ date, kind: 'weekend', reason: null });
      } else {
        rows.push({ date, kind: 'open', reason: null });
      }
    }
    return rows;
  }, [closed, weekendsClosed]);

  // Ref guard: state updates are async, so a fast double tap could otherwise send two requests.
  const closedDateLockRef = useRef(false);

  const handleAdd = async () => {
    if (submitting || closedDateLockRef.current) return;
    const date = dateInput.trim();
    const reason = reasonInput.trim();
    if (!isValidIsoDate(date)) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกวันที่ในรูปแบบ YYYY-MM-DD (เช่น 2026-12-01)');
      return;
    }
    if (date < today) {
      Alert.alert('ข้อผิดพลาด', 'ไม่สามารถกำหนดวันหยุดย้อนหลังได้');
      return;
    }
    if (reason.length < 1 || reason.length > REASON_MAX) {
      Alert.alert('ข้อผิดพลาด', `กรุณากรอกเหตุผล (1-${REASON_MAX} ตัวอักษร)`);
      return;
    }
    closedDateLockRef.current = true;
    setSubmitting(true);
    try {
      const res = await adminSetClosedDate(date, reason);
      setDateInput('');
      setReasonInput('');
      await fetchAll();
      // ออเดอร์ที่จัดรอบไว้ในวันนั้นจะถูกเลื่อนไปรอบถัดไปอัตโนมัติ
      const moved = res.rescheduled_count ?? 0;
      const failed = res.failed_count ?? 0;
      let msg = 'เพิ่มวันหยุดเรียบร้อยแล้ว';
      if (moved > 0) msg += `\nเลื่อนออเดอร์ ${moved} รายการไปรอบถัดไปแล้ว`;
      if (failed > 0) msg += `\nเลื่อนไม่ได้ ${failed} รายการ (รอบถัดไปเต็ม) กรุณากำหนดวันรับเองในหน้าจัดการคำสั่งซื้อ`;
      Alert.alert(failed > 0 ? 'เพิ่มวันหยุดแล้ว (มีรายการต้องจัดการ)' : 'สำเร็จ', msg);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      closedDateLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleRemove = (date: string) => {
    Alert.alert('ยืนยันการลบ', `ลบวันหยุด ${formatPickupDateThai(date)} ใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบ',
        style: 'destructive',
        onPress: async () => {
          if (closedDateLockRef.current) return;
          closedDateLockRef.current = true;
          try {
            await adminRemoveClosedDate(date);
            await fetchAll();
          } catch (err) {
            Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
          } finally {
            closedDateLockRef.current = false;
          }
        },
      },
    ]);
  };

  const header = (
    <View>
      <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
        <Text className="font-ibm-bold text-sm text-slate-800 mb-3">เพิ่มวันหยุด</Text>
        <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">วันที่ (YYYY-MM-DD)</Text>
        <TextInput
          value={dateInput}
          onChangeText={setDateInput}
          placeholder="เช่น 2026-12-01"
          placeholderTextColor="#94a3b8"
          autoCapitalize="none"
          maxLength={10}
          accessibilityLabel="วันที่ปิดรับ"
          className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-3"
        />
        <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เหตุผล (สูงสุด {REASON_MAX} ตัวอักษร)</Text>
        <TextInput
          value={reasonInput}
          onChangeText={setReasonInput}
          placeholder="เช่น วันหยุดปีใหม่"
          placeholderTextColor="#94a3b8"
          maxLength={REASON_MAX}
          accessibilityLabel="เหตุผลที่ปิดรับ"
          className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-4"
        />
        <TouchableOpacity
          onPress={handleAdd}
          disabled={submitting}
          accessibilityRole="button"
          className={`py-3.5 rounded-xl items-center ${submitting ? 'bg-slate-400' : 'bg-[#6b9649]'}`}
        >
          {submitting ? (
            <ActivityIndicator color="white" />
          ) : (
            <Text className="font-ibm-bold text-sm text-white">เพิ่มวันหยุด</Text>
          )}
        </TouchableOpacity>
      </View>
      <Text className="font-ibm-bold text-sm text-slate-800 mb-1">ปฏิทิน {WINDOW_DAYS} วันข้างหน้า</Text>
      <Text className="font-ibm text-[10px] text-slate-400 mb-3">
        แตะวันที่เปิดรับเพื่อกรอกลงฟอร์ม · {weekendsClosed ? 'เสาร์-อาทิตย์ปิดทุกสัปดาห์ (ตามการตั้งค่า)' : 'เสาร์-อาทิตย์เปิดรับ (ตามการตั้งค่า)'}
      </Text>
    </View>
  );

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        <Header onBack={() => router.back()} />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      </View>
    );
  }

  if (loadError) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        <Header onBack={() => router.back()} />
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดวันหยุดไม่สำเร็จ</Text>
          <TouchableOpacity onPress={fetchAll} accessibilityRole="button" className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      <Header onBack={() => router.back()} />
      <FlatList
        data={calendar}
        keyExtractor={(row) => row.date}
        ListHeaderComponent={header}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        initialNumToRender={20}
        renderItem={({ item }) => {
          if (item.kind === 'closed') {
            return (
              <View className="flex-row items-center justify-between bg-red-50 border border-red-100 rounded-xl p-3 mb-2">
                <View className="flex-1 pr-3">
                  <Text className="font-ibm-bold text-xs text-red-700">{formatPickupDateThai(item.date)}</Text>
                  <Text className="font-ibm text-[11px] text-red-500 mt-0.5">ปิดรับ: {item.reason}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => handleRemove(item.date)}
                  accessibilityRole="button"
                  accessibilityLabel={`ลบวันหยุด ${item.date}`}
                  className="p-2"
                >
                  <FontAwesome name="trash" size={16} color="#ef4444" />
                </TouchableOpacity>
              </View>
            );
          }
          if (item.kind === 'weekend') {
            return (
              <View className="flex-row items-center justify-between bg-slate-100 border border-slate-200 rounded-xl p-3 mb-2">
                <Text className="font-ibm text-xs text-slate-400">{formatPickupDateThai(item.date)}</Text>
                <Text className="font-ibm text-[10px] text-slate-400">ปิดทุกสัปดาห์</Text>
              </View>
            );
          }
          return (
            <TouchableOpacity
              onPress={() => setDateInput(item.date)}
              accessibilityRole="button"
              className="flex-row items-center justify-between bg-white border border-slate-200 rounded-xl p-3 mb-2 active:bg-slate-50"
            >
              <Text className="font-ibm text-xs text-slate-700">{formatPickupDateThai(item.date)}</Text>
              <Text className="font-ibm text-[10px] text-emerald-600">เปิดรับ</Text>
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
}

function Header({ onBack }: { onBack: () => void }) {
  return (
    <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
      <TouchableOpacity onPress={onBack} className="flex-row items-center">
        <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
      </TouchableOpacity>
      <View className="flex-row items-center">
        <FontAwesome name="calendar-times-o" size={18} color="#5b8c4d" />
        <Text className="font-ibm-bold text-base text-slate-800 ml-2">วันหยุด / วันปิดรับ</Text>
      </View>
      <View className="w-14" />
    </View>
  );
}
