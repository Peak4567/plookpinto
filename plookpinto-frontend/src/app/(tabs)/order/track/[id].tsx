/**
 * Order tracking screen (package FE-3, supabase/DESIGN-V2.md F.2 + DESIGN-V3.md E.4). Uses
 * `get_order_detail` (order + items + payment + refunds + `can_request_refund` + V3 `pickup`) and,
 * for shipping orders only, `shipment-track` (real per-shipment event timeline, E.7).
 * Pickup orders (ประตู 7) show the pickup card with the 4-digit code instead of the shipment timeline.
 */
import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import {
  cancelMyOrder,
  confirmOrderReceived,
  getOrderDetail,
  shipmentTrack,
} from '../../../../lib/api/orders';
import { markOrderArrived } from '../../../../lib/api/pickup';
import { listMyReviewableItems } from '../../../../lib/api/reviews';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { ORDER_STATUS_COLOR, formatThaiDateLong, formatTimeHM, orderStatusLabel } from '../../../../lib/labels';
import { getPublicSettings } from '../../../../lib/settings';
import { firstParam, parseIntStrict } from '../../../../lib/validate';
import type { GetOrderDetailOutput, ShipmentTrackShipment } from '../../../../types/api';

const SHIPMENT_STATUS_LABEL: Record<string, string> = {
  pending: 'รอจัดส่ง',
  info_received: 'รับพัสดุแล้ว',
  in_transit: 'กำลังนำส่ง',
  out_for_delivery: 'กำลังนำส่งถึงผู้รับ',
  delivered: 'จัดส่งสำเร็จ',
  failed_attempt: 'นำส่งไม่สำเร็จ',
  returned: 'ตีกลับ',
  exception: 'มีปัญหาในการจัดส่ง',
  unknown: 'ไม่ทราบสถานะ',
};

/** Pickup orders in these statuses are polled every 20 s while the screen is focused. */
const POLL_STATUSES = ['paid', 'ready_for_pickup'];
const POLL_INTERVAL_MS = 20_000;

