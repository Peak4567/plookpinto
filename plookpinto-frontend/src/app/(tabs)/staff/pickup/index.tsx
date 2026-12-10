import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  STAFF_SKIP_REASON_LABEL,
  staffHandoverOrder,
  staffListPickupOrders,
  staffMarkUnclaimed,
  staffPostponeOrder,
  type StaffListPickupOrdersOutput,
  type StaffPickupCounts,
  type StaffPickupFilterStatus,
  type StaffPickupOrder,
  type StaffSkipReason,
} from '../../../../lib/api/staff';
import { ApiError } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { ORDER_STATUS_COLOR, ORDER_STATUS_LABEL } from '../../../../lib/shipping';

import { colors } from '../../../../theme/tokens';
import { DoodleFill, HeaderBackdrop, ScreenHeader } from '../../../../components/ui';
/** The list auto-refreshes every 15 s while the screen is focused. */
const AUTO_REFRESH_MS = 15_000;

/** Status chips. Only single statuses the server can filter on; "ทั้งหมด" includes awaiting goods. */
const STATUS_FILTERS: { key: StaffPickupFilterStatus | null; label: string; count: keyof StaffPickupCounts }[] = [
  { key: null, label: 'ทั้งหมด', count: 'total' },
  { key: 'ready_for_pickup', label: 'พร้อมรับ', count: 'ready_for_pickup' },
  { key: 'unclaimed', label: 'ไม่ได้มารับ', count: 'unclaimed' },
  { key: 'completed', label: 'รับแล้ว', count: 'completed' },
];

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/** Adds (`delta`) days to a `YYYY-MM-DD` string. */
function shiftDate(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

/** Today in Asia/Bangkok as `YYYY-MM-DD` (UTC+7, no Intl). */
function bangkokToday(): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` → Thai short date, e.g. "17 ต.ค. 2569". */
function formatThaiDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${THAI_MONTHS[m - 1]} ${y + 543}`;
}

