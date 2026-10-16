import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { listMyReviewableItems, type ReviewableItem } from '../../../lib/api/reviews';
import { formatDateTime } from '../../../lib/format';
import { ORDER_STATUS_COLOR, formatThaiDateShort, orderStatusLabel } from '../../../lib/labels';
import { getPublicSettings } from '../../../lib/settings';
import { getSession } from '../../../lib/session';
import { supabase } from '../../../lib/supabase';
import { firstParam } from '../../../lib/validate';
import type { FulfillmentMethod, OrderStatus, PaymentMethod } from '../../../types/api';

const TABS = [
  { id: 'all', title: 'ทั้งหมด' },
  { id: 'awaiting_payment', title: 'รอชำระเงิน' },
  // F2: covers both shipping orders awaiting dispatch and pickup orders being prepared at the school.
  { id: 'paid', title: 'ที่ต้องได้รับ' },
  { id: 'ready_for_pickup', title: 'พร้อมรับ' },
  { id: 'shipped', title: 'กำลังจัดส่ง' },
  { id: 'completed', title: 'สำเร็จ' },
  { id: 'cancelled', title: 'ยกเลิก' },
  { id: 'refunded', title: 'คืนเงินแล้ว' },
];

/** Tab → statuses it shows. "สำเร็จ" includes `picked_up` (pickup orders' terminal success state). */
const TAB_STATUSES: Record<string, OrderStatus[]> = {
  completed: ['completed', 'picked_up'],
};

function matchesTab(status: OrderStatus, tab: string): boolean {
  if (tab === 'all') return true;
  const mapped = TAB_STATUSES[tab];
  return mapped ? mapped.includes(status) : status === tab;
}

// status param ค่าเก่าจากหน้าบัญชี (pending/toShip/toReceive/toRate/other) แมปไปยังแท็บจริงที่ยังมีอยู่ (E.4 OrderStatus)
const LEGACY_STATUS_PARAM: Record<string, string> = {
  pending: 'awaiting_payment',
  toShip: 'paid',
  toReceive: 'shipped',
  toRate: 'completed',
  other: 'cancelled',
};

function normalizeTab(status?: string): string {
  if (!status) return 'all';
  if (TABS.some((tab) => tab.id === status)) return status;
  return LEGACY_STATUS_PARAM[status] ?? 'all';
}

/** Groups eligible review lines by order: `total` lines, `reviewed` of them already have a review. */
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
  refunded_amount: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  fulfillment_method: FulfillmentMethod;
  pickup_date: string | null;
  created_at: string;
  items: OrderItem[];
}

