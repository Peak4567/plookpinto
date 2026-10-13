import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  staffHandoverOrder,
  staffListPickupOrders,
  staffMarkReady,
  staffMarkUnclaimed,
  staffPostponeOrder,
  type StaffListPickupOrdersOutput,
  type StaffPickupCounts,
  type StaffPickupOrder,
  type StaffPickupStatus,
  type StaffSkipReason,
} from '../../../../lib/api/staff';
import { ApiError } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import {
  formatThaiDateLong,
  formatTimeHM,
  ORDER_STATUS_COLOR,
  orderStatusLabel,
  STAFF_SKIP_REASON_LABEL,
} from '../../../../lib/labels';

/** DESIGN-V3 E.4: the list auto-refreshes every 15 s while the screen is focused. */
const AUTO_REFRESH_MS = 15_000;
/** `staff_mark_ready` / `staff_mark_unclaimed` accept 1..100 ids per call. */
const BULK_CHUNK = 100;

const STATUS_FILTERS: { key: StaffPickupStatus | null; label: string; count: keyof StaffPickupCounts }[] = [
  { key: null, label: 'ทั้งหมด', count: 'total' },
  { key: 'paid', label: 'รอแพ็ก', count: 'paid' },
  { key: 'ready_for_pickup', label: 'พร้อมรับ', count: 'ready_for_pickup' },
  { key: 'picked_up', label: 'รับแล้ว', count: 'picked_up' },
  { key: 'unclaimed', label: 'ไม่ได้มารับ', count: 'unclaimed' },
];

