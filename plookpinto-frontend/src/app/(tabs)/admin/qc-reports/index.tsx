import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  adminAckQcShortfall,
  adminListQcRecords,
  adminQcShopStats,
  type AdminQcRecordRow,
  type AdminQcShopStatRow,
  type QcReason,
} from '../../../../lib/api/qc';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { QC_REASON_LABEL, formatThaiDateShort } from '../../../../lib/labels';
import { getSignedUrl } from '../../../../lib/supabase';

/** DESIGN-V3 C.9 / E.4 (FE-5): QC reject-rate reports for admin. Photos use signed URLs
 * (private-docs bucket, 300 s TTL). Shortfall = rejected more than current stock (A11). */
type RangeKey = 'today' | 7 | 30;
const RANGES: { key: RangeKey; label: string; days: number }[] = [
  { key: 'today', label: 'วันนี้', days: 1 },
  { key: 7, label: '7 วัน', days: 7 },
  { key: 30, label: '30 วัน', days: 30 },
];
const PAGE_SIZE = 50;
const ACK_NOTE_MIN = 3;

/** Bangkok calendar date `YYYY-MM-DD` offset by `days` (pure UTC arithmetic). */
function bkkDateOffset(days: number): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000 + days * 86400000).toISOString().slice(0, 10);
}

function pct(rate: number | null): string {
  if (rate === null || rate === undefined) return '—';
  return `${(rate * 100).toFixed(2)}%`;
}

function reasonLabel(reason: string | null): string {
  if (!reason) return '—';
  return QC_REASON_LABEL[reason as QcReason] ?? reason;
}

