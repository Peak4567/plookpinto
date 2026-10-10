/**
 * Order tracking screen (package FE-3, supabase/DESIGN-V2.md F.2). Replaces the old fake
 * animated-map/progress-bar mock with `get_order_detail` (order + items + payment + refunds +
 * `can_request_refund`) and `shipment-track` (real per-shipment event timeline, E.7).
 */
import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { cancelMyOrder, confirmOrderReceived, getOrderDetail, shipmentTrack } from '../../../../lib/api/orders';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { firstParam, parseIntStrict } from '../../../../lib/validate';
import type { GetOrderDetailOutput, OrderStatus, ShipmentTrackShipment } from '../../../../types/api';

const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  awaiting_payment: 'รอชำระเงิน',
  paid: 'รอจัดส่ง',
  shipped: 'กำลังจัดส่ง',
  completed: 'สำเร็จ',
  cancelled: 'ยกเลิก',
  refunded: 'คืนเงินแล้ว',
};

const ORDER_STATUS_COLOR: Record<OrderStatus, string> = {
  awaiting_payment: 'text-amber-600',
  paid: 'text-sky-600',
  shipped: 'text-sky-600',
  completed: 'text-[#5b8c4d]',
  cancelled: 'text-red-500',
  refunded: 'text-slate-500',
};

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

export default function OrderTrackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const orderId = parseIntStrict(firstParam(params.id));

  const [order, setOrder] = useState<GetOrderDetailOutput | null>(null);
  const [shipments, setShipments] = useState<ShipmentTrackShipment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [isActing, setIsActing] = useState(false);
  const actingRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      const fetchOrder = async () => {
        setIsLoading(true);
        setHasError(false);
        if (orderId === null) {
          if (isActive) {
            setHasError(true);
            setIsLoading(false);
          }
          return;
        }
        try {
          const detail = await getOrderDetail({ p_order_id: orderId });
          if (!isActive) return;
          setOrder(detail);

          if (detail.shipments.length > 0) {
            try {
              const track = await shipmentTrack({ order_id: orderId });
              if (isActive) setShipments(track.shipments);
            } catch {
              // shipment-track returns cached data on upstream failure per E.7; a thrown error
              // here means we couldn't even authorize/read — fall back to the order's own
              // shipment list without a timeline rather than blocking the whole screen.
              if (isActive) {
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
          } else if (isActive) {
            setShipments([]);
          }
        } catch (error) {
          if (isActive) setHasError(true);
        } finally {
          if (isActive) setIsLoading(false);
        }
      };
      fetchOrder();
      return () => {
        isActive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orderId, reloadKey])
  );

  const runAction = async (action: () => Promise<void>) => {
    if (actingRef.current) return;
    actingRef.current = true;
    setIsActing(true);
    try {
      await action();
      setReloadKey((k) => k + 1);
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
          <TouchableOpacity onPress={() => setReloadKey((k) => k + 1)} className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl">
            <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-sm text-slate-800">{order.order.order_no}</Text>
              <Text className={`font-ibm-bold text-xs ${ORDER_STATUS_COLOR[order.order.status]}`}>
                {ORDER_STATUS_LABEL[order.order.status]}
              </Text>
            </View>

            <View className="flex-row items-start mb-2">
              <FontAwesome name="map-marker" size={14} color="#365c2c" style={{ marginTop: 2, width: 18 }} />
              <Text className="font-ibm text-xs text-slate-600 ml-1 flex-1">{order.order.shipping_address}</Text>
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

          {shipments.length > 0 && (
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
            {order.can_request_refund && (
              <TouchableOpacity
                onPress={handleRequestRefund}
                disabled={isActing}
                className="bg-white border border-[#5b8c4d] py-3.5 rounded-xl items-center"
              >
                <Text className="font-ibm-bold text-sm text-[#5b8c4d]">ขอคืนเงิน</Text>
              </TouchableOpacity>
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
