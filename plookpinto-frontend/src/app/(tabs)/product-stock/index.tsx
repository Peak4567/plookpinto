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

import { colors } from '../../../theme/tokens';
import { ScreenHeader } from '../../../components/ui';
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
      const data = await callRpc<{ stock?: unknown } | null>('seller_adjust_stock', {
        p_product_id: adjustTarget.id,
        p_delta: delta,
        p_reason: adjustMode === 'restock' ? 'seller_restock' : 'seller_adjust',
        p_note: note || null,
      });
      const newStock = Number(data?.stock);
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
    <View className="flex-1 bg-page">
      <ScreenHeader title={'สินค้าคงเหลือ'}/>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      ) : hasError ? (
        <View className="flex-1 items-center justify-center px-6">
          <Text className="font-kanit-medium text-ink-3 text-center">โหลดข้อมูลสินค้าไม่สำเร็จ</Text>
          <TouchableOpacity onPress={load} className="mt-4 bg-brand px-6 py-2.5 rounded-card">
            <Text className="font-kanit-medium text-white text-body">ลองอีกครั้ง</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 120, paddingTop: 16 }} showsVerticalScrollIndicator={false}>
          <View className="mx-4 bg-white rounded-card border border-line p-4 mb-4">
            <Text className="text-small font-kanit-medium text-ink-3 uppercase tracking-wider mb-2">สรุปคลังสินค้า</Text>
            <View className="flex-row justify-between pt-2">
              <View className="items-center flex-1 border-r border-line">
                <Text className="text-small font-kanit-medium text-ink-3">รายการทั้งหมด</Text>
                <Text className="text-h2 font-kanit-medium text-ink mt-1">{items.length}</Text>
              </View>
              <View className="items-center flex-1">
                <Text className="text-small font-kanit-medium text-amber-500">สินค้าใกล้หมด</Text>
                <Text className="text-h2 font-kanit-medium text-amber-500 mt-1">{lowCount}</Text>
              </View>
            </View>
          </View>

          {items.length === 0 ? (
            <View className="mx-4 bg-white rounded-card border border-line p-8 items-center">
              <Text className="font-kanit-medium text-ink-3">ยังไม่มีสินค้าในคลัง</Text>
            </View>
          ) : (
            <View className="mx-4 bg-white rounded-card border border-line overflow-hidden">
              {items.map((item, index) => {
                const isLow = item.stock <= LOW_STOCK_THRESHOLD;
                return (
                  <View
                    key={item.id}
                    className={`p-4 ${index !== items.length - 1 ? 'border-b border-line' : ''}`}
                  >
                    <View className="flex-row items-center justify-between">
                      <View className="flex-1 pr-3">
                        <Text className="text-small font-kanit-medium text-ink" numberOfLines={1}>{item.name}</Text>
                        <Text className="text-caption font-kanit-medium text-ink-3 mt-0.5">
                          ราคา: ฿{item.price.toLocaleString()} · {item.status}
                        </Text>
                      </View>
                      <View className="items-end">
                        <Text className={`text-body font-kanit-medium ${isLow ? 'text-rose-500' : 'text-ink'}`}>
                          {item.stock} ชิ้น
                        </Text>
                        {isLow && <Text className="text-caption font-kanit-medium text-rose-500 mt-0.5">ใกล้หมดแล้ว</Text>}
                      </View>
                    </View>
                    <View className="flex-row mt-3" style={{ gap: 8 }}>
                      <TouchableOpacity
                        onPress={() => openAdjust(item)}
                        className="flex-1 bg-brand rounded-card py-2 items-center"
                      >
                        <Text className="font-kanit-medium text-white text-small">ปรับสต็อก</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => openHistory(item)}
                        className="flex-1 bg-page rounded-card py-2 items-center"
                      >
                        <Text className="font-kanit-medium text-ink-2 text-small">ประวัติสต็อก</Text>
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
          <View className="bg-white rounded-sheet p-5 w-full">
            <Text className="font-kanit-medium text-title text-ink">ปรับสต็อก</Text>
            <Text className="font-kanit text-small text-ink-3 mt-1" numberOfLines={1}>
              {adjustTarget?.name} · คงเหลือ {adjustTarget?.stock} ชิ้น
            </Text>

            <View className="flex-row mt-4" style={{ gap: 8 }}>
              {(['restock', 'adjust'] as AdjustMode[]).map((mode) => (
                <TouchableOpacity
                  key={mode}
                  onPress={() => setAdjustMode(mode)}
                  className={`flex-1 rounded-card py-2 items-center ${adjustMode === mode ? 'bg-brand' : 'bg-page'}`}
                >
                  <Text className={`font-kanit-medium text-small ${adjustMode === mode ? 'text-white' : 'text-ink-2'}`}>
                    {mode === 'restock' ? 'เติมสต็อก' : 'ปรับ (+/-)'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text className="font-kanit-medium text-small text-ink-2 mt-4 mb-1">
              {adjustMode === 'restock' ? 'จำนวนที่เติม' : 'จำนวนที่ปรับ (ใส่ - นำหน้าเพื่อลด)'}
            </Text>
            <TextInput
              className="border border-line rounded-card px-3 py-2 font-kanit text-ink"
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="numbers-and-punctuation"
              placeholder={adjustMode === 'restock' ? 'เช่น 10' : 'เช่น 5 หรือ -3'}
              placeholderTextColor={colors.ink4}
              editable={!isSaving}
            />

            <Text className="font-kanit-medium text-small text-ink-2 mt-4 mb-1">หมายเหตุ (ไม่บังคับ)</Text>
            <TextInput
              className="border border-line rounded-card px-3 py-2 font-kanit text-ink"
              value={noteText}
              onChangeText={setNoteText}
              placeholder="เช่น ของเข้าวันนี้"
              placeholderTextColor={colors.ink4}
              maxLength={MAX_NOTE}
              editable={!isSaving}
            />

            <View className="flex-row justify-end mt-5" style={{ gap: 10 }}>
              <TouchableOpacity onPress={() => setAdjustTarget(null)} disabled={isSaving} className="px-4 py-2">
                <Text className="font-kanit-medium text-ink-3">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={submitAdjust}
                disabled={isSaving}
                className="bg-brand rounded-card px-5 py-2"
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={colors.card} />
                ) : (
                  <Text className="font-kanit-medium text-white">บันทึก</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ── History modal ── */}
      <Modal visible={historyTarget !== null} transparent animationType="fade" onRequestClose={() => setHistoryTarget(null)}>
        <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <View className="bg-white rounded-sheet p-5 w-full" style={{ maxHeight: '80%' }}>
            <Text className="font-kanit-medium text-title text-ink">ประวัติสต็อก</Text>
            <Text className="font-kanit text-small text-ink-3 mt-1" numberOfLines={1}>{historyTarget?.name}</Text>

            {historyLoading ? (
              <View className="py-8 items-center">
                <ActivityIndicator size="small" color={colors.brand} />
              </View>
            ) : historyError ? (
              <View className="py-8 items-center">
                <Text className="font-kanit text-body text-ink-3">โหลดประวัติไม่สำเร็จ</Text>
                <TouchableOpacity
                  onPress={() => historyTarget && loadHistory(historyTarget)}
                  className="mt-3 bg-brand px-5 py-2 rounded-card"
                >
                  <Text className="font-kanit-medium text-white text-small">ลองอีกครั้ง</Text>
                </TouchableOpacity>
              </View>
            ) : movements.length === 0 ? (
              <View className="py-8 items-center">
                <Text className="font-kanit text-body text-ink-3">ยังไม่มีประวัติการเปลี่ยนแปลง</Text>
              </View>
            ) : (
              <ScrollView className="mt-3" showsVerticalScrollIndicator={false}>
                {movements.map((m) => (
                  <View key={m.id} className="py-2.5 border-b border-line">
                    <View className="flex-row justify-between items-center">
                      <Text className="font-kanit-medium text-small text-ink flex-1 pr-2">
                        {REASON_LABEL[m.reason] ?? m.reason}
                      </Text>
                      <Text className={`font-kanit-medium text-small ${m.delta < 0 ? 'text-rose-500' : 'text-brand'}`}>
                        {m.delta > 0 ? `+${m.delta}` : m.delta}
                      </Text>
                    </View>
                    <Text className="font-kanit text-caption text-ink-3 mt-0.5">
                      {formatDateTime(m.created_at)}
                      {m.actor_name ? ` · ${m.actor_name}` : ''}
                      {m.order_id ? ` · คำสั่งซื้อ #${m.order_id}` : ''}
                    </Text>
                    {m.note ? <Text className="font-kanit text-caption text-ink-3 mt-0.5">หมายเหตุ: {m.note}</Text> : null}
                    <Text className="font-kanit text-caption text-ink-3 mt-0.5">คงเหลือหลังรายการ: {m.stock_after} ชิ้น</Text>
                  </View>
                ))}
              </ScrollView>
            )}

            <View className="flex-row justify-end mt-4">
              <TouchableOpacity onPress={() => setHistoryTarget(null)} className="px-4 py-2">
                <Text className="font-kanit-medium text-ink-3">ปิด</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
