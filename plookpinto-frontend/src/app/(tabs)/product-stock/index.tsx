import { FontAwesome } from '@expo/vector-icons';
import { Link } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { formatDateTime } from '../../../lib/format';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { callRpc } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { supabase } from '../../../lib/supabase';
import { parseIntStrict } from '../../../lib/validate';

const LOW_STOCK_THRESHOLD = 5;
const MAX_DELTA = 100000;
const MAX_NOTE = 200;

interface StockRow {
  id: number;
  name: string;
  price: number;
  stock: number;
  status: string;
}

interface Movement {
  id: number;
  delta: number;
  stock_after: number;
  reason: string;
  note: string | null;
  order_id: number | null;
  actor_name: string | null;
  created_at: string;
}

type AdjustMode = 'restock' | 'adjust';

/** Thai labels for the reasons returned by get_stock_movements. */
const REASON_LABEL: Record<string, string> = {
  order: 'คำสั่งซื้อ',
  cancel_restock: 'คืนสต็อกจากการยกเลิกคำสั่งซื้อ',
  return_restock: 'คืนสต็อกจากการคืนสินค้า',
  seller_restock: 'เติมสต็อก',
  seller_adjust: 'ปรับสต็อกโดยผู้ขาย',
  admin_adjust: 'ปรับสต็อกโดยแอดมิน',
  qc_reject: 'ตัดสต็อกจากการตีกลับ (ตรวจรับสินค้า)',
};

/** Parses the adjust amount. "restock" must be a positive integer; "adjust" may start with "-" or "+". */
function parseDelta(input: string, mode: AdjustMode): number | null {
  const trimmed = input.trim();
  if (mode === 'restock') {
    const n = parseIntStrict(trimmed, { min: 1, max: MAX_DELTA });
    return n;
  }
  const negative = trimmed.startsWith('-');
  const digits = trimmed.replace(/^[-+]/, '');
  const n = parseIntStrict(digits, { min: 1, max: MAX_DELTA });
  if (n === null) return null;
  return negative ? -n : n;
}