function ShipmentCard({ shipment }: { shipment: ShipmentTrackShipment }) {
  return (
    <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
      <View className="flex-row items-center justify-between mb-2">
        <Text className="font-ibm-bold text-sm text-slate-800">{shipment.carrier_name}</Text>
        <View className="bg-[#eef4ea] rounded-full px-3 py-1">
          <Text className="font-ibm-bold text-[11px] text-[#365c2c]">
            {SHIPMENT_STATUS_LABEL[shipment.status] || shipment.status}
          </Text>
        </View>
      </View>
      <View className="flex-row items-center mb-3">
        <Text className="font-ibm text-xs text-slate-500">เลขพัสดุ: </Text>
        <Text className="font-ibm-bold text-xs text-slate-700">{shipment.tracking_no}</Text>
        {shipment.tracking_url ? (
          <TouchableOpacity onPress={() => Linking.openURL(shipment.tracking_url!)} className="ml-2">
            <FontAwesome name="external-link" size={12} color="#5b8c4d" />
          </TouchableOpacity>
        ) : null}
      </View>

      {shipment.events.length === 0 ? (
        <Text className="font-ibm text-xs text-slate-400">ยังไม่มีข้อมูลการเคลื่อนไหวของพัสดุ</Text>
      ) : (
        <View>
          {shipment.events.map((event, index) => (
            <View key={`${event.event_at}-${index}`} className="flex-row mb-2.5">
              <View className="items-center mr-3" style={{ width: 14 }}>
                <View
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: index === 0 ? '#5b8c4d' : '#cbd5e1' }}
                />
                {index !== shipment.events.length - 1 && (
                  <View className="flex-1 w-[1px] bg-slate-200 mt-1" style={{ minHeight: 18 }} />
                )}
              </View>
              <View className="flex-1 pb-0.5">
                <Text className={`font-ibm-bold text-xs ${index === 0 ? 'text-slate-800' : 'text-slate-500'}`}>
                  {SHIPMENT_STATUS_LABEL[event.status] || event.status}
                </Text>
                <Text className="font-ibm text-[11px] text-slate-500 mt-0.5">{event.description}</Text>
                <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">
                  {formatDateTime(event.event_at)}
                  {event.location ? ` · ${event.location}` : ''}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/** 3-step progress for pickup orders: ชำระเงินแล้ว → พร้อมรับ → รับสินค้าแล้ว. */
function PickupProgress({ order }: { order: GetOrderDetailOutput['order'] }) {
  const paidDone = ['paid', 'ready_for_pickup', 'picked_up', 'unclaimed'].includes(order.status);
  const readyDone = order.ready_at !== null || ['ready_for_pickup', 'picked_up', 'unclaimed'].includes(order.status);
  const pickedDone = order.status === 'picked_up';
  const steps = [
    { label: 'ชำระเงินแล้ว', done: paidDone },
    { label: 'พร้อมรับ', done: readyDone },
    { label: 'รับสินค้าแล้ว', done: pickedDone },
  ];
  return (
    <View className="flex-row items-start mt-4">
      {steps.map((step, index) => (
        <View key={step.label} className="flex-1 items-center">
          <View className="flex-row items-center w-full">
            <View className={`flex-1 h-[2px] ${index === 0 ? 'bg-transparent' : step.done ? 'bg-[#5b8c4d]' : 'bg-slate-200'}`} />
            <View
              className={`w-6 h-6 rounded-full items-center justify-center ${step.done ? 'bg-[#5b8c4d]' : 'bg-slate-200'}`}
            >
              {step.done ? <FontAwesome name="check" size={11} color="#fff" /> : (
                <Text className="font-ibm-bold text-[10px] text-slate-500">{index + 1}</Text>
              )}
            </View>
            <View className={`flex-1 h-[2px] ${index === steps.length - 1 ? 'bg-transparent' : steps[index + 1].done ? 'bg-[#5b8c4d]' : 'bg-slate-200'}`} />
          </View>
          <Text className={`font-ibm text-[10px] mt-1.5 text-center ${step.done ? 'text-[#365c2c] font-ibm-bold' : 'text-slate-400'}`}>
            {step.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

export default function OrderTrackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const orderId = parseIntStrict(firstParam(params.id));

  const [order, setOrder] = useState<GetOrderDetailOutput | null>(null);
  const [shipments, setShipments] = useState<ShipmentTrackShipment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [isActing, setIsActing] = useState(false);
  const actingRef = useRef(false);
  const [isFocused, setIsFocused] = useState(false);
  // Reviews: null = nothing reviewable on this order (button hidden); otherwise line counts.
  const [reviewInfo, setReviewInfo] = useState<{ total: number; reviewed: number } | null>(null);
  const [reviewsEnabled, setReviewsEnabled] = useState(true);
  // Latest-request guard so a slow response never overwrites a newer one.
  const requestIdRef = useRef(0);

  /** Loads the order. `silent` = background refresh (polling): keeps the current view, no spinner. */
  const fetchOrder = useCallback(
    async (silent: boolean) => {
      const requestId = ++requestIdRef.current;
      const isCurrent = () => requestId === requestIdRef.current;
      if (orderId === null) {
        setHasError(true);
        setIsLoading(false);
        return;
      }
      if (!silent) {
        setIsLoading(true);
        setHasError(false);
      }
      try {
        const detail = await getOrderDetail({ p_order_id: orderId });
        if (!isCurrent()) return;
        setOrder(detail);
        setHasError(false);

        // Pickup orders have no parcel timeline; shipping orders keep the shipment-track view.
        if (detail.order.fulfillment_method === 'pickup' || detail.shipments.length === 0) {
          setShipments([]);
        } else {
          try {
            const track = await shipmentTrack({ order_id: orderId });
            if (isCurrent()) setShipments(track.shipments);
          } catch {
            // shipment-track returns cached data on upstream failure per E.7; a thrown error here means
            // we couldn't even authorize/read — fall back to the order's own shipment list without a timeline.
            if (isCurrent()) {
              setShipments(
                detail.shipments.map((s) => ({
                  id: s.id,
                  shop_id: s.shop_id,
                  carrier_code: s.carrier_code,
                  carrier_name: s.carrier_name,
                  tracking_no: s.tracking_no,
                  tracking_url: s.tracking_url,
                  status: s.status,
                  last_event_at: null,
                  last_polled_at: null,
                  events: [],
                }))
              );
            }
          }
        }
      } catch {
        if (isCurrent() && !silent) setHasError(true);
      } finally {
        if (isCurrent() && !silent) setIsLoading(false);
      }
    },
    [orderId]
  );

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      void fetchOrder(false);
      return () => {
        setIsFocused(false);
      };
    }, [fetchOrder])
  );

  // Poll pickup orders that are still waiting (paid / ready_for_pickup) while focused, so the
  // "พร้อมรับ" state and the arrival/handover result appear without a manual reload.
  const pollStatus = order?.order.fulfillment_method === 'pickup' ? order.order.status : null;
  // F8: a poll tick is skipped while the previous background refresh is still in flight.
  const pollInFlightRef = useRef(false);
  useEffect(() => {
    if (!isFocused || pollStatus === null || !POLL_STATUSES.includes(pollStatus)) return;
    const timer = setInterval(() => {
      if (pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      void fetchOrder(true).finally(() => {
        pollInFlightRef.current = false;
      });
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isFocused, pollStatus, fetchOrder]);

  // Review entry point: only for delivered/picked-up orders, re-checked whenever the screen regains focus
  // (the user may have just written a review on /review/[orderId]).
  const orderStatus = order?.order.status ?? null;
  useEffect(() => {
    if (!isFocused || orderId === null || (orderStatus !== 'picked_up' && orderStatus !== 'completed')) {
      setReviewInfo(null);
      return;
    }
    let active = true;
    Promise.all([
      listMyReviewableItems({ p_order_id: orderId }).catch(() => []),
      getPublicSettings().catch(() => null),
    ]).then(([rows, settings]) => {
      if (!active) return;
      setReviewsEnabled(settings?.allow_customer_reviews !== false);
      setReviewInfo(
        rows.length > 0
          ? { total: rows.length, reviewed: rows.filter((r) => r.review !== null).length }
          : null
      );
    });
    return () => {
      active = false;
    };
  }, [isFocused, orderId, orderStatus]);

  const runAction = async (action: () => Promise<void>) => {
    if (actingRef.current) return;
    actingRef.current = true;
    setIsActing(true);
    try {
      await action();
      await fetchOrder(false);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      actingRef.current = false;
      setIsActing(false);
    }
  };

  const handlePay = () => {
    if (orderId !== null) router.push(`/order/pay/${orderId}` as any);
  };

  const handleArrived = () => {
    Alert.alert('ถึงที่ประตู 7 แล้ว', 'แจ้งเจ้าหน้าที่ว่าคุณมาถึงเพื่อรับสินค้าแล้ว', [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ถึงแล้ว',
        onPress: () =>
          runAction(async () => {
            if (orderId === null) return;
            await markOrderArrived({ p_order_id: orderId });
          }),
      },
    ]);
  };

  const handleConfirmReceived = () => {
    Alert.alert('ยืนยันได้รับสินค้า', 'คุณได้รับสินค้าเรียบร้อยแล้วใช่หรือไม่?', [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ยืนยัน',
        onPress: () =>
          runAction(async () => {
            if (orderId === null) return;
            await confirmOrderReceived({ p_order_id: orderId });
            Alert.alert('สำเร็จ', 'ยืนยันได้รับสินค้าเรียบร้อยแล้ว');
          }),
      },
    ]);
  };

  const handleCancelOrder = () => {
    Alert.alert('ยกเลิกคำสั่งซื้อ', 'คุณต้องการยกเลิกคำสั่งซื้อนี้ใช่หรือไม่?', [
      { text: 'ไม่ยกเลิก', style: 'cancel' },
      {
        text: 'ยืนยันยกเลิก',
        style: 'destructive',
        onPress: () =>
          runAction(async () => {
            if (orderId === null) return;
            await cancelMyOrder({ p_order_id: orderId, p_reason: 'ผู้ซื้อยกเลิกคำสั่งซื้อ' });
            Alert.alert('สำเร็จ', 'ยกเลิกคำสั่งซื้อเรียบร้อยแล้ว');
          }),
      },
    ]);
  };

  const handleRequestRefund = () => {
    if (orderId !== null) router.push(`/order/refund/${orderId}` as any);
  };

  const isPickup = order?.order.fulfillment_method === 'pickup';
  const pickup = order?.pickup ?? null;

  const renderPickupCard = (detail: GetOrderDetailOutput) => {
    const o = detail.order;
    const showProgress = !['awaiting_payment', 'cancelled', 'refunded'].includes(o.status);
    return (
      <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
        <Text className="font-ibm-bold text-sm text-slate-800">การรับสินค้าที่ประตู 7</Text>

        <View className="flex-row items-center mt-3">
          <FontAwesome name="calendar" size={13} color="#365c2c" />
          <Text className="font-ibm-bold text-sm text-slate-800 ml-2 flex-1">
            {o.pickup_date ? formatThaiDateLong(o.pickup_date) : 'ยังไม่กำหนดวันรับ (กำลังจัดรอบ)'}
          </Text>
        </View>
        {o.postponed_count > 0 ? (
          <Text className="font-ibm text-[11px] text-slate-500 mt-1">เลื่อนมาจากรอบก่อน</Text>
        ) : null}

        {o.pickup_code ? (
          <View className="items-center mt-4">
            <View className="border-2 border-[#5b8c4d] rounded-2xl bg-[#f4f8f1] px-6 py-4">
              <Text selectable className="text-5xl font-ibm-bold text-[#365c2c] tracking-[8px]">
                {o.pickup_code}
              </Text>
            </View>
            <Text className="font-ibm text-xs text-slate-500 mt-2">แสดงรหัสนี้ให้เจ้าหน้าที่</Text>
          </View>
        ) : null}

        <View className="flex-row items-center justify-between mt-4">
          <Text className="font-ibm text-xs text-slate-500">สถานะ</Text>
          <View className="bg-[#eef4ea] rounded-full px-3 py-1">
            <Text className={`font-ibm-bold text-[11px] ${ORDER_STATUS_COLOR[o.status]}`}>
              {orderStatusLabel(o.status, o.fulfillment_method)}
            </Text>
          </View>
        </View>

        {pickup ? (
          <Text className="font-ibm text-xs text-slate-600 mt-2">
            รับภายใน {formatTimeHM(pickup.deadline_time)} น. · {pickup.location}
          </Text>
        ) : null}

        {showProgress ? <PickupProgress order={o} /> : null}

        {o.status === 'unclaimed' ? (
          <View className="bg-orange-50 border border-orange-200 rounded-xl p-3 mt-4">
            <Text className="font-ibm-bold text-xs text-orange-700">ยังไม่ได้รับสินค้า</Text>
            <Text className="font-ibm text-xs text-orange-700 mt-1 leading-5">
              สินค้าถูกเก็บในตู้เย็นโรงเรียน ไม่รับประกันความสดในวันถัดไป กรุณาติดต่อเจ้าหน้าที่
            </Text>
          </View>
        ) : null}

        {o.arrived_at ? (
          <Text className="font-ibm-bold text-xs text-[#365c2c] mt-4">
            แจ้งเจ้าหน้าที่แล้ว เมื่อ {formatTimeHM(o.arrived_at)} น.
          </Text>
        ) : pickup?.can_mark_arrived ? (
          <TouchableOpacity
            onPress={handleArrived}
            disabled={isActing}
            className="bg-[#5b8c4d] py-3.5 rounded-xl items-center mt-4"
          >
            {isActing ? <ActivityIndicator size="small" color="#fff" /> : (
              <Text className="font-ibm-bold text-sm text-white">ถึงแล้ว</Text>
            )}
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">ติดตามคำสั่งซื้อ</Text>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : hasError || !order ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-circle" size={40} color="#cbd5e1" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">
            ไม่พบข้อมูลคำสั่งซื้อ หรือเกิดข้อผิดพลาดในการโหลดข้อมูล
          </Text>
          <TouchableOpacity onPress={() => void fetchOrder(false)} className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl">
            <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-sm text-slate-800">{order.order.order_no}</Text>
              <Text className={`font-ibm-bold text-xs ${ORDER_STATUS_COLOR[order.order.status]}`}>
                {orderStatusLabel(order.order.status, order.order.fulfillment_method)}
              </Text>
            </View>

            <View className="flex-row items-start mb-2">
              <FontAwesome name={isPickup ? 'map-marker' : 'truck'} size={14} color="#365c2c" style={{ marginTop: 2, width: 18 }} />
              <Text className="font-ibm text-xs text-slate-600 ml-1 flex-1">
                {isPickup ? `รับที่ ${pickup?.location ?? 'ประตู 7'}` : order.order.shipping_address}
              </Text>
            </View>
            <Text className="font-ibm text-[11px] text-slate-400">สั่งซื้อเมื่อ {formatDateTime(order.order.created_at)}</Text>

            <View className="border-t border-slate-100 mt-3 pt-3">
              {order.items.map((item) => (
                <View key={item.id} className="flex-row justify-between mb-1">
                  <Text className="font-ibm text-xs text-slate-600 flex-1" numberOfLines={1}>
                    {item.product_name}
                    {item.refunded_qty > 0 ? ` (คืนเงินแล้ว ${item.refunded_qty})` : ''}
                  </Text>
                  <Text className="font-ibm text-xs text-slate-400 ml-2">x{item.qty}</Text>
                </View>
              ))}
              {order.order.coupon_discount_amount > 0 && (
                <View className="flex-row justify-between mt-2">
                  <Text className="font-ibm text-xs text-slate-500">คูปอง</Text>
                  <Text className="font-ibm-bold text-xs text-red-500">-฿{order.order.coupon_discount_amount.toLocaleString()}</Text>
                </View>
              )}
              <View className="flex-row justify-between mt-2">
                <Text className="font-ibm-bold text-xs text-slate-700">ยอดชำระ</Text>
                <Text className="font-ibm-bold text-xs text-[#5b8c4d]">฿{order.order.total_amount.toLocaleString()}</Text>
              </View>
              {order.order.refunded_amount > 0 && (
                <View className="flex-row justify-between mt-1">
                  <Text className="font-ibm text-xs text-slate-500">คืนเงินแล้ว</Text>
                  <Text className="font-ibm-bold text-xs text-red-500">-฿{order.order.refunded_amount.toLocaleString()}</Text>
                </View>
              )}
            </View>
          </View>

          {isPickup ? renderPickupCard(order) : null}

          {order.refunds.length > 0 && (
            <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
              <Text className="font-ibm-bold text-sm text-slate-800 mb-2">คำขอคืนเงิน</Text>
              {order.refunds.map((refund) => (
                <View key={refund.id} className="flex-row justify-between items-center mb-1.5">
                  <Text className="font-ibm text-xs text-slate-600">
                    ฿{refund.requested_amount.toLocaleString()} ({formatDateTime(refund.created_at)})
                  </Text>
                  <Text
                    className={`font-ibm-bold text-xs ${
                      refund.status === 'approved'
                        ? 'text-[#5b8c4d]'
                        : refund.status === 'rejected'
                          ? 'text-red-500'
                          : refund.status === 'cancelled'
                            ? 'text-slate-400'
                            : 'text-amber-600'
                    }`}
                  >
                    {refund.status === 'pending'
                      ? 'รอตรวจสอบ'
                      : refund.status === 'approved'
                        ? 'อนุมัติแล้ว'
                        : refund.status === 'rejected'
                          ? 'ถูกปฏิเสธ'
                          : 'ยกเลิกแล้ว'}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {!isPickup && shipments.length > 0 && (
            <>
              <Text className="font-ibm-bold text-sm text-slate-800 mb-2">การจัดส่ง</Text>
              {shipments.map((shipment) => (
                <ShipmentCard key={shipment.id} shipment={shipment} />
              ))}
            </>
          )}

          <View style={{ gap: 10 }}>
            {order.order.status === 'awaiting_payment' && (
              <TouchableOpacity onPress={handlePay} disabled={isActing} className="bg-[#5b8c4d] py-3.5 rounded-xl items-center">
                <Text className="font-ibm-bold text-sm text-white">ชำระเงิน</Text>
              </TouchableOpacity>
            )}
            {order.order.status === 'shipped' && (
              <TouchableOpacity
                onPress={handleConfirmReceived}
                disabled={isActing}
                className="bg-[#5b8c4d] py-3.5 rounded-xl items-center flex-row justify-center"
              >
                {isActing ? <ActivityIndicator size="small" color="#fff" /> : (
                  <Text className="font-ibm-bold text-sm text-white">ยืนยันได้รับสินค้า</Text>
                )}
              </TouchableOpacity>
            )}
            {reviewInfo && reviewsEnabled ? (
              <TouchableOpacity
                onPress={() => router.push(`/review/${orderId}` as Href)}
                disabled={isActing}
                accessibilityRole="button"
                className="bg-white border border-amber-400 py-3.5 rounded-xl items-center flex-row justify-center"
              >
                <FontAwesome name="star" size={13} color="#d97706" />
                <Text className="font-ibm-bold text-sm text-amber-600 ml-2">
                  {reviewInfo.reviewed > 0 ? 'ดู/แก้ไขรีวิว' : 'รีวิวสินค้า'}
                </Text>
              </TouchableOpacity>
            ) : null}
            {order.can_request_refund && (
              <>
                <TouchableOpacity
                  onPress={handleRequestRefund}
                  disabled={isActing}
                  className="bg-white border border-[#5b8c4d] py-3.5 rounded-xl items-center"
                >
                  <Text className="font-ibm-bold text-sm text-[#5b8c4d]">ขอคืนเงิน</Text>
                </TouchableOpacity>
                {order.order.refund_deadline_at ? (
                  <Text className="font-ibm text-[11px] text-slate-500 text-center">
                    ขอเคลมได้ถึง {formatDateTime(order.order.refund_deadline_at)}
                  </Text>
                ) : null}
              </>
            )}
            {order.order.status === 'awaiting_payment' && (
              <TouchableOpacity
                onPress={handleCancelOrder}
                disabled={isActing}
                className="bg-white border border-red-300 py-3.5 rounded-xl items-center flex-row justify-center"
              >
                {isActing ? <ActivityIndicator size="small" color="#ef4444" /> : (
                  <Text className="font-ibm-bold text-sm text-red-500">ยกเลิกคำสั่งซื้อ</Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}
