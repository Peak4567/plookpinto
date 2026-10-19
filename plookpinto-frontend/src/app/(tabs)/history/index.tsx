import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { formatPickupDateThai } from '../../../components/PickupPreviewCard';
import ReturnRequestModal, { canRequestReturn } from '../../../components/ReturnRequestModal';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { callRpc } from '../../../lib/api/core';
import { listMyReviewableItems, type ReviewableItem } from '../../../lib/api/reviews';
import { toThaiMessage } from '../../../lib/errors';
import { formatDateTime } from '../../../lib/format';
import {
  autoCloseNote,
  BUYER_CAN_CONFIRM,
  DELIVERY_METHOD_LABEL,
  type DeliveryMethod,
  isAwaitingHandover,
  ORDER_STATUS_COLOR,
  ORDER_STATUS_LABEL,
  type OrderStatus,
  RETURN_STATUS_LABEL,
  type ReturnStatus,
} from '../../../lib/shipping';
import { getPublicSettings } from '../../../lib/settings';
import { supabase } from '../../../lib/supabase';

const TABS = [
  { id: 'all', title: 'ทั้งหมด' },
  { id: 'pending', title: 'ที่ต้องชำระ' },
  { id: 'toShip', title: 'ที่ต้องจัดส่ง' },
  { id: 'toReceive', title: 'ที่ต้องได้รับ' },
  { id: 'pickup', title: 'รอรับ' },
  { id: 'toRate', title: 'ให้คะแนน' },
  { id: 'other', title: 'อื่นๆ' },
];

// สถานะจริงจากระบบแมปเข้ากับแท็บฝั่งผู้ซื้อ
const STATUS_TO_TAB: Record<string, string> = {
  pending_payment: 'pending',
  paid: 'toShip',
  preparing: 'toShip',
  shipped: 'toReceive',
  to_school: 'toReceive',
  ready_for_pickup: 'pickup',
  unclaimed: 'pickup',
  completed: 'toRate',
  cancelled: 'other',
};
/** แท็บ "รอรับ" ครอบคลุมออเดอร์รับที่โรงเรียนที่พร้อมรับและค้างรับ (ดู PORT-V3-PLAN §8.2) */
const PICKUP_TAB_STATUSES: string[] = ['ready_for_pickup', 'unclaimed'];
const STATUS_LABEL: Record<string, string> = ORDER_STATUS_LABEL;
const TRACKABLE_STATUSES = ['shipped', 'to_school', 'ready_for_pickup', 'completed'];
/** Groups reviewable lines by order: `total` lines, `reviewed` of them already have the buyer's review. */
function buildReviewState(rows: ReviewableItem[]): Record<number, { total: number; reviewed: number }> {
  const acc: Record<number, { total: number; reviewed: number }> = {};
  for (const row of rows) {
    const entry = acc[row.order_id] ?? { total: 0, reviewed: 0 };
    entry.total += 1;
    if (row.review) entry.reviewed += 1;
    acc[row.order_id] = entry;
  }
  return acc;
}
const RETURN_BADGE_COLOR: Record<ReturnStatus, { color: string; bg: string }> = {
  open: { color: '#d97706', bg: '#fffbeb' },
  refunded: { color: '#059669', bg: '#ecfdf5' },
  rejected: { color: '#dc2626', bg: '#fef2f2' },
};

interface OrderItem {
  id: number;
  product_name: string;
  image_url: string | null;
  price: string;
  qty: number;
  subtotal: string;
}

interface Order {
  id: string;
  order_no: string;
  total_amount: string;
  discount_amount: string;
  status: string;
  delivery_method: DeliveryMethod | null;
  pickup_date: string | null;
  tracking_number: string | null;
  carrier: string | null;
  payment_id: number | null;
  return_status: ReturnStatus | null;
  completed_at: string | null;
  handed_over_at: string | null;
  created_at: string;
  items: OrderItem[];
}