export default function OrderHistoryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ status?: string | string[] }>();
  const statusParam = firstParam(params.status);
  const [activeTab, setActiveTab] = useState(() => normalizeTab(statusParam));
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Reviews: per-order count of reviewable lines and how many already have the buyer's review.
  const [reviewByOrder, setReviewByOrder] = useState<Record<number, { total: number; reviewed: number }>>({});
  const [reviewsEnabled, setReviewsEnabled] = useState(true);

  useEffect(() => {
    setActiveTab(normalizeTab(statusParam));
  }, [statusParam]);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      const fetchOrders = async () => {
        setIsLoading(true);
        setHasError(false);
        try {
          const session = await getSession();
          const currentUserId = session?.userId ?? null;
          if (!isActive) return;

          // Compare against the ref, not the `userId` state: the focus effect's closure is only
          // re-created on reloadKey change, so `userId` here would be stale (B.4 account switch).
          if (currentUserId !== userIdRef.current) {
            userIdRef.current = currentUserId;
            setOrders([]);
            setUserId(currentUserId);
          }

          if (!currentUserId) {
            setIsLoading(false);
            return;
          }

          const { data, error } = await supabase
            .from('orders')
            .select(
              'id, order_no, subtotal, discount_amount, refunded_amount, promo_code, total_amount, status, payment_method, fulfillment_method, pickup_date, created_at, order_items(*)'
            )
            .eq('user_id', currentUserId)
            .order('created_at', { ascending: false });

          if (!isActive) return;
          if (error || !Array.isArray(data)) {
            setHasError(true);
          } else {
            setOrders(
              data.map((o: any) => ({ ...o, created_at: formatDateTime(o.created_at), items: o.order_items || [] }))
            );
            // Eligible lines only (picked_up/completed + inside the review window); failures just hide the buttons.
            const [reviewable, settings] = await Promise.all([
              listMyReviewableItems().catch(() => [] as ReviewableItem[]),
              getPublicSettings().catch(() => null),
            ]);
            if (!isActive) return;
            setReviewByOrder(buildReviewState(reviewable));
            setReviewsEnabled(settings?.allow_customer_reviews !== false);
          }
        } catch (error) {
          console.error('ดึงข้อมูลคำสั่งซื้อล้มเหลว:', error);
          if (isActive) setHasError(true);
        } finally {
          if (isActive) setIsLoading(false);
        }
      };
      fetchOrders();
      return () => {
        isActive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reloadKey])
  );

  const filtered = orders.filter((order) => matchesTab(order.status, activeTab));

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
      ) : !userId ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="user-circle-o" size={40} color="#cbd5e1" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">
            กรุณาเข้าสู่ระบบเพื่อดูประวัติการสั่งซื้อ
          </Text>
        </View>
      ) : hasError ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-circle" size={40} color="#cbd5e1" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">
            ดึงข้อมูลคำสั่งซื้อไม่สำเร็จ กรุณาลองใหม่
          </Text>
          <TouchableOpacity
            onPress={() => setReloadKey((k) => k + 1)}
            className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl"
          >
            <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 120, paddingTop: 12 }} showsVerticalScrollIndicator={false}>
          {filtered.length === 0 ? (
            <View className="items-center justify-center py-20">
              <FontAwesome name="shopping-basket" size={28} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2">ยังไม่มีคำสั่งซื้อในหมวดนี้</Text>
            </View>
          ) : (
            filtered.map((order) => (
              <TouchableOpacity
                key={order.id}
                activeOpacity={0.8}
                onPress={() =>
                  router.push(
                    (order.status === 'awaiting_payment' ? `/order/pay/${order.id}` : `/order/track/${order.id}`) as any
                  )
                }
                className="mx-4 mb-4 bg-white rounded-xl border border-slate-200 p-4"
              >
                <View className="flex-row justify-between items-center border-b border-slate-100 pb-2 mb-3">
                  <View className="flex-row items-center">
                    <FontAwesome name="shopping-basket" size={14} color="#5b8c4d" />
                    <Text className="text-xs font-ibm-bold text-slate-800 ml-2">{order.order_no}</Text>
                  </View>
                  <Text className={`text-[11px] font-ibm-bold ${ORDER_STATUS_COLOR[order.status] || 'text-orange-500'}`}>
                    {orderStatusLabel(order.status, order.fulfillment_method)}
                  </Text>
                </View>

                {order.fulfillment_method === 'pickup' ? (
                  <View className="self-start flex-row items-center bg-[#eef4ea] rounded-full px-2.5 py-1 mb-3">
                    <FontAwesome name="map-marker" size={10} color="#365c2c" />
                    <Text className="text-[10px] font-ibm-bold text-[#365c2c] ml-1.5">
                      รับที่โรงเรียน · {order.pickup_date ? formatThaiDateShort(order.pickup_date) : 'รอกำหนดวัน'}
                    </Text>
                  </View>
                ) : null}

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

                {order.status === 'awaiting_payment' ? (
                  <View className="flex-row items-center justify-center bg-amber-50 rounded-xl py-2 mt-3">
                    <FontAwesome name="qrcode" size={12} color="#d97706" />
                    <Text className="text-[11px] font-ibm-bold text-amber-600 ml-1.5">ไปชำระเงิน</Text>
                  </View>
                ) : order.status === 'shipped' || order.status === 'completed' ? (
                  <View className="flex-row items-center justify-center bg-[#f1f5f2] rounded-xl py-2 mt-3">
                    <FontAwesome name="map-marker" size={12} color="#5b8c4d" />
                    <Text className="text-[11px] font-ibm-bold text-[#5b8c4d] ml-1.5">ดูเส้นทางจัดส่ง</Text>
                  </View>
                ) : null}

                {reviewsEnabled && reviewByOrder[Number(order.id)] && (order.status === 'picked_up' || order.status === 'completed') ? (
                  <TouchableOpacity
                    onPress={() => router.push(`/review/${order.id}` as Href)}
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
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}