/** ISO timestamp → "HH:MM" in Asia/Bangkok. */
function formatTimeHM(iso: string): string {
  const d = new Date(Date.parse(iso) + 7 * 60 * 60 * 1000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function skipReasonText(reason: StaffSkipReason): string {
  return STAFF_SKIP_REASON_LABEL[reason] ?? reason;
}

function skippedSummary(skipped: { order_id: number | null; reason: StaffSkipReason }[]): string | null {
  if (skipped.length === 0) return null;
  const lines = skipped.map((s) =>
    s.order_id === null ? skipReasonText(s.reason) : `ออเดอร์ #${s.order_id}: ${skipReasonText(s.reason)}`
  );
  return `ข้ามไป ${skipped.length} รายการ\n${lines.join('\n')}`;
}

/** Machine code from an ApiError (`code`) or a raw RPC error (`message` holds the code). */
function errorCode(err: unknown): string | null {
  const e = err as { code?: unknown; message?: unknown } | null;
  if (typeof e?.code === 'string') return e.code;
  if (typeof e?.message === 'string') return e.message;
  return null;
}

/** Handover is allowed for ready / unclaimed orders the staff has not handed over yet. */
function canHandover(order: StaffPickupOrder): boolean {
  return (order.status === 'ready_for_pickup' || order.status === 'unclaimed') && !order.handed_over_at;
}

/** Opens the phone dialer for the buyer (school plan: call the parent 15 min before the deadline). */
function callBuyer(phone: string) {
  const digits = phone.replace(/[^\d+]/g, '');
  if (!digits) return;
  Linking.openURL(`tel:${digits}`).catch(() => Alert.alert('โทรไม่สำเร็จ', `หมายเลข ${phone}`));
}

/** A ready order dated after today cannot be handed over yet (server rule). */
function isHandoverNotDue(order: StaffPickupOrder): boolean {
  return order.status === 'ready_for_pickup' && (order.pickup_date ?? '') > bangkokToday();
}

export default function StaffPickupScreen() {

  // Filters. `date` = null means "server's Bangkok today".
  const [date, setDate] = useState<string | null>(null);
  const [status, setStatus] = useState<StaffPickupFilterStatus | null>(null);
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');

  const [data, setData] = useState<StaffListPickupOrdersOutput | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Handover modal.
  const [handoverTarget, setHandoverTarget] = useState<StaffPickupOrder | null>(null);
  const [handoverCode, setHandoverCode] = useState('');
  const [handoverError, setHandoverError] = useState<string | null>(null);
  /** Set when the RPC answers HANDOVER_LOCKED (5 wrong codes / 15 min). */
  const [handoverLocked, setHandoverLocked] = useState(false);

  // Postpone modal.
  const [postponeTarget, setPostponeTarget] = useState<StaffPickupOrder | null>(null);
  const [postponeReason, setPostponeReason] = useState('');

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const activeRef = useRef(false);

  // Every load gets a request id; only the latest response is applied (stale filter/date responses are dropped).
  // A load requested while another is in flight is queued and runs once with the latest filters.
  const requestSeqRef = useRef(0);
  const inFlightRef = useRef(false);
  const reloadQueuedRef = useRef(false);
  const loadRef = useRef<(silent: boolean) => Promise<void>>(async () => {});

  // Debounce the search box (300 ms) before it becomes `p_search`.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchText.trim().slice(0, 50)), 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  const load = useCallback(
    async (silent: boolean): Promise<void> => {
      if (inFlightRef.current) {
        reloadQueuedRef.current = true;
        return;
      }
      const requestId = ++requestSeqRef.current;
      inFlightRef.current = true;
      if (!silent) setRefreshing(true);
      const isLatest = () => activeRef.current && requestId === requestSeqRef.current;
      try {
        const res = await staffListPickupOrders({ p_date: date, p_status: status, p_search: query || null });
        if (isLatest()) {
          setData(res);
          setLoadError(false);
        }
      } catch {
        if (isLatest()) setLoadError(true);
      } finally {
        inFlightRef.current = false;
        if (requestId === requestSeqRef.current) setRefreshing(false);
        if (reloadQueuedRef.current) {
          reloadQueuedRef.current = false;
          void loadRef.current(true);
        }
      }
    },
    [date, status, query]
  );

  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  // Starts the 15 s timer on focus; the cleanup clears it on blur and on unmount.
  useFocusEffect(
    useCallback(() => {
      activeRef.current = true;
      void load(true);
      const timer = setInterval(() => {
        void load(true);
      }, AUTO_REFRESH_MS);
      return () => {
        activeRef.current = false;
        clearInterval(timer);
      };
    }, [load])
  );

  const currentDate = data?.date ?? date ?? '';
  const counts = data?.counts ?? null;
  const orders = data?.orders ?? [];

  /** Runs one mutation at a time (double-tap safe). */
  const runExclusive = async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleUnclaimed = (order: StaffPickupOrder) => {
    Alert.alert('ไม่ได้มารับ', `ทำเครื่องหมายออเดอร์ ${order.order_no} เป็น "ไม่ได้มารับ" ใช่หรือไม่?\nผู้ซื้อยังรับได้ในวันเปิดรับถัดไป`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ยืนยัน',
        style: 'destructive',
        onPress: () =>
          void runExclusive(async () => {
            try {
              const res = await staffMarkUnclaimed([order.order_id]);
              const summary = skippedSummary(res.skipped);
              if (summary) Alert.alert('ไม่สามารถดำเนินการได้', summary);
              await load(true);
            } catch (err) {
              Alert.alert('ผิดพลาด', toThaiMessage(err));
            }
          }),
      },
    ]);
  };

  const submitPostpone = () => {
    const target = postponeTarget;
    if (!target) return;
    void runExclusive(async () => {
      try {
        const res = await staffPostponeOrder(target.order_id, postponeReason.trim() || null);
        setPostponeTarget(null);
        setPostponeReason('');
        Alert.alert('เลื่อนรอบแล้ว', `เลื่อนไปรับวันที่ ${formatThaiDate(res.pickup_date)}\nเลื่อนแล้ว ${res.postponed_count} ครั้ง`);
        await load(true);
      } catch (err) {
        Alert.alert('ผิดพลาด', toThaiMessage(err));
      }
    });
  };

  const openHandover = (order: StaffPickupOrder) => {
    if (isHandoverNotDue(order)) {
      Alert.alert('ยังไม่ถึงวันรับ', `ออเดอร์นี้ตั้งวันรับไว้ ${formatThaiDate(order.pickup_date ?? '')} จึงยังส่งมอบไม่ได้`);
      return;
    }
    setHandoverTarget(order);
    setHandoverCode('');
    setHandoverError(null);
    setHandoverLocked(false);
  };

  const closeHandover = () => {
    setHandoverTarget(null);
    setHandoverCode('');
    setHandoverError(null);
    setHandoverLocked(false);
  };

  const submitHandover = () => {
    const target = handoverTarget;
    if (!target || handoverLocked) return;
    const code = handoverCode.trim();
    if (!/^\d{4}$/.test(code)) {
      setHandoverError('กรุณากรอกรหัส 4 หลักจากผู้ซื้อ');
      return;
    }
    void runExclusive(async () => {
      try {
        const res = await staffHandoverOrder(target.order_id, code);
        closeHandover();
        Alert.alert(
          res.already_handed_over ? 'ส่งมอบไปแล้ว' : 'ส่งมอบสินค้าแล้ว',
          'ออเดอร์จะปิดเมื่อผู้ซื้อกดยืนยันว่าได้รับสินค้าแล้ว'
        );
        await load(true);
      } catch (err) {
        const code = errorCode(err);
        if (code === 'CODE_MISMATCH') {
          // The wrapper carries `attempts_left` in `extra`. Keep the modal open so staff can retype.
          const attemptsLeft = err instanceof ApiError ? err.extra?.attempts_left : undefined;
          setHandoverCode('');
          setHandoverError(
            typeof attemptsLeft === 'number'
              ? `รหัสไม่ถูกต้อง เหลือ ${attemptsLeft} ครั้ง`
              : 'รหัสไม่ถูกต้อง กรุณาตรวจสอบรหัส 4 หลักอีกครั้ง'
          );
        } else if (code === 'HANDOVER_LOCKED') {
          setHandoverCode('');
          setHandoverLocked(true);
          setHandoverError(toThaiMessage(err));
        } else if (code === 'NOT_FOUND' || code === 'INVALID_STATE' || code === 'WRONG_FULFILLMENT') {
          // The order changed under us: close the modal and show the fresh list.
          closeHandover();
          Alert.alert('ไม่สามารถส่งมอบได้', toThaiMessage(err));
          await load(true);
        } else {
          setHandoverError(toThaiMessage(err));
        }
      }
    });
  };

  const renderOrder = ({ item: order }: { item: StaffPickupOrder }) => {
    const style = ORDER_STATUS_COLOR[order.status];
    const itemsSummary = order.items.map((i) => `${i.product_name} ×${i.qty}`).join(' · ');
    const handedOver = !!order.handed_over_at && order.status !== 'completed';
    const showHandover = canHandover(order);
    const notDue = isHandoverNotDue(order);
    const showUnclaimed = order.status === 'ready_for_pickup' && !order.handed_over_at;
    const showPostpone = ['paid', 'preparing', 'to_school', 'ready_for_pickup'].includes(order.status) && !order.handed_over_at;

    return (
      <View className="bg-white rounded-card border border-line mb-3 p-4">
        <View className="flex-row items-start justify-between">
          <View className="flex-1 mr-2">
            <Text className="font-kanit-medium text-lg text-ink" numberOfLines={1}>
              {order.buyer_name}
            </Text>
            <Text className="font-kanit text-caption text-ink-3 mt-0.5">
              {order.order_no}
              {order.shop_name ? ` · ${order.shop_name}` : ''}
            </Text>
            {order.buyer_phone ? (
              <TouchableOpacity
                onPress={() => callBuyer(order.buyer_phone as string)}
                accessibilityRole="button"
                accessibilityLabel={`โทรหา ${order.buyer_name}`}
                className="self-start flex-row items-center bg-sky-50 border border-sky-200 rounded-card px-2.5 py-1.5 mt-2"
              >
                <Ionicons name="call-outline" size={12} color={colors.info} />
                <Text className="font-kanit-medium text-caption text-sky-700 ml-1.5">โทร {order.buyer_phone}</Text>
              </TouchableOpacity>
            ) : (
              <Text className="font-kanit text-caption text-ink-3 mt-1">ไม่มีเบอร์โทรในระบบ</Text>
            )}
          </View>
          <View style={{ backgroundColor: style?.bg ?? colors.page, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
            <Text className="font-kanit-medium" style={{ color: style?.color ?? colors.ink3, fontSize: 11 }}>
              {ORDER_STATUS_LABEL[order.status]}
            </Text>
          </View>
        </View>

        <Text className="font-kanit text-small text-ink-2 mt-2" numberOfLines={2}>
          {itemsSummary || `${order.item_count} รายการ`}
        </Text>

        <View className="flex-row flex-wrap mt-2" style={{ gap: 6 }}>
          {order.buyer_arrived_at && (
            <View className="bg-brand-soft rounded-card px-2 py-0.5">
              <Text className="font-kanit-medium text-caption text-brand">ผู้ซื้อถึงแล้ว {formatTimeHM(order.buyer_arrived_at)}</Text>
            </View>
          )}
          {handedOver && (
            <View className="bg-sky-100 rounded-card px-2 py-0.5">
              <Text className="font-kanit-medium text-caption text-sky-700">ส่งมอบแล้ว รอผู้ซื้อยืนยัน</Text>
            </View>
          )}
          {order.status === 'unclaimed' && (
            <View className="bg-warn-soft rounded-card px-2 py-0.5">
              <Text className="font-kanit-medium text-caption text-warn">ไม่รับประกันความสดใหม่</Text>
            </View>
          )}
          {order.postponed_count > 0 && (
            <View className="bg-slate-200 rounded-card px-2 py-0.5">
              <Text className="font-kanit-medium text-caption text-ink-2">เลื่อนมา {order.postponed_count} ครั้ง</Text>
            </View>
          )}
        </View>

        {(showHandover || showUnclaimed || showPostpone) && (
          <View className="flex-row flex-wrap mt-3 border-t border-line pt-3" style={{ gap: 8 }}>
            {showHandover && (
              <ActionButton
                label={notDue ? 'ยังไม่ถึงวันรับ' : 'ส่งมอบด้วยรหัส'}
                tone="primary"
                onPress={() => openHandover(order)}
                disabled={busy || notDue}
              />
            )}
            {showUnclaimed && <ActionButton label="ไม่มารับ" tone="red" onPress={() => handleUnclaimed(order)} disabled={busy} />}
            {showPostpone && (
              <ActionButton
                label="เลื่อนรอบ"
                tone="grey"
                onPress={() => {
                  setPostponeReason('');
                  setPostponeTarget(order);
                }}
                disabled={busy}
              />
            )}
          </View>
        )}
      </View>
    );
  };

  const isInitialLoading = data === null && !loadError;

  return (
    <View className="flex-1 bg-page">
      <HeaderBackdrop tone="work">
        <ScreenHeader title="รับของที่โรงเรียน" variant="transparent" />
        <View className="px-4 pb-3">

        {/* Date with ◀ ▶ arrows */}
        <View className="flex-row items-center justify-between mt-1 bg-card rounded-section">
          <TouchableOpacity
            onPress={() => setDate(shiftDate(currentDate, -1))}
            disabled={!currentDate}
            className="w-10 h-10 items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="วันก่อนหน้า"
          >
            <Ionicons name="chevron-back" size={16} color={colors.brand} />
          </TouchableOpacity>
          <Text className="font-kanit-medium text-body text-ink">
            {currentDate ? formatThaiDate(currentDate) : 'กำลังโหลด...'}
          </Text>
          <TouchableOpacity
            onPress={() => setDate(shiftDate(currentDate, 1))}
            disabled={!currentDate}
            className="w-10 h-10 items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="วันถัดไป"
          >
            <Ionicons name="chevron-forward" size={16} color={colors.brand} />
          </TouchableOpacity>
        </View>
        {date !== null && (
          <TouchableOpacity onPress={() => setDate(null)} className="self-center -mt-1 mb-1">
            <Text className="font-kanit text-caption text-brand">กลับไปวันนี้</Text>
          </TouchableOpacity>
        )}

        <View className="flex-row items-center bg-card border border-line rounded-full px-3 mt-2">
          <Ionicons name="search-outline" size={14} color={colors.ink4} />
          <TextInput
            value={searchText}
            onChangeText={setSearchText}
            placeholder="ค้นหาชื่อ / รหัส 4 หลัก / เลขออเดอร์"
            placeholderTextColor={colors.ink4}
            className="flex-1 ml-2 py-2.5 font-kanit text-body text-ink"
            returnKeyType="search"
            maxLength={50}
            accessibilityLabel="ค้นหาออเดอร์"
          />
          {searchText.length > 0 && (
            <TouchableOpacity onPress={() => setSearchText('')} className="p-1" accessibilityRole="button" accessibilityLabel="ล้างคำค้นหา">
              <Ionicons name="close-circle-outline" size={15} color={colors.ink4} />
            </TouchableOpacity>
          )}
        </View>
        </View>
      </HeaderBackdrop>

      {/* Status filter chips with counts */}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 10 }}>
          {STATUS_FILTERS.map((f) => {
            const active = status === f.key;
            const count = counts ? counts[f.count] : null;
            return (
              <TouchableOpacity
                key={f.label}
                onPress={() => setStatus(f.key)}
                className={`px-3.5 py-1.5 rounded-full border mr-2 ${active ? 'bg-brand border-brand' : 'bg-white border-line'}`}
              >
                <Text className={`font-kanit-medium text-small ${active ? 'text-white' : 'text-ink-2'}`}>
                  {f.label}
                  {count !== null ? ` ${count}` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {isInitialLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      ) : loadError && data === null ? (
        <View className="flex-1 items-center justify-center px-8">
          <Ionicons name="warning-outline" size={28} color={colors.sale} />
          <Text className="font-kanit-medium text-title text-ink-2 mt-4">โหลดรายการไม่สำเร็จ</Text>
          <TouchableOpacity onPress={() => void load(false)} className="bg-brand rounded-card px-6 py-3 mt-5">
            <Text className="font-kanit-medium text-body text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(o) => String(o.order_id)}
          renderItem={renderOrder}
          extraData={busy}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40, flexGrow: 1 }}
          ListFooterComponent={<DoodleFill />}
          ListFooterComponentStyle={{ flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(false)} tintColor={colors.brand} />}
          ListHeaderComponent={
            loadError ? (
              <View className="bg-sale-soft border border-sale rounded-card p-3 mb-3">
                <Text className="font-kanit-medium text-small text-sale">รีเฟรชไม่สำเร็จ แสดงข้อมูลล่าสุดที่โหลดได้</Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            <View className="items-center py-20">
              <Ionicons name="file-tray-outline" size={28} color={colors.ink4} />
              <Text className="font-kanit-medium text-body text-ink-3 mt-3">ไม่มีรายการในเงื่อนไขนี้</Text>
            </View>
          }
        />
      )}

      {/* ส่งมอบด้วยรหัส: 4-digit code modal */}
      <Modal visible={handoverTarget !== null} animationType="slide" transparent onRequestClose={closeHandover}>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-2xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-4">
              <Text className="font-kanit-medium text-title text-ink">ส่งมอบสินค้า</Text>
              <TouchableOpacity onPress={closeHandover} disabled={busy} accessibilityRole="button" accessibilityLabel="ปิด">
                <Ionicons name="close" size={18} color={colors.ink4} />
              </TouchableOpacity>
            </View>

            {handoverTarget && (
              <View className="bg-page rounded-card border border-line p-3 mb-4">
                <Text className="font-kanit-medium text-body text-ink">{handoverTarget.buyer_name}</Text>
                <Text className="font-kanit text-caption text-ink-3 mt-0.5">{handoverTarget.order_no}</Text>
                <Text className="font-kanit text-small text-ink-2 mt-1" numberOfLines={3}>
                  {handoverTarget.items.map((i) => `${i.product_name} ×${i.qty}`).join(' · ')}
                </Text>
              </View>
            )}

            <Text className="font-kanit-medium text-body text-ink-2 mb-2">กรอกรหัส 4 หลักที่ผู้ซื้อแสดง</Text>
            <TextInput
              value={handoverCode}
              onChangeText={(t) => {
                setHandoverCode(t.replace(/\D/g, '').slice(0, 4));
                setHandoverError(null);
              }}
              keyboardType="number-pad"
              maxLength={4}
              editable={!handoverLocked}
              autoFocus
              placeholder="0000"
              placeholderTextColor={colors.ink4}
              textAlign="center"
              accessibilityLabel="รหัสรับของ 4 หลัก"
              className="bg-white border border-line rounded-card py-3 font-kanit-medium text-3xl text-ink tracking-[10px]"
            />
            {handoverError && <Text className="font-kanit-medium text-small text-sale mt-2 text-center">{handoverError}</Text>}

            <TouchableOpacity
              onPress={submitHandover}
              disabled={busy || handoverLocked}
              className={`mt-5 rounded-card py-3.5 items-center ${busy || handoverLocked ? 'bg-slate-300' : 'bg-brand'}`}
            >
              {busy ? <ActivityIndicator color="white" /> : <Text className="font-kanit-medium text-title text-white">ยืนยันส่งมอบ</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* เลื่อนรอบ: optional reason */}
      <Modal visible={postponeTarget !== null} animationType="slide" transparent onRequestClose={() => setPostponeTarget(null)}>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-2xl px-5 pt-6 pb-10">
            <Text className="font-kanit-medium text-title text-ink mb-1">เลื่อนรอบรับ</Text>
            <Text className="font-kanit text-small text-ink-3 mb-4">
              {postponeTarget ? `ออเดอร์ ${postponeTarget.order_no} จะถูกเลื่อนไปรอบเปิดรับถัดไปที่ยังไม่เต็ม` : ''}
            </Text>
            <Text className="font-kanit-medium text-small text-ink-2 mb-1.5">เหตุผล (ไม่บังคับ)</Text>
            <TextInput
              value={postponeReason}
              onChangeText={setPostponeReason}
              placeholder="เช่น ของยังมาไม่ครบ"
              placeholderTextColor={colors.ink4}
              maxLength={200}
              className="bg-page border border-line rounded-card px-4 py-3 font-kanit text-body text-ink mb-5"
            />
            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => setPostponeTarget(null)}
                disabled={busy}
                className="flex-1 border border-line py-3.5 rounded-card items-center"
              >
                <Text className="font-kanit-medium text-body text-ink-2">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={submitPostpone}
                disabled={busy}
                className={`flex-1 py-3.5 rounded-card items-center ${busy ? 'bg-slate-300' : 'bg-slate-700'}`}
              >
                {busy ? <ActivityIndicator color="white" /> : <Text className="font-kanit-medium text-body text-white">ยืนยันเลื่อนรอบ</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function ActionButton({
  label,
  tone,
  onPress,
  disabled,
}: {
  label: string;
  tone: 'primary' | 'red' | 'grey';
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles: Record<typeof tone, string> = {
    primary: 'bg-brand',
    red: 'bg-sale',
    grey: 'bg-slate-200',
  };
  const text = tone === 'grey' ? 'text-ink-2' : 'text-white';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      className={`rounded-card px-3 py-2 ${styles[tone]} ${disabled ? 'opacity-50' : ''}`}
    >
      <Text className={`font-kanit-medium text-small ${text}`}>{label}</Text>
    </TouchableOpacity>
  );
}