/** Adds (`delta` > 0) or subtracts days from a `YYYY-MM-DD` string. */
function shiftDate(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

/** Today in Asia/Bangkok as `YYYY-MM-DD` (UTC+7, no Intl). */
function bangkokToday(): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Thai text for a skip reason; unknown codes fall back to the raw code. */
function skipReasonText(reason: StaffSkipReason): string {
  return STAFF_SKIP_REASON_LABEL[reason] ?? reason;
}

/** Error code from an ApiError (`code`) or from a raw RPC message that is itself a code. */
function errorCode(err: unknown): string | null {
  const e = err as { code?: unknown; message?: unknown } | null;
  if (typeof e?.code === 'string') return e.code;
  if (typeof e?.message === 'string') return e.message;
  return null;
}

function skippedSummary(skipped: { order_id: number | null; reason: StaffSkipReason }[]): string | null {
  if (skipped.length === 0) return null;
  const lines = skipped.map((s) =>
    s.order_id === null ? skipReasonText(s.reason) : `ออเดอร์ #${s.order_id}: ${skipReasonText(s.reason)}`
  );
  return `ข้ามไป ${skipped.length} รายการ\n${lines.join('\n')}`;
}

export default function StaffPickupScreen() {
  const router = useRouter();

  // Filters. `date` = null means "server's Bangkok today".
  const [date, setDate] = useState<string | null>(null);
  const [status, setStatus] = useState<StaffPickupStatus | null>(null);
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');

  const [data, setData] = useState<StaffListPickupOrdersOutput | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Selection (bulk "พร้อมรับ").
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  // Handover modal.
  const [handoverTarget, setHandoverTarget] = useState<StaffPickupOrder | null>(null);
  const [handoverCode, setHandoverCode] = useState('');
  const [handoverError, setHandoverError] = useState<string | null>(null);
  /** C1: set when `staff_handover_order` answers HANDOVER_LOCKED (5 wrong codes / 15 min). */
  const [handoverLocked, setHandoverLocked] = useState(false);

  // Postpone modal.
  const [postponeTarget, setPostponeTarget] = useState<StaffPickupOrder | null>(null);
  const [postponeReason, setPostponeReason] = useState('');

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const activeRef = useRef(false);

  // F3: every load gets a request id; a response is applied only if it belongs to the latest request
  // (stale responses from an older filter/date are dropped). A load requested while another one is in
  // flight is queued and runs once with the latest filters, instead of being silently skipped.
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
        const res = await staffListPickupOrders({
          p_date: date,
          p_status: status,
          p_search: query || null,
        });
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

  const markReadyIds = async (ids: number[]): Promise<string[]> => {
    const skippedLines: string[] = [];
    for (let i = 0; i < ids.length; i += BULK_CHUNK) {
      const res = await staffMarkReady({ p_order_ids: ids.slice(i, i + BULK_CHUNK) });
      const summary = skippedSummary(res.skipped);
      if (summary) skippedLines.push(summary);
    }
    return skippedLines;
  };

  const handleMarkReadySingle = (order: StaffPickupOrder) =>
    runExclusive(async () => {
      try {
        const skipped = await markReadyIds([order.order_id]);
        if (skipped.length > 0) Alert.alert('ยังไม่ได้ตั้งเป็นพร้อมรับ', skipped.join('\n'));
        await load(true);
      } catch (err) {
        Alert.alert('ผิดพลาด', toThaiMessage(err));
      }
    });

  const handleMarkReadySelected = () => {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    void runExclusive(async () => {
      try {
        const skipped = await markReadyIds(ids);
        setSelected(new Set());
        setSelectMode(false);
        if (skipped.length > 0) Alert.alert('บางรายการยังไม่ได้ตั้งเป็นพร้อมรับ', skipped.join('\n\n'));
        await load(true);
      } catch (err) {
        Alert.alert('ผิดพลาด', toThaiMessage(err));
      }
    });
  };

  const handleMarkAllPaid = () => {
    const total = counts?.paid ?? 0;
    if (total === 0) return;
    Alert.alert('พร้อมรับทั้งหมด', `ตั้งทุกออเดอร์รอแพ็กของวันนี้ (${total} รายการ) เป็นพร้อมรับใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ยืนยัน',
        onPress: () =>
          void runExclusive(async () => {
            try {
              // Fetch every paid order of the day (ignores the current search/status filter).
              const paid = await staffListPickupOrders({ p_date: currentDate || null, p_status: 'paid', p_limit: 200 });
              const ids = paid.orders.map((o) => o.order_id);
              const skipped = await markReadyIds(ids);
              if (skipped.length > 0) Alert.alert('บางรายการยังไม่ได้ตั้งเป็นพร้อมรับ', skipped.join('\n\n'));
              await load(true);
            } catch (err) {
              Alert.alert('ผิดพลาด', toThaiMessage(err));
            }
          }),
      },
    ]);
  };

  const handleUnclaimed = (order: StaffPickupOrder) => {
    Alert.alert('ไม่ได้มารับ', `ทำเครื่องหมายออเดอร์ ${order.order_no} เป็น "ไม่ได้มารับ" ใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ยืนยัน',
        style: 'destructive',
        onPress: () =>
          void runExclusive(async () => {
            try {
              const res = await staffMarkUnclaimed({ p_order_ids: [order.order_id] });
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
        const res = await staffPostponeOrder({
          p_order_id: target.order_id,
          p_reason: postponeReason.trim() || null,
        });
        setPostponeTarget(null);
        setPostponeReason('');
        Alert.alert(
          'เลื่อนรอบแล้ว',
          `เลื่อนไปรับวันที่ ${formatThaiDateLong(res.pickup_date)}\nรหัสรับใหม่: ${res.pickup_code}`
        );
        await load(true);
      } catch (err) {
        Alert.alert('ผิดพลาด', toThaiMessage(err));
      }
    });
  };

  const openHandover = (order: StaffPickupOrder) => {
    // F3: a pickup scheduled for a later day cannot be handed over yet.
    if (order.pickup_date > bangkokToday()) {
      Alert.alert('ยังไม่ถึงวันรับ', `ออเดอร์นี้ตั้งวันรับไว้ ${formatThaiDateLong(order.pickup_date)} จึงยังส่งมอบไม่ได้`);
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
      setHandoverError('กรุณากรอกรหัส 4 หลักจากผู้ปกครอง');
      return;
    }
    void runExclusive(async () => {
      try {
        await staffHandoverOrder({ p_order_id: target.order_id, p_code: code });
        closeHandover();
        await load(true);
      } catch (err) {
        const errCode = errorCode(err);
        if (errCode === 'CODE_MISMATCH') {
          // C1: the wrapper carries `attempts_left` in `extra`. Keep the modal open so staff can retype.
          const attemptsLeft = err instanceof ApiError ? err.extra?.attempts_left : undefined;
          setHandoverCode('');
          setHandoverError(
            typeof attemptsLeft === 'number'
              ? `รหัสไม่ถูกต้อง เหลือ ${attemptsLeft} ครั้ง`
              : 'รหัสไม่ถูกต้อง กรุณาตรวจสอบรหัส 4 หลักอีกครั้ง'
          );
        } else if (errCode === 'HANDOVER_LOCKED') {
          setHandoverCode('');
          setHandoverLocked(true);
          setHandoverError(toThaiMessage(err));
        } else if (errCode === 'NOT_FOUND' || errCode === 'INVALID_STATE' || errCode === 'WRONG_FULFILLMENT') {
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

  const toggleSelected = (order: StaffPickupOrder) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(order.order_id)) next.delete(order.order_id);
      else next.add(order.order_id);
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelected(new Set());
  };

  const renderOrder = ({ item: order }: { item: StaffPickupOrder }) => {
    const isPaid = order.status === 'paid';
    const isSelected = selected.has(order.order_id);
    const itemsSummary = order.items.map((i) => `${i.product_name} ×${i.qty}`).join(' · ');
    const canHandover = order.status === 'paid' || order.status === 'ready_for_pickup' || order.status === 'unclaimed';
    // F3: pickup dated after today (Bangkok) cannot be handed over yet.
    const handoverNotDue = order.pickup_date > bangkokToday();

    return (
      <TouchableOpacity
        activeOpacity={selectMode && !isPaid ? 1 : 0.7}
        onPress={() => {
          if (selectMode && isPaid) toggleSelected(order);
        }}
        onLongPress={() => {
          if (!selectMode && isPaid) {
            setSelectMode(true);
            setSelected(new Set([order.order_id]));
          }
        }}
        delayLongPress={350}
        className={`bg-white rounded-xl border mb-3 p-4 ${isSelected ? 'border-[#5b8c4d] bg-[#f1f7ec]' : 'border-slate-200'}`}
        style={{ opacity: selectMode && !isPaid ? 0.5 : 1 }}
      >
        <View className="flex-row items-start justify-between">
          <View className="flex-1 mr-2">
            {/* C2: the pickup code is not shown to staff; the buyer's 4-digit code is typed at handover. */}
            <Text className="font-ibm-bold text-lg text-slate-900" numberOfLines={1}>
              {order.buyer_name}
            </Text>
            <Text className="font-ibm text-[11px] text-slate-400 mt-0.5">{order.order_no}</Text>
          </View>
          {selectMode && isPaid ? (
            <FontAwesome name={isSelected ? 'check-square' : 'square-o'} size={22} color="#5b8c4d" />
          ) : (
            <Text className={`font-ibm-bold text-xs ${ORDER_STATUS_COLOR[order.status] ?? 'text-slate-500'}`}>
              {orderStatusLabel(order.status, 'pickup')}
            </Text>
          )}
        </View>

        <Text className="font-ibm text-xs text-slate-600 mt-2" numberOfLines={2}>
          {itemsSummary || `${order.item_count} รายการ`}
        </Text>

        <View className="flex-row flex-wrap mt-2" style={{ gap: 6 }}>
          {order.arrived_at && (
            <View className="bg-emerald-100 rounded-md px-2 py-0.5">
              <Text className="font-ibm-bold text-[10px] text-emerald-700">ถึงแล้ว {formatTimeHM(order.arrived_at)}</Text>
            </View>
          )}
          {order.is_late_pickup && (
            <View className="bg-amber-100 rounded-md px-2 py-0.5">
              <Text className="font-ibm-bold text-[10px] text-amber-700">มารับล่าช้า</Text>
            </View>
          )}
          {order.postponed_count > 0 && (
            <View className="bg-slate-200 rounded-md px-2 py-0.5">
              <Text className="font-ibm-bold text-[10px] text-slate-600">เลื่อนมา</Text>
            </View>
          )}
        </View>

        {!selectMode && canHandover && (
          <View className="flex-row flex-wrap mt-3 border-t border-slate-100 pt-3" style={{ gap: 8 }}>
            {order.status === 'paid' && (
              <ActionButton label="พร้อมรับ" tone="green" onPress={() => void handleMarkReadySingle(order)} disabled={busy} />
            )}
            <ActionButton
              label={handoverNotDue ? 'ยังไม่ถึงวันรับ' : 'ส่งมอบแล้ว'}
              tone="primary"
              onPress={() => openHandover(order)}
              disabled={busy || handoverNotDue}
            />
            {order.status === 'ready_for_pickup' && (
              <ActionButton label="ไม่มารับ" tone="red" onPress={() => handleUnclaimed(order)} disabled={busy} />
            )}
            <ActionButton
              label="เลื่อนไปรอบถัดไป"
              tone="grey"
              onPress={() => {
                setPostponeReason('');
                setPostponeTarget(order);
              }}
              disabled={busy}
            />
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const isInitialLoading = data === null && !loadError;

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-3 border-b border-slate-100">
        <View className="flex-row items-center justify-between">
          <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
            <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
          </TouchableOpacity>
          <Text className="font-ibm-bold text-base text-slate-800">รับสินค้าที่ประตู 7</Text>
          {counts && counts.paid > 0 && !selectMode ? (
            <TouchableOpacity onPress={handleMarkAllPaid} disabled={busy} className="bg-[#e2edd9] rounded-lg px-2.5 py-1.5">
              <Text className="font-ibm-bold text-[11px] text-[#5b8c4d]">พร้อมรับทั้งหมด</Text>
            </TouchableOpacity>
          ) : (
            <View style={{ width: 70 }} />
          )}
        </View>

        {/* Date with ◀ ▶ arrows */}
        <View className="flex-row items-center justify-between mt-3">
          <TouchableOpacity
            onPress={() => setDate(shiftDate(currentDate, -1))}
            disabled={!currentDate}
            className="w-10 h-10 items-center justify-center"
          >
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          </TouchableOpacity>
          <Text className="font-ibm-bold text-sm text-slate-800">
            {currentDate ? formatThaiDateLong(currentDate) : 'กำลังโหลด...'}
          </Text>
          <TouchableOpacity
            onPress={() => setDate(shiftDate(currentDate, 1))}
            disabled={!currentDate}
            className="w-10 h-10 items-center justify-center"
          >
            <FontAwesome name="chevron-right" size={16} color="#5b8c4d" />
          </TouchableOpacity>
        </View>
        {date !== null && (
          <TouchableOpacity onPress={() => setDate(null)} className="self-center -mt-1 mb-1">
            <Text className="font-ibm text-[11px] text-[#5b8c4d]">กลับไปวันนี้</Text>
          </TouchableOpacity>
        )}

        <View className="flex-row items-center bg-slate-50 border border-slate-200 rounded-xl px-3 mt-2">
          <FontAwesome name="search" size={14} color="#94a3b8" />
          <TextInput
            value={searchText}
            onChangeText={setSearchText}
            placeholder="ค้นหาชื่อ / รหัส 4 หลัก / เลขออเดอร์"
            placeholderTextColor="#94a3b8"
            className="flex-1 ml-2 py-2.5 font-ibm text-sm text-slate-800"
            returnKeyType="search"
            maxLength={50}
          />
          {searchText.length > 0 && (
            <TouchableOpacity onPress={() => setSearchText('')} className="p-1">
              <FontAwesome name="times-circle" size={15} color="#cbd5e1" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Status filter chips with counts */}
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 10 }}
        >
          {STATUS_FILTERS.map((f) => {
            const active = status === f.key;
            const count = counts ? counts[f.count] : null;
            return (
              <TouchableOpacity
                key={f.label}
                onPress={() => setStatus(f.key)}
                className={`px-3.5 py-1.5 rounded-full border mr-2 ${active ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
              >
                <Text className={`font-ibm-bold text-xs ${active ? 'text-white' : 'text-slate-600'}`}>
                  {f.label}
                  {count !== null ? ` ${count}` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {selectMode && (
        <View className="mx-4 mb-2 flex-row items-center justify-between bg-[#e2edd9] rounded-xl px-3 py-2">
          <Text className="font-ibm-bold text-xs text-[#5b8c4d]">เลือกแล้ว {selected.size} รายการ (แตะเพื่อเลือก)</Text>
          <TouchableOpacity onPress={exitSelectMode}>
            <Text className="font-ibm-bold text-xs text-slate-600">ยกเลิกการเลือก</Text>
          </TouchableOpacity>
        </View>
      )}

      {isInitialLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      ) : loadError && data === null ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดรายการไม่สำเร็จ</Text>
          <TouchableOpacity onPress={() => void load(false)} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(o) => String(o.order_id)}
          renderItem={renderOrder}
          extraData={{ selected, selectMode, busy }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: selectMode ? 100 : 40, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(false)} tintColor="#5b8c4d" />}
          ListHeaderComponent={
            loadError ? (
              <View className="bg-red-50 border border-red-200 rounded-xl p-3 mb-3">
                <Text className="font-ibm-bold text-xs text-red-600">รีเฟรชไม่สำเร็จ แสดงข้อมูลล่าสุดที่โหลดได้</Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            <View className="items-center py-20">
              <FontAwesome name="inbox" size={28} color="#94a3b8" />
              <Text className="font-ibm-bold text-sm text-slate-500 mt-3">ไม่มีรายการในเงื่อนไขนี้</Text>
            </View>
          }
        />
      )}

      {selectMode && (
        <View className="absolute left-0 right-0 bottom-0 bg-white border-t border-slate-200 px-4 pt-3 pb-8">
          <TouchableOpacity
            onPress={handleMarkReadySelected}
            disabled={busy || selected.size === 0}
            className={`rounded-xl py-3.5 items-center ${selected.size === 0 || busy ? 'bg-slate-300' : 'bg-[#5b8c4d]'}`}
          >
            {busy ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text className="font-ibm-bold text-base text-white">พร้อมรับ ({selected.size})</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* ส่งมอบแล้ว: 4-digit code modal */}
      <Modal visible={handoverTarget !== null} animationType="slide" transparent onRequestClose={closeHandover}>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-2xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-4">
              <Text className="font-ibm-bold text-base text-slate-800">ส่งมอบสินค้า</Text>
              <TouchableOpacity onPress={closeHandover} disabled={busy}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            {handoverTarget && (
              <View className="bg-slate-50 rounded-xl border border-slate-200 p-3 mb-4">
                <Text className="font-ibm-bold text-sm text-slate-800">{handoverTarget.buyer_name}</Text>
                <Text className="font-ibm text-[11px] text-slate-500 mt-0.5">{handoverTarget.order_no}</Text>
                <Text className="font-ibm text-xs text-slate-600 mt-1" numberOfLines={3}>
                  {handoverTarget.items.map((i) => `${i.product_name} ×${i.qty}`).join(' · ')}
                </Text>
              </View>
            )}

            <Text className="font-ibm-bold text-sm text-slate-700 mb-2">กรอกรหัส 4 หลักจากผู้ปกครอง</Text>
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
              placeholderTextColor="#cbd5e1"
              textAlign="center"
              className="bg-white border border-slate-300 rounded-xl py-3 font-ibm-bold text-3xl text-slate-900 tracking-[10px]"
            />
            {handoverError && (
              <Text className="font-ibm-bold text-xs text-red-600 mt-2 text-center">{handoverError}</Text>
            )}

            <TouchableOpacity
              onPress={submitHandover}
              disabled={busy || handoverLocked}
              className={`mt-5 rounded-xl py-3.5 items-center ${busy || handoverLocked ? 'bg-slate-300' : 'bg-[#5b8c4d]'}`}
            >
              {busy ? <ActivityIndicator color="white" /> : <Text className="font-ibm-bold text-base text-white">ยืนยันส่งมอบ</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* เลื่อนไปรอบถัดไป: optional reason */}
      <Modal visible={postponeTarget !== null} animationType="slide" transparent onRequestClose={() => setPostponeTarget(null)}>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-2xl px-5 pt-6 pb-10">
            <Text className="font-ibm-bold text-base text-slate-800 mb-1">เลื่อนไปรอบถัดไป</Text>
            <Text className="font-ibm text-xs text-slate-500 mb-4">
              {postponeTarget ? `ออเดอร์ ${postponeTarget.order_no} จะถูกเลื่อนไปรอบเปิดรับถัดไป และได้รหัสรับใหม่` : ''}
            </Text>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เหตุผล (ไม่บังคับ)</Text>
            <TextInput
              value={postponeReason}
              onChangeText={setPostponeReason}
              placeholder="เช่น ของยังมาไม่ครบ"
              placeholderTextColor="#94a3b8"
              maxLength={200}
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-5"
            />
            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => setPostponeTarget(null)}
                disabled={busy}
                className="flex-1 border border-slate-300 py-3.5 rounded-xl items-center"
              >
                <Text className="font-ibm-bold text-sm text-slate-600">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={submitPostpone}
                disabled={busy}
                className={`flex-1 py-3.5 rounded-xl items-center ${busy ? 'bg-slate-300' : 'bg-slate-700'}`}
              >
                {busy ? <ActivityIndicator color="white" /> : <Text className="font-ibm-bold text-sm text-white">ยืนยันเลื่อนรอบ</Text>}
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
  tone: 'green' | 'primary' | 'red' | 'grey';
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles: Record<typeof tone, string> = {
    green: 'bg-emerald-600',
    primary: 'bg-[#5b8c4d]',
    red: 'bg-red-500',
    grey: 'bg-slate-200',
  };
  const text = tone === 'grey' ? 'text-slate-700' : 'text-white';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      className={`rounded-lg px-3 py-2 ${styles[tone]} ${disabled ? 'opacity-50' : ''}`}
    >
      <Text className={`font-ibm-bold text-xs ${text}`}>{label}</Text>
    </TouchableOpacity>
  );
}
