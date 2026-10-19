import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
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
import { formatPickupDateThai } from '../../../../components/PickupPreviewCard';
import { callRpc } from '../../../../lib/api/core';
import { adminListUnscheduledPickups, adminSetPickupDate, getOrderPickup, type UnscheduledPickupRow } from '../../../../lib/api/pickup';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDate, formatDateTime } from '../../../../lib/format';
import {
  DELIVERY_METHOD_LABEL,
  ESCROW_STATUS_LABEL,
  ORDER_STATUS_COLOR,
  ORDER_STATUS_LABEL,
  RETURN_STATUS_LABEL,
  type DeliveryMethod,
  type EscrowStatus,
  type OrderStatus,
  type ReturnStatus,
} from '../../../../lib/shipping';
import { supabase } from '../../../../lib/supabase';

interface Order {
  id: string;
  order_no: string;
  total_amount: string;
  status: OrderStatus;
  created_at: string;
  buyer_name: string;
  item_count: string;
  delivery_method: DeliveryMethod | null;
  escrow_status: EscrowStatus | null;
  seller_username: string | null;
  return_status: ReturnStatus | null;
  return_ticket_id: number | null;
  auto_close_at: string | null;
  shipped_at: string | null;
  payment_id: number | null;
  pickup_date: string | null;
}

type ResolveDecision = 'refund' | 'reject';

const CANCELLABLE: OrderStatus[] = ['pending_payment', 'paid', 'preparing', 'to_school'];
/** สถานะที่แอดมินเปลี่ยนวันรับได้ (ตรงกับ admin_set_pickup_date) */
const PICKUP_DATE_EDITABLE: string[] = ['paid', 'preparing', 'to_school', 'ready_for_pickup', 'unclaimed'];
const PICKUP_CODE_VIEWABLE: string[] = ['paid', 'preparing', 'to_school', 'ready_for_pickup', 'unclaimed'];

const RETURN_STATUS_COLOR: Record<ReturnStatus, { color: string; bg: string }> = {
  open: { color: '#d97706', bg: '#fffbeb' },
  refunded: { color: '#059669', bg: '#ecfdf5' },
  rejected: { color: '#64748b', bg: '#f1f5f9' },
};

