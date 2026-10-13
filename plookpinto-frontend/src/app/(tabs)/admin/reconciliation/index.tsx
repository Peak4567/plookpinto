import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
  adminGetDailyPayments,
  adminListReconciliations,
  adminSaveReconciliation,
  type AdminGetDailyPaymentsOutput,
  type ReconciliationRow,
} from '../../../../lib/api/finance';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { CONFIRMED_BY_LABEL, formatThaiDateLong, formatThaiDateShort } from '../../../../lib/labels';
import { parseMoney, roundMoney } from '../../../../lib/validate';

/** DESIGN-V3 A15 / B.12 / C.10 (FE-5): compare Σ paid payments (by Bangkok day) with the bank
 * statement INFLOW total typed by admin. Wallet-paid orders are internal and not included. */
const BANK_TOTAL_MAX = 100000000;
const NOTE_MAX = 1000;
const HISTORY_DAYS = 30;

/** Bangkok calendar date `YYYY-MM-DD` offset by `days` from `base` (pure UTC arithmetic). */
function addDays(base: string, days: number): string {
  const [y, m, d] = base.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function todayBkk(): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** `฿1,234.50` — manual grouping (no Intl), same reason as labels.ts. */
function formatBaht(value: number): string {
  const fixed = roundMoney(Math.abs(value)).toFixed(2);
  const [intPart, dec] = fixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${value < 0 ? '-' : ''}฿${grouped}.${dec}`;
}

export default function AdminReconciliationScreen() {
  const router = useRouter();
  const today = useMemo(() => todayBkk(), []);
  const [date, setDate] = useState(today);

  const [daily, setDaily] = useState<AdminGetDailyPaymentsOutput | null>(null);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [bankInput, setBankInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [showPayments, setShowPayments] = useState(false);

  const [history, setHistory] = useState<ReconciliationRow[]>([]);
  const [historyError, setHistoryError] = useState(false);

  const fetchDay = useCallback(async (target: string) => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const result = await adminGetDailyPayments({ p_date: target });
      setDaily(result);
      if (result.reconciliation) {
        setBankInput(String(result.reconciliation.bank_total));
        setNoteInput(result.reconciliation.note ?? '');
      } else {
        setBankInput('');
        setNoteInput('');
      }
    } catch {
      setDaily(null);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, []);

  const fetchHistory = useCallback(async () => {
    setHistoryError(false);
    try {
      setHistory(await adminListReconciliations({ p_from: addDays(today, -(HISTORY_DAYS - 1)), p_to: today }));
    } catch {
      setHistory([]);
      setHistoryError(true);
    }
  }, [today]);

  useEffect(() => {
    fetchDay(date);
  }, [date, fetchDay]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const bankTotal = parseMoney(bankInput, { allowZero: true, max: BANK_TOTAL_MAX });
  const systemTotal = daily?.system_total ?? 0;
  // Live diff: bank − system (null while the input is empty or invalid).
  const liveDiff = bankTotal === null ? null : roundMoney(bankTotal - systemTotal);
  const isMatched = liveDiff !== null && liveDiff === 0;

  const handleSave = async () => {
    if (saving) return;
    if (bankTotal === null) {
      Alert.alert('ข้อผิดพลาด', `กรุณากรอกยอดเงินเข้าตาม Statement (0 - ${BANK_TOTAL_MAX} บาท)`);
      return;
    }
    const note = noteInput.trim();
    if (note.length > NOTE_MAX) {
      Alert.alert('ข้อผิดพลาด', `หมายเหตุต้องไม่เกิน ${NOTE_MAX} ตัวอักษร`);
      return;
    }
    setSaving(true);
    try {
      const result = await adminSaveReconciliation({
        p_date: date,
        p_bank_total: bankTotal,
        p_note: note === '' ? null : note,
      });
      Alert.alert(
        'บันทึกแล้ว',
        result.matched
          ? 'ยอดตรงกันพอดี'
          : `ส่วนต่าง ${result.diff > 0 ? '+' : ''}${formatBaht(result.diff)} (ยอดระบบ ${formatBaht(result.system_total)})`
      );
      await Promise.all([fetchDay(date), fetchHistory()]);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const header = (
    <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
      <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
        <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
      </TouchableOpacity>
      <View className="flex-row items-center">
        <FontAwesome name="balance-scale" size={18} color="#5b8c4d" />
        <Text className="font-ibm-bold text-base text-slate-800 ml-2">กระทบยอดรายวัน</Text>
      </View>
      <View className="w-14" />
    </View>
  );

  const dateBar = (
    <View className="flex-row items-center justify-between bg-white border-b border-slate-100 px-4 py-3">
      <TouchableOpacity onPress={() => setDate(addDays(date, -1))} className="p-2" accessibilityLabel="วันก่อนหน้า">
        <FontAwesome name="chevron-left" size={16} color="#475569" />
      </TouchableOpacity>
      <Text className="font-ibm-bold text-sm text-slate-800">{formatThaiDateLong(date)}</Text>
      <TouchableOpacity
        onPress={() => setDate(addDays(date, 1))}
        disabled={date >= today}
        className="p-2"
        accessibilityLabel="วันถัดไป"
      >
        <FontAwesome name="chevron-right" size={16} color={date >= today ? '#cbd5e1' : '#475569'} />
      </TouchableOpacity>
    </View>
  );

  if (isFetching && !daily) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        {header}
        {dateBar}
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      </View>
    );
  }

  if (loadError || !daily) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        {header}
        {dateBar}
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดข้อมูลวันนี้ไม่สำเร็จ</Text>
          <TouchableOpacity onPress={() => fetchDay(date)} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const diffTone = liveDiff === null ? 'text-slate-400' : isMatched ? 'text-emerald-600' : 'text-red-500';

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {header}
      {dateBar}
      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {/* สรุปยอดตามระบบ */}
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
          <Text className="font-ibm-bold text-xs text-slate-500 mb-1">ยอดตามระบบ (Σ ชำระสำเร็จ)</Text>
          <Text className="font-ibm-bold text-2xl text-slate-800">{formatBaht(daily.system_total)}</Text>
          <Text className="font-ibm text-xs text-slate-500 mt-1">{daily.system_count} รายการ</Text>

          <View className="flex-row mt-3 pt-3 border-t border-slate-100" style={{ gap: 8 }}>
            <View className="flex-1 bg-slate-50 rounded-xl p-3">
              <Text className="font-ibm text-[10px] text-slate-500">ค่าสั่งซื้อ (พร้อมเพย์)</Text>
              <Text className="font-ibm-bold text-xs text-slate-800 mt-0.5">{formatBaht(daily.by_purpose.order.total)}</Text>
              <Text className="font-ibm text-[10px] text-slate-400">{daily.by_purpose.order.count} รายการ</Text>
            </View>
            <View className="flex-1 bg-slate-50 rounded-xl p-3">
              <Text className="font-ibm text-[10px] text-slate-500">เติมเงินเข้าระบบ</Text>
              <Text className="font-ibm-bold text-xs text-slate-800 mt-0.5">{formatBaht(daily.by_purpose.wallet_topup.total)}</Text>
              <Text className="font-ibm text-[10px] text-slate-400">{daily.by_purpose.wallet_topup.count} รายการ</Text>
            </View>
          </View>

          <View className="flex-row items-start mt-3" style={{ gap: 6 }}>
            <FontAwesome name="info-circle" size={12} color="#94a3b8" style={{ marginTop: 2 }} />
            <Text className="flex-1 font-ibm text-[10px] text-slate-400">
              ยอดคืนเงินโอนมือของวันนี้ {formatBaht(daily.manual_refund_total)} (ข้อมูลอ้างอิง ไม่นำมาหักในการกระทบยอด)
            </Text>
          </View>
        </View>

        {/* กรอกยอด Statement */}
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
          <Text className="font-ibm-bold text-sm text-slate-800 mb-3">ตรวจสอบกับ Statement ธนาคาร</Text>
          <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ยอดเงินเข้าตาม Statement ธนาคาร (฿)</Text>
          <TextInput
            value={bankInput}
            onChangeText={setBankInput}
            keyboardType="decimal-pad"
            placeholder="0.00"
            placeholderTextColor="#94a3b8"
            className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm-bold text-base text-slate-800 mb-3"
          />

          <View className="flex-row items-center justify-between bg-slate-50 rounded-xl p-3 mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600">ส่วนต่าง (ธนาคาร − ระบบ)</Text>
            <Text className={`font-ibm-bold text-base ${diffTone}`}>
              {liveDiff === null
                ? '—'
                : isMatched
                  ? '0.00 ✓ ตรงกัน'
                  : `${liveDiff > 0 ? '+' : '−'}${formatBaht(Math.abs(liveDiff))}`}
            </Text>
          </View>

          <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หมายเหตุ (ไม่บังคับ)</Text>
          <TextInput
            value={noteInput}
            onChangeText={setNoteInput}
            multiline
            maxLength={NOTE_MAX}
            textAlignVertical="top"
            placeholder="เช่น ยอดต่างจากค่าธรรมเนียมธนาคาร"
            placeholderTextColor="#94a3b8"
            className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-4"
            style={{ minHeight: 70 }}
          />

          {daily.reconciliation && (
            <Text className="font-ibm text-[10px] text-slate-400 mb-3">
              บันทึกล่าสุดโดย {daily.reconciliation.recorded_by_username ?? '-'} · {formatDateTime(daily.reconciliation.updated_at)}
            </Text>
          )}

          <TouchableOpacity
            onPress={handleSave}
            disabled={saving || bankTotal === null}
            className={`py-4 rounded-xl items-center ${saving || bankTotal === null ? 'bg-slate-400' : 'bg-[#6b9649]'}`}
          >
            {saving ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text className="font-ibm-bold text-sm text-white">บันทึกการกระทบยอด</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* รายการชำระเงิน (drill-down) */}
        <TouchableOpacity
          onPress={() => setShowPayments((v) => !v)}
          className="bg-white rounded-xl border border-slate-200 p-4 mb-4 flex-row items-center justify-between"
        >
          <Text className="font-ibm-bold text-sm text-slate-800">รายการชำระเงินของวันนี้ ({daily.payments.length})</Text>
          <FontAwesome name={showPayments ? 'chevron-up' : 'chevron-down'} size={12} color="#64748b" />
        </TouchableOpacity>

        {showPayments && (
          <View className="bg-white rounded-xl border border-slate-200 overflow-hidden mb-4">
            {daily.payments.length === 0 ? (
              <Text className="font-ibm text-xs text-slate-400 p-4 text-center">ไม่มีรายการชำระเงินในวันนี้</Text>
            ) : (
              daily.payments.map((p, idx) => (
                <View key={p.id} className={`p-3.5 ${idx > 0 ? 'border-t border-slate-100' : ''}`}>
                  <View className="flex-row items-center justify-between">
                    <Text className="font-ibm-bold text-xs text-slate-800 flex-1 pr-2" numberOfLines={1}>
                      {p.purpose === 'order' ? `คำสั่งซื้อ ${p.order_no ?? ''}` : 'เติมเงินกระเป๋า'}
                    </Text>
                    <Text className="font-ibm-bold text-xs text-slate-800">{formatBaht(p.amount)}</Text>
                  </View>
                  <Text className="font-ibm text-[10px] text-slate-500 mt-0.5">
                    ผู้ซื้อ {p.user.username} · {formatDateTime(p.paid_at)}
                  </Text>
                  <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">
                    ยืนยันโดย {p.confirmed_by ? CONFIRMED_BY_LABEL[p.confirmed_by] : '-'}
                    {p.slip_trans_ref ? ` · อ้างอิงสลิป ${p.slip_trans_ref}` : ''}
                  </Text>
                </View>
              ))
            )}
          </View>
        )}

        {/* ประวัติ 30 วัน */}
        <Text className="font-ibm-bold text-sm text-slate-800 mb-2">ประวัติการกระทบยอด ({HISTORY_DAYS} วันล่าสุด)</Text>
        <View className="bg-white rounded-xl border border-slate-200 overflow-hidden mb-6">
          {historyError ? (
            <View className="p-4 items-center">
              <Text className="font-ibm text-xs text-red-500 mb-2">โหลดประวัติไม่สำเร็จ</Text>
              <TouchableOpacity onPress={fetchHistory}>
                <Text className="font-ibm-bold text-xs text-[#5b8c4d]">ลองใหม่</Text>
              </TouchableOpacity>
            </View>
          ) : history.length === 0 ? (
            <Text className="font-ibm text-xs text-slate-400 p-4 text-center">ยังไม่มีประวัติการกระทบยอด</Text>
          ) : (
            history.map((row, idx) => {
              const matched = row.diff === 0;
              return (
                <TouchableOpacity
                  key={row.recon_date}
                  onPress={() => setDate(row.recon_date)}
                  className={`p-3.5 ${idx > 0 ? 'border-t border-slate-100' : ''}`}
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="font-ibm-bold text-xs text-slate-800">{formatThaiDateShort(row.recon_date)}</Text>
                    <Text className={`font-ibm-bold text-xs ${matched ? 'text-emerald-600' : 'text-red-500'}`}>
                      {matched ? 'ตรงกัน' : `ต่าง ${row.diff > 0 ? '+' : '−'}${formatBaht(Math.abs(row.diff))}`}
                    </Text>
                  </View>
                  <Text className="font-ibm text-[10px] text-slate-500 mt-0.5">
                    ระบบ {formatBaht(row.system_total)} ({row.system_count}) · Statement {formatBaht(row.bank_total)}
                  </Text>
                  {row.note ? <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">{row.note}</Text> : null}
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </ScrollView>
    </View>
  );
}