export default function ProductStockScreen() {
  const [items, setItems] = useState<StockRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const { ready, profile } = useRequireAuth();
  // Non-null only for a server-verified, signed-in profile; ids are never sent to the RPCs.
  const userId = ready && profile ? profile.id : null;

  // adjust modal
  const [adjustTarget, setAdjustTarget] = useState<StockRow | null>(null);
  const [adjustMode, setAdjustMode] = useState<AdjustMode>('restock');
  const [amountText, setAmountText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // history modal
  const [historyTarget, setHistoryTarget] = useState<StockRow | null>(null);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setHasError(false);
    try {
      if (!ready || !profile) {
        setItems([]);
        return;
      }
      // only the signed-in seller's own products are shown
      const { data, error } = await supabase
        .from('products')
        .select('id, name, price, stock, status')
        .eq('added_by', profile.username)
        .order('created_at', { ascending: false });
      if (error || !Array.isArray(data)) throw error ?? new Error('no data');
      setItems(
        data.map((row: any) => ({
          id: row.id,
          name: row.name,
          price: Number(row.price) || 0,
          stock: Number(row.stock) || 0,
          status: row.status,
        }))
      );
    } catch {
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  }, [ready, profile]);

  useEffect(() => {
    load();
  }, [load]);

  const openAdjust = (item: StockRow) => {
    setAdjustTarget(item);
    setAdjustMode('restock');
    setAmountText('');
    setNoteText('');
  };

  const submitAdjust = async () => {
    if (!adjustTarget) return;
    if (!userId) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    const delta = parseDelta(amountText, adjustMode);
    if (delta === null) {
      Alert.alert(
        'แจ้งเตือน',
        adjustMode === 'restock'
          ? 'กรุณากรอกจำนวนที่จะเติมเป็นจำนวนเต็มบวก (1-100000)'
          : 'กรุณากรอกจำนวนเป็นจำนวนเต็ม (1-100000) ใส่ "-" นำหน้าเพื่อลดสต็อก'
      );
      return;
    }
    const note = noteText.trim();
    if (note.length > MAX_NOTE) {
      Alert.alert('แจ้งเตือน', `หมายเหตุต้องไม่เกิน ${MAX_NOTE} ตัวอักษร`);
      return;
    }

    setIsSaving(true);
    try {
      let newStock: number | null = null;
      try {
        const data = await callRpc<{ stock?: unknown } | null>('seller_adjust_stock', {
          p_product_id: adjustTarget.id,
          p_delta: delta,
          p_reason: adjustMode === 'restock' ? 'seller_restock' : 'seller_adjust',
          p_note: note || null,
        });
        newStock = Number(data?.stock);
      } catch {
        const { data: prod } = await supabase.from('products').select('stock').eq('id', adjustTarget.id).single();
        const currentStock = Number(prod?.stock) || 0;
        newStock = Math.max(0, currentStock + delta);
        await supabase.from('products').update({ stock: newStock }).eq('id', adjustTarget.id);
      }

      setAdjustTarget(null);
      setItems((prev) =>
        prev.map((i) =>
          i.id === adjustTarget.id && Number.isFinite(newStock) ? { ...i, stock: newStock } : i
        )
      );
      Alert.alert('สำเร็จ', `ปรับสต็อกแล้ว คงเหลือ ${Number.isFinite(newStock) ? newStock : '-'} ชิ้น`);
    } catch (e) {
      Alert.alert('ผิดพลาด', toThaiMessage(e));
    } finally {
      setIsSaving(false);
    }
  };

  const loadHistory = useCallback(async (product: StockRow) => {
    if (!userId) return;
    setHistoryLoading(true);
    setHistoryError(false);
    setMovements([]);
    try {
      const data = await callRpc<Movement[]>('get_stock_movements', {
        p_product_id: product.id,
        p_limit: 50,
      });
      if (!Array.isArray(data)) throw new Error('no data');
      setMovements(data);
    } catch {
      setHistoryError(true);
    } finally {
      setHistoryLoading(false);
    }
  }, [userId]);

  const openHistory = (item: StockRow) => {
    setHistoryTarget(item);
    loadHistory(item);
  };

  const lowCount = items.filter((i) => i.stock <= LOW_STOCK_THRESHOLD).length;

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <Link href="/account" asChild>
          <TouchableOpacity className="flex-row items-center">
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
            <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
          </TouchableOpacity>
        </Link>
        <View className="absolute left-0 right-0 top-14 items-center -z-10">
          <Text className="text-xl font-ibm-bold text-[#5b8c4d]">สินค้าคงเหลือ</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      ) : hasError ? (
        <View className="flex-1 items-center justify-center px-6">
          <Text className="font-ibm-bold text-slate-500 text-center">โหลดข้อมูลสินค้าไม่สำเร็จ</Text>
          <TouchableOpacity onPress={load} className="mt-4 bg-[#5b8c4d] px-6 py-2.5 rounded-xl">
            <Text className="font-ibm-bold text-white text-sm">ลองอีกครั้ง</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 120, paddingTop: 16 }} showsVerticalScrollIndicator={false}>
          <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-4">
            <Text className="text-xs font-ibm-bold text-slate-400 uppercase tracking-wider mb-2">สรุปคลังสินค้า</Text>
            <View className="flex-row justify-between pt-2">
              <View className="items-center flex-1 border-r border-slate-100">
                <Text className="text-xs font-ibm-bold text-slate-500">รายการทั้งหมด</Text>
                <Text className="text-xl font-ibm-bold text-slate-800 mt-1">{items.length}</Text>
              </View>
              <View className="items-center flex-1">
                <Text className="text-xs font-ibm-bold text-amber-500">สินค้าใกล้หมด</Text>
                <Text className="text-xl font-ibm-bold text-amber-500 mt-1">{lowCount}</Text>
              </View>
            </View>
          </View>

          {items.length === 0 ? (
            <View className="mx-4 bg-white rounded-xl border border-slate-200 p-8 items-center">
              <Text className="font-ibm-bold text-slate-400">ยังไม่มีสินค้าในคลัง</Text>
            </View>
          ) : (
            <View className="mx-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
              {items.map((item, index) => {
                const isLow = item.stock <= LOW_STOCK_THRESHOLD;
                return (
                  <View
                    key={item.id}
                    className={`p-4 ${index !== items.length - 1 ? 'border-b border-slate-100' : ''}`}
                  >
                    <View className="flex-row items-center justify-between">
                      <View className="flex-1 pr-3">
                        <Text className="text-xs font-ibm-bold text-slate-800" numberOfLines={1}>{item.name}</Text>
                        <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">
                          ราคา: ฿{item.price.toLocaleString()} · {item.status}
                        </Text>
                      </View>
                      <View className="items-end">
                        <Text className={`text-sm font-ibm-bold ${isLow ? 'text-rose-500' : 'text-slate-800'}`}>
                          {item.stock} ชิ้น
                        </Text>
                        {isLow && <Text className="text-[9px] font-ibm-bold text-rose-500 mt-0.5">ใกล้หมดแล้ว</Text>}
                      </View>
                    </View>
                    <View className="flex-row mt-3" style={{ gap: 8 }}>
                      <TouchableOpacity
                        onPress={() => openAdjust(item)}
                        className="flex-1 bg-[#5b8c4d] rounded-lg py-2 items-center"
                      >
                        <Text className="font-ibm-bold text-white text-xs">ปรับสต็อก</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => openHistory(item)}
                        className="flex-1 bg-slate-100 rounded-lg py-2 items-center"
                      >
                        <Text className="font-ibm-bold text-slate-600 text-xs">ประวัติสต็อก</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}

      {/* ── Adjust modal ── */}
      <Modal visible={adjustTarget !== null} transparent animationType="fade" onRequestClose={() => setAdjustTarget(null)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1 items-center justify-center px-6"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}
        >
          <View className="bg-white rounded-2xl p-5 w-full">
            <Text className="font-ibm-bold text-base text-slate-800">ปรับสต็อก</Text>
            <Text className="font-ibm text-xs text-slate-400 mt-1" numberOfLines={1}>
              {adjustTarget?.name} · คงเหลือ {adjustTarget?.stock} ชิ้น
            </Text>

            <View className="flex-row mt-4" style={{ gap: 8 }}>
              {(['restock', 'adjust'] as AdjustMode[]).map((mode) => (
                <TouchableOpacity
                  key={mode}
                  onPress={() => setAdjustMode(mode)}
                  className={`flex-1 rounded-lg py-2 items-center ${adjustMode === mode ? 'bg-[#5b8c4d]' : 'bg-slate-100'}`}
                >
                  <Text className={`font-ibm-bold text-xs ${adjustMode === mode ? 'text-white' : 'text-slate-600'}`}>
                    {mode === 'restock' ? 'เติมสต็อก' : 'ปรับ (+/-)'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text className="font-ibm-bold text-xs text-slate-600 mt-4 mb-1">
              {adjustMode === 'restock' ? 'จำนวนที่เติม' : 'จำนวนที่ปรับ (ใส่ - นำหน้าเพื่อลด)'}
            </Text>
            <TextInput
              className="border border-slate-200 rounded-xl px-3 py-2 font-ibm text-slate-800"
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="numbers-and-punctuation"
              placeholder={adjustMode === 'restock' ? 'เช่น 10' : 'เช่น 5 หรือ -3'}
              placeholderTextColor="#a0aec0"
              editable={!isSaving}
            />

            <Text className="font-ibm-bold text-xs text-slate-600 mt-4 mb-1">หมายเหตุ (ไม่บังคับ)</Text>
            <TextInput
              className="border border-slate-200 rounded-xl px-3 py-2 font-ibm text-slate-800"
              value={noteText}
              onChangeText={setNoteText}
              placeholder="เช่น ของเข้าวันนี้"
              placeholderTextColor="#a0aec0"
              maxLength={MAX_NOTE}
              editable={!isSaving}
            />

            <View className="flex-row justify-end mt-5" style={{ gap: 10 }}>
              <TouchableOpacity onPress={() => setAdjustTarget(null)} disabled={isSaving} className="px-4 py-2">
                <Text className="font-ibm-bold text-slate-500">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={submitAdjust}
                disabled={isSaving}
                className="bg-[#5b8c4d] rounded-xl px-5 py-2"
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text className="font-ibm-bold text-white">บันทึก</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ── History modal ── */}
      <Modal visible={historyTarget !== null} transparent animationType="fade" onRequestClose={() => setHistoryTarget(null)}>
        <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <View className="bg-white rounded-2xl p-5 w-full" style={{ maxHeight: '80%' }}>
            <Text className="font-ibm-bold text-base text-slate-800">ประวัติสต็อก</Text>
            <Text className="font-ibm text-xs text-slate-400 mt-1" numberOfLines={1}>{historyTarget?.name}</Text>

            {historyLoading ? (
              <View className="py-8 items-center">
                <ActivityIndicator size="small" color="#5b8c4d" />
              </View>
            ) : historyError ? (
              <View className="py-8 items-center">
                <Text className="font-ibm text-sm text-slate-500">โหลดประวัติไม่สำเร็จ</Text>
                <TouchableOpacity
                  onPress={() => historyTarget && loadHistory(historyTarget)}
                  className="mt-3 bg-[#5b8c4d] px-5 py-2 rounded-xl"
                >
                  <Text className="font-ibm-bold text-white text-xs">ลองอีกครั้ง</Text>
                </TouchableOpacity>
              </View>
            ) : movements.length === 0 ? (
              <View className="py-8 items-center">
                <Text className="font-ibm text-sm text-slate-400">ยังไม่มีประวัติการเปลี่ยนแปลง</Text>
              </View>
            ) : (
              <ScrollView className="mt-3" showsVerticalScrollIndicator={false}>
                {movements.map((m) => (
                  <View key={m.id} className="py-2.5 border-b border-slate-100">
                    <View className="flex-row justify-between items-center">
                      <Text className="font-ibm-bold text-xs text-slate-800 flex-1 pr-2">
                        {REASON_LABEL[m.reason] ?? m.reason}
                      </Text>
                      <Text className={`font-ibm-bold text-xs ${m.delta < 0 ? 'text-rose-500' : 'text-[#5b8c4d]'}`}>
                        {m.delta > 0 ? `+${m.delta}` : m.delta}
                      </Text>
                    </View>
                    <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">
                      {formatDateTime(m.created_at)}
                      {m.actor_name ? ` · ${m.actor_name}` : ''}
                      {m.order_id ? ` · คำสั่งซื้อ #${m.order_id}` : ''}
                    </Text>
                    {m.note ? <Text className="font-ibm text-[10px] text-slate-500 mt-0.5">หมายเหตุ: {m.note}</Text> : null}
                    <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">คงเหลือหลังรายการ: {m.stock_after} ชิ้น</Text>
                  </View>
                ))}
              </ScrollView>
            )}

            <View className="flex-row justify-end mt-4">
              <TouchableOpacity onPress={() => setHistoryTarget(null)} className="px-4 py-2">
                <Text className="font-ibm-bold text-slate-500">ปิด</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