const AUTO_CLOSE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateString(value: string) {
  if (!AUTO_CLOSE_DATE_PATTERN.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

type CostBearer = 'school' | 'shop_clawback';

const COST_BEARER_OPTIONS: { value: CostBearer; label: string; hint: string }[] = [
  {
    value: 'school',
    label: 'โรงเรียนรับภาระ (school)',
    hint: 'คืนเงินให้ผู้ซื้อจากเงินโครงการ บันทึกเป็นต้นทุนของโรงเรียน ร้านไม่ถูกหัก',
  },
  {
    value: 'shop_clawback',
    label: 'หักจากร้าน (shop_clawback)',
    hint: 'คืนเงินให้ผู้ซื้อ และหักยอดเท่ากันจากการจ่ายเงินงวดถัดไปของร้าน',
  },
];

export default function AdminOrdersScreen() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  /** §8 item 9: who bears the money when the seller was already paid (school orders only). */
  const [cancelBearer, setCancelBearer] = useState<CostBearer | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [resolveTarget, setResolveTarget] = useState<{ order: Order; decision: ResolveDecision } | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [isResolving, setIsResolving] = useState(false);
  const [dateTarget, setDateTarget] = useState<Order | null>(null);
  const [dateInput, setDateInput] = useState('');
  const [isSavingDate, setIsSavingDate] = useState(false);
  const [tab, setTab] = useState<'all' | 'unscheduled'>('all');
  const [unscheduled, setUnscheduled] = useState<UnscheduledPickupRow[]>([]);
  const [pickupTarget, setPickupTarget] = useState<{ orderId: number; orderNo: string } | null>(null);
  const [pickupDateInput, setPickupDateInput] = useState('');
  const [pickupReasonInput, setPickupReasonInput] = useState('');
  const [isSavingPickup, setIsSavingPickup] = useState(false);

  const fetchUnscheduled = async () => {
    try {
      setUnscheduled(await adminListUnscheduledPickups());
    } catch {
      setUnscheduled([]);
    }
  };

  const fetchOrders = async () => {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_no, total_amount, status, created_at, delivery_method, escrow_status, seller_username, return_status, return_ticket_id, auto_close_at, shipped_at, payment_id, pickup_date, users(username, first_name, last_name), order_items(id)')
        .order('created_at', { ascending: false });
      if (error || !Array.isArray(data)) {
        setOrders([]);
        return;
      }
      setOrders(
        data.map((o: any) => {
          const buyerName =
            [o.users?.first_name, o.users?.last_name].filter(Boolean).join(' ').trim() || o.users?.username || '-';
          return {
            id: o.id,
            order_no: o.order_no,
            total_amount: o.total_amount,
            status: o.status,
            created_at: formatDateTime(o.created_at),
            buyer_name: buyerName,
            item_count: String(o.order_items?.length || 0),
            delivery_method: o.delivery_method,
            escrow_status: o.escrow_status,
            seller_username: o.seller_username,
            return_status: o.return_status ?? null,
            return_ticket_id: o.return_ticket_id ?? null,
            auto_close_at: o.auto_close_at ?? null,
            shipped_at: o.shipped_at ?? null,
            payment_id: o.payment_id ?? null,
            pickup_date: o.pickup_date ?? null,
          };
        })
      );
    } catch {
      setOrders([]);
    } finally {
      setIsFetching(false);
    }
    fetchUnscheduled();
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  const openPickupDate = (orderId: number, orderNo: string, currentDate: string | null) => {
    setPickupTarget({ orderId, orderNo });
    setPickupDateInput(currentDate ?? '');
    setPickupReasonInput('');
  };

  const submitPickupDate = async () => {
    if (!pickupTarget) return;
    const date = pickupDateInput.trim();
    const reason = pickupReasonInput.trim();
    if (!isValidDateString(date)) {
      Alert.alert('รูปแบบวันที่ไม่ถูกต้อง', 'กรุณากรอกวันที่แบบ YYYY-MM-DD เช่น 2026-10-22');
      return;
    }
    if (reason.length < 3) {
      Alert.alert('กรุณาระบุเหตุผล', 'เหตุผลต้องมีอย่างน้อย 3 ตัวอักษร');
      return;
    }
    setIsSavingPickup(true);
    try {
      const res = await adminSetPickupDate(pickupTarget.orderId, date, reason);
      setPickupTarget(null);
      Alert.alert('บันทึกวันรับแล้ว', `วันรับ: ${formatPickupDateThai(res.pickup_date)}\nรหัสรับใหม่: ${res.pickup_code}`);
      await fetchOrders();
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsSavingPickup(false);
    }
  };

  const showPickupCode = async (order: Order) => {
    try {
      const pickup = await getOrderPickup(Number(order.id));
      if (!pickup.pickup_code) {
        Alert.alert('ยังไม่มีรหัสรับ', 'ออเดอร์นี้ยังไม่มีรหัสรับสินค้า');
        return;
      }
      Alert.alert(
        `รหัสรับ ${order.order_no}`,
        `วันรับ: ${formatPickupDateThai(pickup.pickup_date)}\nรหัส: ${pickup.pickup_code}`
      );
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    }
  };

  const openCancel = (order: Order) => {
    setCancelTarget(order);
    setCancelReason('');
    setCancelBearer(null);
  };

  /** School order already at the school (seller paid at staff_receive) -> admin must choose who bears it. */
  const needsCostBearer = (order: Order | null): boolean =>
    !!order && order.delivery_method === 'school' && (order.status === 'ready_for_pickup' || order.status === 'unclaimed');

  const submitCancel = async () => {
    if (!cancelTarget) return;
    const reason = cancelReason.trim();
    if (!reason) {
      Alert.alert('กรุณาระบุเหตุผล', 'ต้องระบุเหตุผลที่ยกเลิกคำสั่งซื้อ');
      return;
    }
    const bearer = needsCostBearer(cancelTarget) ? cancelBearer : null;
    if (needsCostBearer(cancelTarget) && !bearer) {
      Alert.alert('กรุณาเลือกผู้รับต้นทุน', 'คำสั่งซื้อโรงเรียนนี้ร้านอาจได้รับเงินแล้ว ต้องเลือกว่าใครรับภาระ');
      return;
    }
    setIsCancelling(true);
    try {
      await callRpc('cancel_order', { p_order_id: Number(cancelTarget.id), p_reason: reason, p_cost_bearer: bearer });
      setCancelTarget(null);
      await fetchOrders();
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsCancelling(false);
    }
  };

  const openResolve = (order: Order, decision: ResolveDecision) => {
    setResolveTarget({ order, decision });
    setResolveNote('');
  };

  const submitResolve = async () => {
    if (!resolveTarget) return;
    const note = resolveNote.trim();
    if (resolveTarget.decision === 'reject' && !note) {
      Alert.alert('กรุณาระบุเหตุผล', 'ต้องระบุเหตุผลที่ปฏิเสธคำขอคืนสินค้า');
      return;
    }
    setIsResolving(true);
    try {
      await callRpc('admin_resolve_return', {
        p_order_id: Number(resolveTarget.order.id),
        p_decision: resolveTarget.decision,
        p_note: note || null,
      });
      setResolveTarget(null);
      await fetchOrders();
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsResolving(false);
    }
  };

  const openAutoClose = (order: Order) => {
    setDateTarget(order);
    setDateInput(order.auto_close_at ? formatDate(order.auto_close_at) : '');
  };

  const saveAutoClose = async (closeAt: string | null) => {
    if (!dateTarget) return;
    setIsSavingDate(true);
    try {
      await callRpc('admin_set_auto_close', {
        p_order_id: Number(dateTarget.id),
        p_close_at: closeAt,
      });
      setDateTarget(null);
      await fetchOrders();
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsSavingDate(false);
    }
  };

  const submitAutoCloseDate = () => {
    const date = dateInput.trim();
    if (!isValidDateString(date)) {
      Alert.alert('รูปแบบวันที่ไม่ถูกต้อง', 'กรุณากรอกวันที่แบบ YYYY-MM-DD เช่น 2026-10-22');
      return;
    }
    saveAutoClose(`${date}T23:59:59+07:00`);
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center">
        <ActivityIndicator size="large" color="#5b8c4d" />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="shopping-cart" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">จัดการคำสั่งซื้อ</Text>
        </View>
        <View className="w-14" />
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <View className="flex-row items-start bg-white border border-slate-200 rounded-xl px-3 py-2.5 mb-3">
          <FontAwesome name="info-circle" size={13} color="#64748b" style={{ marginTop: 2 }} />
          <Text className="font-ibm text-[11px] text-slate-500 ml-2 flex-1">
            ผู้ซื้อเป็นผู้กดยืนยันรับสินค้า / ระบบปิดงานอัตโนมัติ
          </Text>
        </View>

        <View className="flex-row mb-3" style={{ gap: 8 }}>
          {([
            { id: 'all', title: 'ทั้งหมด' },
            { id: 'unscheduled', title: `ยังไม่มีวันรับ (${unscheduled.length})` },
          ] as const).map((t) => (
            <TouchableOpacity
              key={t.id}
              onPress={() => setTab(t.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t.id }}
              className={`flex-1 py-2.5 rounded-xl items-center border ${tab === t.id ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
            >
              <Text className={`font-ibm-bold text-xs ${tab === t.id ? 'text-white' : 'text-slate-600'}`}>{t.title}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === 'unscheduled' ? (
          unscheduled.length === 0 ? (
            <View className="items-center justify-center py-24">
              <FontAwesome name="calendar-check-o" size={28} color="#94a3b8" />
              <Text className="font-ibm-bold text-base text-slate-600 mt-4">ไม่มีออเดอร์ที่รอกำหนดวันรับ</Text>
            </View>
          ) : (
            unscheduled.map((row) => (
              <View key={row.order_id} className="bg-white rounded-xl border border-slate-200 mb-3 p-3.5">
                <View className="flex-row items-center justify-between mb-1.5">
                  <Text className="font-ibm-bold text-sm text-slate-800">{row.order_no}</Text>
                  <Text className="font-ibm-bold text-[10px] text-amber-700">
                    {ORDER_STATUS_LABEL[row.status as OrderStatus] || row.status}
                  </Text>
                </View>
                {row.seller_username && (
                  <Text className="font-ibm text-xs text-slate-500">ผู้ขาย: {row.seller_username}</Text>
                )}
                <Text className="font-ibm text-xs text-slate-400 mt-0.5">
                  ชำระเมื่อ {row.paid_at ? formatDateTime(row.paid_at) : formatDateTime(row.created_at)}
                </Text>
                <Text className="font-ibm-bold text-sm text-[#5b8c4d] mt-1.5">฿{Number(row.total_amount).toLocaleString()}</Text>
                <TouchableOpacity
                  onPress={() => openPickupDate(row.order_id, row.order_no, null)}
                  accessibilityRole="button"
                  className="bg-[#5b8c4d] py-2.5 rounded-xl items-center mt-3"
                >
                  <Text className="font-ibm-bold text-xs text-white">กำหนดวันรับ</Text>
                </TouchableOpacity>
              </View>
            ))
          )
        ) : orders.length === 0 ? (
          <View className="items-center justify-center py-24">
            <FontAwesome name="shopping-cart" size={28} color="#94a3b8" />
            <Text className="font-ibm-bold text-base text-slate-600 mt-4">ยังไม่มีคำสั่งซื้อ</Text>
          </View>
        ) : (
          orders.map((order) => {
            const style = ORDER_STATUS_COLOR[order.status] || { color: '#64748b', bg: '#f1f5f9' };
            return (
              <View key={order.id} className="bg-white rounded-xl border border-slate-200 mb-3 p-3.5">
                <View className="flex-row items-center justify-between mb-1.5">
                  <Text className="font-ibm-bold text-sm text-slate-800">{order.order_no}</Text>
                  <View style={{ backgroundColor: style.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                    <Text className="font-ibm-bold" style={{ color: style.color, fontSize: 10 }}>
                      {ORDER_STATUS_LABEL[order.status] || order.status}
                    </Text>
                  </View>
                </View>
                <Text className="font-ibm text-xs text-slate-500">
                  ผู้ซื้อ: {order.buyer_name}{order.seller_username ? ` · ผู้ขาย: ${order.seller_username}` : ''}
                </Text>
                <Text className="font-ibm text-xs text-slate-400 mt-0.5">{order.item_count} รายการ · {order.created_at}</Text>
                {order.delivery_method && (
                  <Text className="font-ibm text-xs text-slate-500 mt-0.5">
                    จัดส่ง: {DELIVERY_METHOD_LABEL[order.delivery_method] || order.delivery_method}
                  </Text>
                )}
                {order.escrow_status && (
                  <Text className="font-ibm text-xs text-slate-500 mt-0.5">
                    เงิน: {ESCROW_STATUS_LABEL[order.escrow_status] || order.escrow_status}
                  </Text>
                )}
                {order.return_status && (
                  <View className="flex-row items-center mt-1.5">
                    <View style={{ backgroundColor: RETURN_STATUS_COLOR[order.return_status].bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                      <Text className="font-ibm-bold" style={{ color: RETURN_STATUS_COLOR[order.return_status].color, fontSize: 10 }}>
                        {RETURN_STATUS_LABEL[order.return_status]}
                      </Text>
                    </View>
                    {order.return_ticket_id && (
                      <Text className="font-ibm text-[10px] text-slate-400 ml-2">ตั๋ว #{order.return_ticket_id}</Text>
                    )}
                  </View>
                )}
                <Text className="font-ibm-bold text-sm text-[#5b8c4d] mt-1.5">฿{Number(order.total_amount).toLocaleString()}</Text>

                {order.delivery_method === 'school' && (
                  <View className="flex-row items-center justify-between bg-slate-50 rounded-xl px-3 py-2 mt-2.5">
                    <Text className="font-ibm text-xs text-slate-600 flex-1 pr-2">
                      วันรับ: {order.pickup_date ? formatPickupDateThai(order.pickup_date) : 'ยังไม่กำหนด'}
                    </Text>
                    <View className="flex-row" style={{ gap: 6 }}>
                      {PICKUP_CODE_VIEWABLE.includes(order.status) && order.pickup_date && (
                        <TouchableOpacity onPress={() => showPickupCode(order)} className="bg-white border border-slate-200 py-1.5 px-3 rounded-lg">
                          <Text className="font-ibm-bold text-[11px] text-slate-600">ดูรหัสรับ</Text>
                        </TouchableOpacity>
                      )}
                      {PICKUP_DATE_EDITABLE.includes(order.status) && (
                        <TouchableOpacity onPress={() => openPickupDate(Number(order.id), order.order_no, order.pickup_date)} className="bg-white border border-slate-200 py-1.5 px-3 rounded-lg">
                          <Text className="font-ibm-bold text-[11px] text-slate-600">เปลี่ยนวันรับ</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                )}

                {order.delivery_method === 'home' && order.status === 'shipped' && (
                  <View className="flex-row items-center justify-between bg-slate-50 rounded-xl px-3 py-2 mt-2.5">
                    <Text className="font-ibm text-xs text-slate-600">
                      วันปิดยอด: {order.auto_close_at ? formatDate(order.auto_close_at) : 'อัตโนมัติ'}
                    </Text>
                    <TouchableOpacity onPress={() => openAutoClose(order)} className="bg-white border border-slate-200 py-1.5 px-3 rounded-lg">
                      <Text className="font-ibm-bold text-[11px] text-slate-600">ตั้งวันปิดยอด</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {(order.return_status === 'open' || CANCELLABLE.includes(order.status)) && (
                  <View className="flex-row flex-wrap mt-3" style={{ gap: 8 }}>
                    {order.return_status === 'open' && (
                      <>
                        <TouchableOpacity
                          onPress={() => openResolve(order, 'refund')}
                          className="bg-emerald-50 border border-emerald-100 py-2.5 px-4 rounded-xl items-center justify-center"
                        >
                          <Text className="font-ibm-bold text-xs text-emerald-600">อนุมัติคืนเงิน</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => openResolve(order, 'reject')}
                          className="bg-slate-50 border border-slate-200 py-2.5 px-4 rounded-xl items-center justify-center"
                        >
                          <Text className="font-ibm-bold text-xs text-slate-600">ปฏิเสธคำขอ</Text>
                        </TouchableOpacity>
                      </>
                    )}
                    {CANCELLABLE.includes(order.status) && (
                      <TouchableOpacity
                        onPress={() => openCancel(order)}
                        className="bg-red-50 border border-red-100 py-2.5 px-4 rounded-xl items-center justify-center"
                      >
                        <Text className="font-ibm-bold text-xs text-red-500">ยกเลิกคำสั่งซื้อ</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={!!cancelTarget} animationType="slide" transparent onRequestClose={() => setCancelTarget(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-base text-slate-800">ยกเลิกคำสั่งซื้อ {cancelTarget?.order_no}</Text>
              <TouchableOpacity onPress={() => setCancelTarget(null)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <Text className="font-ibm text-xs text-slate-500 mb-3">
              หากเงินยังพักอยู่ที่บัญชีโรงเรียน ระบบจะคืนเงินให้ผู้ซื้อเต็มจำนวนและคืนสต็อกสินค้า
            </Text>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เหตุผล (จำเป็น)</Text>
            <TextInput
              value={cancelReason}
              onChangeText={setCancelReason}
              placeholder="ระบุเหตุผลที่ยกเลิก"
              placeholderTextColor="#94a3b8"
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-5"
              style={{ minHeight: 90 }}
            />
            {needsCostBearer(cancelTarget) && (
              <View className="mb-5">
                <Text className="font-ibm-bold text-xs text-slate-600 mb-1">ผู้รับต้นทุน (จำเป็น)</Text>
                <Text className="font-ibm text-[11px] text-amber-700 mb-2">
                  คำสั่งซื้อโรงเรียนนี้อาจโอนเงินให้ร้านแล้ว เลือกว่าใครรับภาระการคืนเงินครั้งนี้ (บันทึกในรายงานและตรวจสอบได้)
                </Text>
                {COST_BEARER_OPTIONS.map((opt) => {
                  const active = cancelBearer === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      onPress={() => setCancelBearer(opt.value)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      className={`flex-row items-start rounded-xl border p-3 mb-2 ${active ? 'border-[#5b8c4d] bg-[#e2edd9]' : 'border-slate-200 bg-white'}`}
                    >
                      <FontAwesome name={active ? 'dot-circle-o' : 'circle-o'} size={16} color={active ? '#5b8c4d' : '#94a3b8'} />
                      <View className="flex-1 ml-3">
                        <Text className="font-ibm-bold text-xs text-slate-800">{opt.label}</Text>
                        <Text className="font-ibm text-[11px] text-slate-500 mt-0.5">{opt.hint}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
            <TouchableOpacity
              onPress={submitCancel}
              disabled={isCancelling}
              className={`py-4 rounded-xl items-center ${isCancelling ? 'bg-slate-300' : 'bg-red-500'}`}
            >
              {isCancelling ? <ActivityIndicator color="white" /> : (
                <Text className="font-ibm-bold text-sm text-white">ยืนยันยกเลิกคำสั่งซื้อ</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={!!resolveTarget} animationType="slide" transparent onRequestClose={() => setResolveTarget(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-base text-slate-800">
                {resolveTarget?.decision === 'refund' ? 'อนุมัติคืนเงิน' : 'ปฏิเสธคำขอคืนสินค้า'} {resolveTarget?.order.order_no}
              </Text>
              <TouchableOpacity onPress={() => setResolveTarget(null)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <Text className="font-ibm text-xs text-slate-500 mb-3">
              {resolveTarget?.decision === 'refund'
                ? 'ระบบจะคืนเงินเต็มจำนวนให้ผู้ซื้อ ยกเลิกคำสั่งซื้อ และคืนสต็อก (ทำได้เฉพาะเมื่อเงินยังพักอยู่ที่บัญชีโรงเรียน)'
                : 'ปิดคำขอคืนสินค้า ระบบปิดยอดอัตโนมัติจะกลับมานับต่อ'}
            </Text>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">
              {resolveTarget?.decision === 'reject' ? 'เหตุผล (จำเป็น)' : 'หมายเหตุ (ไม่บังคับ)'}
            </Text>
            <TextInput
              value={resolveNote}
              onChangeText={setResolveNote}
              placeholder={resolveTarget?.decision === 'reject' ? 'ระบุเหตุผลที่ปฏิเสธ' : 'ระบุหมายเหตุ (ถ้ามี)'}
              placeholderTextColor="#94a3b8"
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-5"
              style={{ minHeight: 90 }}
            />
            <TouchableOpacity
              onPress={submitResolve}
              disabled={isResolving}
              className={`py-4 rounded-xl items-center ${isResolving ? 'bg-slate-300' : resolveTarget?.decision === 'refund' ? 'bg-emerald-500' : 'bg-slate-700'}`}
            >
              {isResolving ? <ActivityIndicator color="white" /> : (
                <Text className="font-ibm-bold text-sm text-white">
                  {resolveTarget?.decision === 'refund' ? 'ยืนยันคืนเงินให้ผู้ซื้อ' : 'ยืนยันปฏิเสธคำขอ'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={!!pickupTarget} animationType="slide" transparent onRequestClose={() => setPickupTarget(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-base text-slate-800">กำหนดวันรับ {pickupTarget?.orderNo}</Text>
              <TouchableOpacity onPress={() => setPickupTarget(null)} accessibilityRole="button" accessibilityLabel="ปิด">
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <Text className="font-ibm text-xs text-slate-500 mb-3">
              ระบบจะออกรหัสรับใหม่ให้ออเดอร์นี้ และข้ามเพดานรอบรับได้ วันที่ต้องเป็นวันทำการและไม่ย้อนหลัง
            </Text>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">วันรับ (YYYY-MM-DD)</Text>
            <TextInput
              value={pickupDateInput}
              onChangeText={setPickupDateInput}
              placeholder="เช่น 2026-10-22"
              placeholderTextColor="#94a3b8"
              keyboardType="numbers-and-punctuation"
              autoCapitalize="none"
              accessibilityLabel="วันรับสินค้า"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-3"
            />
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เหตุผล (อย่างน้อย 3 ตัวอักษร)</Text>
            <TextInput
              value={pickupReasonInput}
              onChangeText={setPickupReasonInput}
              placeholder="เช่น ลูกค้าขอเปลี่ยนวัน"
              placeholderTextColor="#94a3b8"
              accessibilityLabel="เหตุผลการเปลี่ยนวันรับ"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-5"
            />
            <TouchableOpacity
              onPress={submitPickupDate}
              disabled={isSavingPickup}
              accessibilityRole="button"
              className={`py-4 rounded-xl items-center ${isSavingPickup ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
            >
              {isSavingPickup ? <ActivityIndicator color="white" /> : (
                <Text className="font-ibm-bold text-sm text-white">บันทึกวันรับ</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={!!dateTarget} animationType="slide" transparent onRequestClose={() => setDateTarget(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-base text-slate-800">ตั้งวันปิดยอด {dateTarget?.order_no}</Text>
              <TouchableOpacity onPress={() => setDateTarget(null)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <Text className="font-ibm text-xs text-slate-500 mb-3">
              ระบบจะปิดยอดและโอนเงินให้ร้านค้าในช่วงสิ้นวันที่กำหนด ถ้าใช้ค่าอัตโนมัติ จะนับจากวันจัดส่งตามจำนวนวันในการตั้งค่าระบบ
            </Text>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">วันปิดยอด (YYYY-MM-DD)</Text>
            <TextInput
              value={dateInput}
              onChangeText={setDateInput}
              placeholder="เช่น 2026-10-22"
              placeholderTextColor="#94a3b8"
              keyboardType="numbers-and-punctuation"
              autoCapitalize="none"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-5"
            />
            <TouchableOpacity
              onPress={submitAutoCloseDate}
              disabled={isSavingDate}
              className={`py-4 rounded-xl items-center ${isSavingDate ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
            >
              {isSavingDate ? <ActivityIndicator color="white" /> : (
                <Text className="font-ibm-bold text-sm text-white">บันทึกวันปิดยอด</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => saveAutoClose(null)}
              disabled={isSavingDate}
              className="mt-3 py-3.5 rounded-xl items-center border border-slate-200"
            >
              <Text className="font-ibm-bold text-sm text-slate-600">ใช้ค่าอัตโนมัติ</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