export default function AdminQcReportsScreen() {
  const router = useRouter();
  const [range, setRange] = useState<RangeKey>(7);
  const [onlyShortfall, setOnlyShortfall] = useState(false);

  const [shopStats, setShopStats] = useState<AdminQcShopStatRow[]>([]);
  const [records, setRecords] = useState<AdminQcRecordRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isFetching, setIsFetching] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);

  // Photo thumbnails: qc id -> signed URLs (loaded on demand).
  const [photos, setPhotos] = useState<Record<number, string[]>>({});
  const [photoLoadingId, setPhotoLoadingId] = useState<number | null>(null);

  const [ackTarget, setAckTarget] = useState<AdminQcRecordRow | null>(null);
  const [ackNote, setAckNote] = useState('');
  const [ackBusy, setAckBusy] = useState(false);

  const currentRange = RANGES.find((r) => r.key === range) ?? RANGES[1];
  const fromDate = bkkDateOffset(-(currentRange.days - 1));
  const toDate = bkkDateOffset(0);

  const fetchAll = useCallback(async () => {
    setIsFetching(true);
    setLoadError(false);
    setPhotos({});
    try {
      const [stats, rows] = await Promise.all([
        adminQcShopStats({ p_from: fromDate, p_to: toDate }),
        adminListQcRecords({
          p_from: fromDate,
          p_to: toDate,
          p_only_shortfall: onlyShortfall,
          p_limit: PAGE_SIZE,
          p_offset: 0,
        }),
      ]);
      setShopStats(stats);
      setRecords(rows);
      setHasMore(rows.length === PAGE_SIZE);
    } catch {
      setShopStats([]);
      setRecords([]);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, [fromDate, toDate, onlyShortfall]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const rows = await adminListQcRecords({
        p_from: fromDate,
        p_to: toDate,
        p_only_shortfall: onlyShortfall,
        p_limit: PAGE_SIZE,
        p_offset: records.length,
      });
      setRecords((prev) => [...prev, ...rows]);
      setHasMore(rows.length === PAGE_SIZE);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setLoadingMore(false);
    }
  };

  const showPhotos = async (record: AdminQcRecordRow) => {
    if (photos[record.id]) {
      setPhotos((prev) => {
        const next = { ...prev };
        delete next[record.id];
        return next;
      });
      return;
    }
    setPhotoLoadingId(record.id);
    try {
      const urls = await Promise.all(record.photo_paths.map((p) => getSignedUrl(p, 300)));
      setPhotos((prev) => ({ ...prev, [record.id]: urls }));
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', err instanceof Error ? err.message : 'ไม่สามารถเปิดรูปถ่ายได้');
    } finally {
      setPhotoLoadingId(null);
    }
  };

  const openAck = (record: AdminQcRecordRow) => {
    setAckTarget(record);
    setAckNote('');
  };

  const confirmAck = async () => {
    if (!ackTarget || ackBusy) return;
    const note = ackNote.trim();
    if (note.length < ACK_NOTE_MIN) {
      Alert.alert('ข้อผิดพลาด', `กรุณาระบุหมายเหตุการจัดการอย่างน้อย ${ACK_NOTE_MIN} ตัวอักษร`);
      return;
    }
    setAckBusy(true);
    try {
      const result = await adminAckQcShortfall({ p_qc_id: ackTarget.id, p_note: note });
      setRecords((prev) =>
        prev.map((r) =>
          r.id === ackTarget.id ? { ...r, shortfall_ack_at: result.shortfall_ack_at, shortfall_note: note } : r
        )
      );
      setAckTarget(null);
      Alert.alert('สำเร็จ', 'บันทึกการจัดการแล้ว');
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setAckBusy(false);
    }
  };

  const header = (
    <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
      <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
        <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
      </TouchableOpacity>
      <View className="flex-row items-center">
        <FontAwesome name="ban" size={18} color="#5b8c4d" />
        <Text className="font-ibm-bold text-base text-slate-800 ml-2">รายงานตีกลับสินค้า</Text>
      </View>
      <View className="w-14" />
    </View>
  );

  const rangeChips = (
    <View className="flex-row px-4 pt-4 pb-2" style={{ gap: 8 }}>
      {RANGES.map((r) => (
        <TouchableOpacity
          key={String(r.key)}
          onPress={() => setRange(r.key)}
          className={`flex-1 py-2.5 rounded-xl border items-center ${range === r.key ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
        >
          <Text className={`font-ibm-bold text-xs ${range === r.key ? 'text-white' : 'text-slate-500'}`}>{r.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  if (isFetching && records.length === 0 && shopStats.length === 0) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        {header}
        {rangeChips}
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {header}
      {rangeChips}

      {loadError ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดรายงานไม่สำเร็จ</Text>
          <TouchableOpacity onPress={fetchAll} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <Text className="font-ibm text-[10px] text-slate-400 mb-3">
            ช่วงวันที่ {formatThaiDateShort(fromDate)} – {formatThaiDateShort(toDate)} (เวลาไทย)
          </Text>

          <Text className="font-ibm-bold text-sm text-slate-800 mb-2">อัตราตีกลับรายร้านค้า</Text>
          <View className="bg-white rounded-xl border border-slate-200 overflow-hidden mb-6">
            {shopStats.length === 0 ? (
              <Text className="font-ibm text-xs text-slate-400 p-4 text-center">ไม่มีข้อมูลในช่วงนี้</Text>
            ) : (
              shopStats.map((shop, idx) => (
                <View key={shop.shop_id} className={`p-3.5 ${idx > 0 ? 'border-t border-slate-100' : ''}`}>
                  <View className="flex-row items-center justify-between mb-1">
                    <Text className="font-ibm-bold text-xs text-slate-800 flex-1 pr-2" numberOfLines={1}>{shop.shop_name}</Text>
                    <Text
                      className={`font-ibm-bold text-sm ${shop.reject_rate !== null && shop.reject_rate >= 0.05 ? 'text-red-500' : 'text-slate-700'}`}
                    >
                      {pct(shop.reject_rate)}
                    </Text>
                  </View>
                  <Text className="font-ibm text-[10px] text-slate-500">
                    ตีกลับ {shop.rejected_qty.toLocaleString()} / รับผ่าน {shop.accepted_qty.toLocaleString()} ชิ้น · {shop.records} ครั้ง
                  </Text>
                  <Text className="font-ibm text-[10px] text-slate-500 mt-0.5">
                    สาเหตุหลัก: {reasonLabel(shop.top_reason)}
                    {shop.shortfall_qty > 0 ? ` · เกินสต็อก ${shop.shortfall_qty} ชิ้น` : ''}
                  </Text>
                </View>
              ))
            )}
          </View>

          <View className="flex-row items-center justify-between mb-2">
            <Text className="font-ibm-bold text-sm text-slate-800">รายการตรวจรับ ({records.length})</Text>
          </View>
          <View className="flex-row items-center justify-between bg-white rounded-xl border border-slate-200 p-3.5 mb-3">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-xs text-slate-800">เฉพาะที่ต้องจัดการ (ตีกลับเกินสต็อก)</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ออเดอร์ที่ได้รับผลกระทบต้องจัดการด้วยตนเอง</Text>
            </View>
            <Switch
              trackColor={{ false: '#cbd5e1', true: '#fca5a5' }}
              thumbColor={onlyShortfall ? '#ef4444' : '#f1f5f9'}
              value={onlyShortfall}
              onValueChange={setOnlyShortfall}
            />
          </View>

          {isFetching && <ActivityIndicator color="#5b8c4d" style={{ marginVertical: 12 }} />}

          {!isFetching && records.length === 0 && (
            <View className="bg-white rounded-xl border border-slate-200 p-6 items-center">
              <Text className="font-ibm text-xs text-slate-400">
                {onlyShortfall ? 'ไม่มีรายการที่ต้องจัดการ' : 'ไม่มีรายการตรวจรับในช่วงนี้'}
              </Text>
            </View>
          )}

          {records.map((r) => {
            const needsAck = r.shortfall_qty > 0 && !r.shortfall_ack_at;
            const urls = photos[r.id];
            return (
              <View key={r.id} className={`bg-white rounded-xl border p-3.5 mb-3 ${needsAck ? 'border-red-200' : 'border-slate-200'}`}>
                <View className="flex-row items-center justify-between mb-1">
                  <Text className="font-ibm-bold text-sm text-slate-800 flex-1 pr-2" numberOfLines={1}>{r.product_name}</Text>
                  <Text className="font-ibm text-[10px] text-slate-400">{formatDateTime(r.recorded_at)}</Text>
                </View>
                <Text className="font-ibm text-xs text-slate-500">{r.shop_name ?? '-'}</Text>
                <Text className="font-ibm text-xs text-slate-600 mt-1">
                  ผ่าน {r.accepted_qty} · <Text className="text-red-500 font-ibm-bold">ตีกลับ {r.rejected_qty}</Text>
                  {r.reason ? ` · ${reasonLabel(r.reason)}` : ''}
                </Text>
                {r.criteria_title ? <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">เกณฑ์: {r.criteria_title}</Text> : null}
                {r.note ? <Text className="font-ibm text-xs text-slate-500 mt-1">หมายเหตุ: {r.note}</Text> : null}
                <Text className="font-ibm text-[10px] text-slate-400 mt-1">บันทึกโดย {r.recorded_by_name ?? '-'}</Text>

                {r.shortfall_qty > 0 && (
                  <View className={`mt-2 rounded-xl p-2.5 ${needsAck ? 'bg-red-50 border border-red-100' : 'bg-emerald-50 border border-emerald-100'}`}>
                    <Text className={`font-ibm-bold text-[11px] ${needsAck ? 'text-red-600' : 'text-emerald-700'}`}>
                      เกินสต็อก {r.shortfall_qty} ชิ้น · {needsAck ? 'ยังไม่ได้จัดการ' : 'จัดการแล้ว'}
                    </Text>
                    {!needsAck && r.shortfall_note ? (
                      <Text className="font-ibm text-[10px] text-emerald-700 mt-0.5">{r.shortfall_note}</Text>
                    ) : null}
                  </View>
                )}

                <View className="flex-row flex-wrap mt-3" style={{ gap: 8 }}>
                  {r.photo_paths.length > 0 && (
                    <TouchableOpacity
                      onPress={() => showPhotos(r)}
                      disabled={photoLoadingId === r.id}
                      className="bg-blue-50 border border-blue-100 py-2 px-3 rounded-xl flex-row items-center"
                    >
                      {photoLoadingId === r.id ? (
                        <ActivityIndicator size="small" color="#2563eb" />
                      ) : (
                        <>
                          <FontAwesome name="image" size={12} color="#2563eb" />
                          <Text className="font-ibm-bold text-xs text-blue-600 ml-2">
                            {urls ? 'ซ่อนรูปถ่าย' : `ดูรูปถ่าย (${r.photo_paths.length})`}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}
                  {needsAck && (
                    <TouchableOpacity onPress={() => openAck(r)} className="bg-emerald-500 py-2 px-3 rounded-xl">
                      <Text className="font-ibm-bold text-xs text-white">ยืนยันจัดการแล้ว</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {urls && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-3">
                    {urls.map((url, idx) => (
                      <Image
                        key={`${r.id}-${idx}`}
                        source={{ uri: url }}
                        accessibilityLabel={`รูปถ่ายการตรวจรับ ${idx + 1}`}
                        className="w-28 h-28 rounded-xl bg-slate-100 mr-2"
                        resizeMode="cover"
                      />
                    ))}
                  </ScrollView>
                )}
              </View>
            );
          })}

          {hasMore && (
            <TouchableOpacity
              onPress={loadMore}
              disabled={loadingMore}
              className="bg-white border border-slate-200 rounded-xl py-3 items-center"
            >
              {loadingMore ? <ActivityIndicator color="#5b8c4d" /> : <Text className="font-ibm-bold text-xs text-slate-600">โหลดเพิ่ม</Text>}
            </TouchableOpacity>
          )}
        </ScrollView>
      )}

      <Modal visible={ackTarget !== null} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-4">
              <Text className="font-ibm-bold text-base text-slate-800">ยืนยันจัดการรายการเกินสต็อก</Text>
              <TouchableOpacity onPress={() => setAckTarget(null)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            {ackTarget && (
              <Text className="font-ibm text-xs text-slate-500 mb-4">
                {ackTarget.product_name} · เกินสต็อก {ackTarget.shortfall_qty} ชิ้น
              </Text>
            )}
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หมายเหตุการจัดการ (อย่างน้อย {ACK_NOTE_MIN} ตัวอักษร)</Text>
            <TextInput
              value={ackNote}
              onChangeText={setAckNote}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              placeholder="เช่น คืนเงินให้ผู้ซื้อ 2 ออเดอร์แล้ว"
              placeholderTextColor="#94a3b8"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-6"
              style={{ minHeight: 90 }}
            />
            <TouchableOpacity
              onPress={confirmAck}
              disabled={ackBusy}
              className={`py-4 rounded-xl items-center ${ackBusy ? 'bg-slate-400' : 'bg-emerald-500'}`}
            >
              {ackBusy ? <ActivityIndicator color="white" /> : <Text className="font-ibm-bold text-sm text-white">บันทึกการจัดการ</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