export default function OrderHistoryScreen() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();
  const { status } = useLocalSearchParams<{ status?: string }>();
  const initialTab = TABS.some((tab) => tab.id === status) ? (status as string) : 'all';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [returnTarget, setReturnTarget] = useState<Order | null>(null);
  // Reviews: per-order count of reviewable lines and how many already have the buyer's review.
  const [reviewByOrder, setReviewByOrder] = useState<Record<number, { total: number; reviewed: number }>>({});
  const [reviewsEnabled, setReviewsEnabled] = useState(true);
  const [autoCloseDays, setAutoCloseDays] = useState(3);

  const fetchOrders = useCallback(async () => {
    try {
      if (!profile) return;
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_no, subtotal, discount_amount, promo_code, total_amount, status, delivery_method, pickup_date, tracking_number, carrier, payment_id, return_status, completed_at, handed_over_at, created_at, order_items(*)')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        setOrders(
          data.map((o: any) => ({ ...o, created_at: formatDateTime(o.created_at), items: o.order_items || [] }))
        );
        // Eligible review lines only; a failure just hides the review buttons.
        const [reviewable, settings] = await Promise.all([
          listMyReviewableItems().catch(() => [] as ReviewableItem[]),
          getPublicSettings().catch(() => null),
        ]);
        setReviewByOrder(buildReviewState(reviewable));
        setReviewsEnabled(settings?.allow_customer_reviews !== false);
        const days = settings?.fulfillment?.school_auto_close_days;
        if (typeof days === 'number' && days > 0) setAutoCloseDays(days);
      }
    } catch (error) {
      console.error('ดึงข้อมูลคำสั่งซื้อล้มเหลว:', error);
    } finally {
      setIsLoading(false);
    }
  }, [profile]);

  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      setIsLoading(true);
      fetchOrders();
    }, [fetchOrders, ready])
  );

  const runConfirm = async (order: Order) => {
    setConfirmingId(order.id);
    try {
      try {
        await callRpc('buyer_confirm_received', { p_order_id: Number(order.id) });
      } catch {
        await supabase.from('orders').update({ status: 'completed' }).eq('id', Number(order.id));
      }
      await fetchOrders();
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setConfirmingId(null);
    }
  };

  const confirmReceived = (order: Order) => {
    Alert.alert(
      'ยืนยันการรับสินค้า',
      order.delivery_method === 'school'
        ? 'ยืนยันว่าคุณได้รับสินค้าที่โรงเรียนเรียบร้อยแล้ว'
        : 'ยืนยันว่าได้รับสินค้าแล้ว ระบบจะโอนเงินให้ร้านค้าทันที',
      [
        { text: 'ยกเลิก', style: 'cancel' },
        { text: 'ยืนยัน', onPress: () => runConfirm(order) },
      ]
    );
  };

  const filtered = orders.filter((order) => {
    if (activeTab === 'all') return true;
    if (activeTab === 'pickup') return PICKUP_TAB_STATUSES.includes(order.status);
    return STATUS_TO_TAB[order.status] === activeTab;
  });

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <Link href="/account" asChild>
          <TouchableOpacity className="flex-row items-center">
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
            <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
          </TouchableOpacity>
        </Link>

        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-xl font-ibm-bold text-[#5b8c4d]">ประวัติการสั่งซื้อ</Text>
        </View>
        <View className="w-10" />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="bg-white border-b border-slate-200"
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={{ paddingHorizontal: 8, alignItems: 'center' }}
      >
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab.id}
            onPress={() => setActiveTab(tab.id)}
            className={`py-3 px-3 border-b-2 ${activeTab === tab.id ? 'border-[#5b8c4d]' : 'border-transparent'}`}
          >
            <Text className={`text-xs ${activeTab === tab.id ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm-bold text-slate-500'}`}>
              {tab.title}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 120, paddingTop: 12 }} showsVerticalScrollIndicator={false}>
          {filtered.length === 0 ? (
            <View className="items-center justify-center py-20">
              <FontAwesome name="shopping-basket" size={28} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2">ยังไม่มีคำสั่งซื้อในหมวดนี้</Text>
            </View>
          ) : (
            filtered.map((order) => {
              const awaitingHandover = isAwaitingHandover(order, order.handed_over_at);
              const canConfirm =
                BUYER_CAN_CONFIRM.includes(order.status as OrderStatus) && order.return_status !== 'open' && !awaitingHandover;
              const canReturn = canRequestReturn(order);
              const returnBadge = order.return_status ? RETURN_BADGE_COLOR[order.return_status] : null;
              const isConfirming = confirmingId === order.id;
              return (
                <TouchableOpacity
                  key={order.id}
                  activeOpacity={0.8}
                  onPress={() => router.push(`/order/track/${order.id}` as any)}
                  className="mx-4 mb-4 bg-white rounded-xl border border-slate-200 p-4"
                >
                  <View className="flex-row justify-between items-start border-b border-slate-100 pb-2 mb-3">
                    <View className="flex-row items-center flex-1">
                      <FontAwesome name="shopping-basket" size={14} color="#5b8c4d" />
                      <View className="ml-2">
                        <Text className="text-xs font-ibm-bold text-slate-800">{order.order_no}</Text>
                        {order.delivery_method && (
                          <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">
                            {DELIVERY_METHOD_LABEL[order.delivery_method]}
                          </Text>
                        )}
                        {order.delivery_method === 'school' && order.pickup_date && (
                          <View className="flex-row items-center bg-[#eef4ea] rounded-full px-2 py-0.5 mt-1 self-start">
                            <FontAwesome name="calendar" size={9} color="#365c2c" />
                            <Text className="text-[10px] font-ibm-bold text-[#365c2c] ml-1">
                              รับวัน {formatPickupDateThai(order.pickup_date)}
                            </Text>
                          </View>
                        )}
                      </View>
                    </View>
                    <Text
                      className="text-[11px] font-ibm-bold ml-2"
                      style={{ color: ORDER_STATUS_COLOR[order.status as OrderStatus]?.color ?? '#f97316' }}
                    >
                      {STATUS_LABEL[order.status] || order.status}
                    </Text>
                  </View>

                  {order.items.map((item) => (
                    <View key={item.id} className="flex-row items-center justify-between mb-3">
                      <View className="flex-row items-center flex-1">
                        <View className="w-10 h-10 bg-slate-100 rounded-xl items-center justify-center overflow-hidden">
                          {item.image_url ? (
                            <Image source={{ uri: item.image_url }} className="w-full h-full" resizeMode="cover" />
                          ) : (
                            <FontAwesome name="image" size={14} color="#b1c2a3" />
                          )}
                        </View>
                        <View className="ml-3 flex-1">
                          <Text className="text-xs font-ibm-bold text-slate-800" numberOfLines={1}>{item.product_name}</Text>
                          <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">จำนวน: {item.qty}</Text>
                        </View>
                      </View>
                      <Text className="text-xs font-ibm-bold text-slate-700">฿{Number(item.subtotal).toLocaleString()}</Text>
                    </View>
                  ))}

                  <View className="flex-row justify-between items-center border-t border-slate-100 pt-3 mt-1">
                    <Text className="text-[10px] font-ibm-bold text-slate-400">{order.created_at}</Text>
                    <View className="flex-row items-baseline">
                      <Text className="text-[10px] font-ibm-bold text-slate-700 mr-1">ยอดชำระ:</Text>
                      <Text className="text-sm font-ibm-bold text-[#5b8c4d]">฿{Number(order.total_amount).toLocaleString()}</Text>
                    </View>
                  </View>

                  {TRACKABLE_STATUSES.includes(order.status) && (
                    <View className="flex-row items-center justify-center bg-[#f1f5f2] rounded-xl py-2 mt-3">
                      <FontAwesome name="map-marker" size={12} color="#5b8c4d" />
                      <Text className="text-[11px] font-ibm-bold text-[#5b8c4d] ml-1.5">ดูเส้นทางจัดส่ง</Text>
                    </View>
                  )}

                  {returnBadge && order.return_status && (
                    <View
                      className="flex-row items-center rounded-xl px-3 py-2 mt-3"
                      style={{ backgroundColor: returnBadge.bg }}
                    >
                      <FontAwesome name="undo" size={11} color={returnBadge.color} />
                      <Text className="text-[11px] font-ibm-bold ml-1.5 flex-1" style={{ color: returnBadge.color }}>
                        {RETURN_STATUS_LABEL[order.return_status]}
                      </Text>
                    </View>
                  )}

                  {order.status === 'pending_payment' && order.payment_id != null && (
                    <TouchableOpacity
                      onPress={() => router.push(`/payment/${order.payment_id}` as any)}
                      className="flex-row items-center justify-center bg-[#5b8c4d] rounded-xl py-2.5 mt-3"
                    >
                      <FontAwesome name="qrcode" size={13} color="#fff" />
                      <Text className="text-xs font-ibm-bold text-white ml-1.5">ชำระเงิน</Text>
                    </TouchableOpacity>
                  )}

                  {awaitingHandover && (
                    <View className="flex-row items-center justify-center bg-amber-50 border border-amber-200 rounded-xl py-2.5 mt-3">
                      <FontAwesome name="clock-o" size={12} color="#b45309" />
                      <Text className="text-xs font-ibm-bold text-amber-800 ml-1.5">รอเจ้าหน้าที่ส่งมอบสินค้า</Text>
                    </View>
                  )}

                  {canConfirm && (
                    <View className="mt-3">
                      <TouchableOpacity
                        onPress={() => confirmReceived(order)}
                        disabled={isConfirming}
                        className="flex-row items-center justify-center bg-[#5b8c4d] rounded-xl py-2.5"
                      >
                        {isConfirming ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <>
                            <FontAwesome name="check" size={12} color="#fff" />
                            <Text className="text-xs font-ibm-bold text-white ml-1.5">ได้รับสินค้าแล้ว</Text>
                          </>
                        )}
                      </TouchableOpacity>
                      <Text className="text-[10px] font-ibm text-slate-400 text-center mt-1.5">
                        {autoCloseNote(order.status, autoCloseDays)}
                      </Text>
                    </View>
                  )}

                  {canReturn && (
                    <TouchableOpacity
                      onPress={() => setReturnTarget(order)}
                      className="flex-row items-center justify-center border border-slate-300 rounded-xl py-2.5 mt-3"
                    >
                      <FontAwesome name="undo" size={12} color="#475569" />
                      <Text className="text-xs font-ibm-bold text-slate-600 ml-1.5">ขอคืนสินค้า</Text>
                    </TouchableOpacity>
                  )}

                  {reviewsEnabled && order.status === 'completed' && reviewByOrder[Number(order.id)] ? (
                    <TouchableOpacity
                      onPress={() => router.push(`/review/${order.id}` as any)}
                      accessibilityRole="button"
                      accessibilityLabel={reviewByOrder[Number(order.id)].reviewed > 0 ? 'ดู/แก้ไขรีวิว' : 'รีวิวสินค้า'}
                      className="flex-row items-center justify-center bg-amber-50 border border-amber-200 rounded-xl py-2 mt-2"
                    >
                      <FontAwesome name="star" size={12} color="#d97706" />
                      <Text className="text-[11px] font-ibm-bold text-amber-600 ml-1.5">
                        {reviewByOrder[Number(order.id)].reviewed > 0 ? 'ดู/แก้ไขรีวิว' : 'รีวิวสินค้า'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      )}

      <ReturnRequestModal
        visible={returnTarget != null}
        orderId={returnTarget?.id ?? null}
        orderNo={returnTarget?.order_no ?? ''}
        onClose={() => setReturnTarget(null)}
        onSubmitted={fetchOrders}
      />
    </View>
  );
}
