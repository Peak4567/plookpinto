import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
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
  ORDER_STATUS_TAB,
  type OrderStatus,
  RETURN_STATUS_LABEL,
  type ReturnStatus,
} from '../../../lib/shipping';
import { getPublicSettings } from '../../../lib/settings';
import { supabase } from '../../../lib/supabase';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
const TABS = [
  { id: 'all', title: 'ทั้งหมด' },
  { id: 'pending', title: 'ที่ต้องชำระ' },
  { id: 'toShip', title: 'ที่ต้องจัดส่ง' },
  { id: 'toReceive', title: 'ที่ต้องได้รับ' },
  { id: 'pickup', title: 'รอรับ' },
  { id: 'toRate', title: 'ให้คะแนน' },
  { id: 'other', title: 'อื่นๆ' },
];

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
  open: { color: colors.warn, bg: colors.warnSoft },
  refunded: { color: colors.brand, bg: colors.brandSoft },
  rejected: { color: colors.sale, bg: colors.saleSoft },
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
      await callRpc('buyer_confirm_received', { p_order_id: Number(order.id) });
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
    return ORDER_STATUS_TAB[order.status] === activeTab;
  });

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title={'ประวัติการสั่งซื้อ'} onBackPress={() => router.navigate('/account' as any)}/>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="bg-white border-b border-line"
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={{ paddingHorizontal: 8, alignItems: 'center' }}
      >
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab.id}
            onPress={() => setActiveTab(tab.id)}
            className={`py-3 px-3 border-b-2 ${activeTab === tab.id ? 'border-brand' : 'border-transparent'}`}
          >
            <Text className={`text-small ${activeTab === tab.id ? 'font-kanit-medium text-brand' : 'font-kanit-medium text-ink-3'}`}>
              {tab.title}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, paddingBottom: 120, paddingTop: 12 }} showsVerticalScrollIndicator={false}>
          {filtered.length === 0 ? (
            <View className="items-center justify-center py-20">
              <Ionicons name="basket-outline" size={28} color={colors.ink4} />
              <Text className="text-small font-kanit-medium text-ink-3 mt-2">ยังไม่มีคำสั่งซื้อในหมวดนี้</Text>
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
                  className="mx-4 mb-4 bg-white rounded-card border border-line p-4"
                >
                  <View className="flex-row justify-between items-start border-b border-line pb-2 mb-3">
                    <View className="flex-row items-center flex-1">
                      <Ionicons name="basket-outline" size={14} color={colors.brand} />
                      <View className="ml-2">
                        <Text className="text-small font-kanit-medium text-ink">{order.order_no}</Text>
                        {order.delivery_method && (
                          <Text className="text-caption font-kanit text-ink-3 mt-0.5">
                            {DELIVERY_METHOD_LABEL[order.delivery_method]}
                          </Text>
                        )}
                        {order.delivery_method === 'school' && order.pickup_date && (
                          <View className="flex-row items-center bg-brand-soft rounded-full px-2 py-0.5 mt-1 self-start">
                            <Ionicons name="calendar-outline" size={9} color={colors.brandDark} />
                            <Text className="text-caption font-kanit-medium text-brand-dark ml-1">
                              รับวัน {formatPickupDateThai(order.pickup_date)}
                            </Text>
                          </View>
                        )}
                      </View>
                    </View>
                    <Text
                      className="text-caption font-kanit-medium ml-2"
                      style={{ color: ORDER_STATUS_COLOR[order.status as OrderStatus]?.color ?? colors.warn }}
                    >
                      {STATUS_LABEL[order.status] || order.status}
                    </Text>
                  </View>

                  {order.items.map((item) => (
                    <View key={item.id} className="flex-row items-center justify-between mb-3">
                      <View className="flex-row items-center flex-1">
                        <View className="w-10 h-10 bg-page rounded-card items-center justify-center overflow-hidden">
                          {item.image_url ? (
                            <Image source={{ uri: item.image_url }} className="w-full h-full" resizeMode="cover" />
                          ) : (
                            <Ionicons name="image-outline" size={14} color={colors.ink4} />
                          )}
                        </View>
                        <View className="ml-3 flex-1">
                          <Text className="text-small font-kanit-medium text-ink" numberOfLines={1}>{item.product_name}</Text>
                          <Text className="text-caption font-kanit-medium text-ink-3 mt-0.5">จำนวน: {item.qty}</Text>
                        </View>
                      </View>
                      <Text className="text-small font-kanit-medium text-ink-2">฿{Number(item.subtotal).toLocaleString()}</Text>
                    </View>
                  ))}

                  <View className="flex-row justify-between items-center border-t border-line pt-3 mt-1">
                    <Text className="text-caption font-kanit-medium text-ink-3">{order.created_at}</Text>
                    <View className="flex-row items-baseline">
                      <Text className="text-caption font-kanit-medium text-ink-2 mr-1">ยอดชำระ:</Text>
                      <Text className="text-body font-kanit-medium text-brand">฿{Number(order.total_amount).toLocaleString()}</Text>
                    </View>
                  </View>

                  {TRACKABLE_STATUSES.includes(order.status) && (
                    <View className="flex-row items-center justify-center bg-brand-soft rounded-card py-2 mt-3">
                      <Ionicons name="location-outline" size={12} color={colors.brand} />
                      <Text className="text-caption font-kanit-medium text-brand ml-1.5">ดูเส้นทางจัดส่ง</Text>
                    </View>
                  )}

                  {returnBadge && order.return_status && (
                    <View
                      className="flex-row items-center rounded-card px-3 py-2 mt-3"
                      style={{ backgroundColor: returnBadge.bg }}
                    >
                      <Ionicons name="arrow-undo-outline" size={11} color={returnBadge.color} />
                      <Text className="text-caption font-kanit-medium ml-1.5 flex-1" style={{ color: returnBadge.color }}>
                        {RETURN_STATUS_LABEL[order.return_status]}
                      </Text>
                    </View>
                  )}

                  {order.status === 'pending_payment' && order.payment_id != null && (
                    <TouchableOpacity
                      onPress={() => router.push(`/payment/${order.payment_id}` as any)}
                      className="flex-row items-center justify-center bg-brand rounded-card py-2.5 mt-3"
                    >
                      <Ionicons name="qr-code-outline" size={13} color={colors.card} />
                      <Text className="text-small font-kanit-medium text-white ml-1.5">ชำระเงิน</Text>
                    </TouchableOpacity>
                  )}

                  {awaitingHandover && (
                    <View className="flex-row items-center justify-center bg-warn-soft border border-amber-200 rounded-card py-2.5 mt-3">
                      <Ionicons name="time-outline" size={12} color={colors.warn} />
                      <Text className="text-small font-kanit-medium text-warn ml-1.5">รอเจ้าหน้าที่ส่งมอบสินค้า</Text>
                    </View>
                  )}

                  {canConfirm && (
                    <View className="mt-3">
                      <TouchableOpacity
                        onPress={() => confirmReceived(order)}
                        disabled={isConfirming}
                        className="flex-row items-center justify-center bg-brand rounded-card py-2.5"
                      >
                        {isConfirming ? (
                          <ActivityIndicator size="small" color={colors.card} />
                        ) : (
                          <>
                            <Ionicons name="checkmark" size={12} color={colors.card} />
                            <Text className="text-small font-kanit-medium text-white ml-1.5">ได้รับสินค้าแล้ว</Text>
                          </>
                        )}
                      </TouchableOpacity>
                      <Text className="text-caption font-kanit text-ink-3 text-center mt-1.5">
                        {autoCloseNote(order.status, autoCloseDays)}
                      </Text>
                    </View>
                  )}

                  {canReturn && (
                    <TouchableOpacity
                      onPress={() => setReturnTarget(order)}
                      className="flex-row items-center justify-center border border-line rounded-card py-2.5 mt-3"
                    >
                      <Ionicons name="arrow-undo-outline" size={12} color={colors.ink2} />
                      <Text className="text-small font-kanit-medium text-ink-2 ml-1.5">ขอคืนสินค้า</Text>
                    </TouchableOpacity>
                  )}

                  {reviewsEnabled && order.status === 'completed' && reviewByOrder[Number(order.id)] ? (
                    <TouchableOpacity
                      onPress={() => router.push(`/review/${order.id}` as any)}
                      accessibilityRole="button"
                      accessibilityLabel={reviewByOrder[Number(order.id)].reviewed > 0 ? 'ดู/แก้ไขรีวิว' : 'รีวิวสินค้า'}
                      className="flex-row items-center justify-center bg-warn-soft border border-amber-200 rounded-card py-2 mt-2"
                    >
                      <Ionicons name="star" size={12} color={colors.warn} />
                      <Text className="text-caption font-kanit-medium text-warn ml-1.5">
                        {reviewByOrder[Number(order.id)].reviewed > 0 ? 'ดู/แก้ไขรีวิว' : 'รีวิวสินค้า'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </TouchableOpacity>
              );
            })
          )}
          <DoodleFill />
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
