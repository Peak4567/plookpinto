import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Dimensions, Image, Linking, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import ReturnRequestModal, { canRequestReturn } from '../../../../components/ReturnRequestModal';
import ShipmentTracking from '../../../../components/ShipmentTracking';
import { formatBkkDateTimeThai, formatPickupDateThai, formatTimeThai } from '../../../../components/PickupPreviewCard';
import {
  autoCloseNote,
  BUYER_CAN_CONFIRM,
  CARRIER_LABEL,
  isAwaitingHandover,
  type OrderStatus,
  ORDER_STATUS_LABEL,
  RETURN_STATUS_LABEL,
  type ReturnStatus,
  trackingUrl,
} from '../../../../lib/shipping';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { callRpc } from '../../../../lib/api/core';
import { getOrderPickup, markOrderArrived } from '../../../../lib/api/pickup';
import { listMyReviewableItems } from '../../../../lib/api/reviews';
import { toThaiMessage } from '../../../../lib/errors';
import { getPublicSettings } from '../../../../lib/settings';
import { supabase } from '../../../../lib/supabase';
import type { OrderPickup } from '../../../../types/api';
const SCREEN_WIDTH = Dimensions.get('window').width;

const TILE_SIZE = 256;
const ZOOM = 12;
const PIXEL_PADDING = 190;
const MAP_MAX_HEIGHT = 380;

const START = { lat: 13.913, lon: 100.518, label: 'ร้านค้า/เกษตรกร' };
const END = { lat: 14.0208, lon: 100.525 };

const STATUS_LABEL: Record<string, string> = ORDER_STATUS_LABEL;

const HOME_STEPS = ['ชำระเงิน', 'รอร้านยืนยัน', 'กำลังจัดเตรียมสินค้า', 'กำลังขนส่ง (ไปรษณีย์ไทย)', 'ได้รับสินค้าแล้ว'];
const HOME_STEP_OF: Record<string, number> = { pending_payment: 0, paid: 1, preparing: 2, shipped: 3 };
const SCHOOL_STEPS = [
  'ชำระเงิน',
  'รอร้านยืนยัน',
  'กำลังจัดเตรียมสินค้า',
  'กำลังนำส่งไปที่โรงเรียน',
  'สินค้าถึงโรงเรียนแล้ว รอรับ',
  'เจ้าหน้าที่ส่งมอบแล้ว รอผู้ซื้อยืนยัน',
  'ได้รับสินค้าแล้ว',
];
/** ขั้นของออเดอร์รับที่โรงเรียนก่อนส่งมอบ (ready_for_pickup/unclaimed = 4); หลังส่งมอบ = 5 (ดู currentIndex) */
const SCHOOL_STEP_OF: Record<string, number> = {
  pending_payment: 0,
  paid: 1,
  preparing: 2,
  to_school: 3,
  ready_for_pickup: 4,
  unclaimed: 4,
};
/** สถานะที่แสดงรหัสรับสินค้า (ตรงกับ get_order_pickup; ไม่แสดงเมื่อเสร็จ/ยกเลิก) */
const PICKUP_CODE_STATUSES: string[] = ['paid', 'preparing', 'to_school', 'ready_for_pickup', 'unclaimed'];
const DEFAULT_SCHOOL_AUTO_CLOSE_DAYS = 3;
const RETURN_BADGE_COLOR: Record<ReturnStatus, { color: string; bg: string }> = {
  open: { color: '#d97706', bg: '#fffbeb' },
  refunded: { color: '#059669', bg: '#ecfdf5' },
  rejected: { color: '#dc2626', bg: '#fef2f2' },
};

function lon2px(lon: number, zoom: number) {
  return ((lon + 180) / 360) * Math.pow(2, zoom) * TILE_SIZE;
}
function lat2px(lat: number, zoom: number) {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, zoom) * TILE_SIZE;
}

function buildMapLayout() {
  const startPx = { x: lon2px(START.lon, ZOOM), y: lat2px(START.lat, ZOOM) };
  const endPx = { x: lon2px(END.lon, ZOOM), y: lat2px(END.lat, ZOOM) };

  const minX = Math.min(startPx.x, endPx.x) - PIXEL_PADDING;
  const maxX = Math.max(startPx.x, endPx.x) + PIXEL_PADDING;
  const minY = Math.min(startPx.y, endPx.y) - PIXEL_PADDING;
  const maxY = Math.max(startPx.y, endPx.y) + PIXEL_PADDING;

  const tileXMin = Math.floor(minX / TILE_SIZE);
  const tileXMax = Math.floor(maxX / TILE_SIZE);
  const tileYMin = Math.floor(minY / TILE_SIZE);
  const tileYMax = Math.floor(maxY / TILE_SIZE);

  const originX = tileXMin * TILE_SIZE;
  const originY = tileYMin * TILE_SIZE;
  const mosaicWidth = (tileXMax - tileXMin + 1) * TILE_SIZE;
  const mosaicHeight = (tileYMax - tileYMin + 1) * TILE_SIZE;

  const tiles: { x: number; y: number; left: number; top: number }[] = [];
  for (let x = tileXMin; x <= tileXMax; x++) {
    for (let y = tileYMin; y <= tileYMax; y++) {
      tiles.push({ x, y, left: (x - tileXMin) * TILE_SIZE, top: (y - tileYMin) * TILE_SIZE });
    }
  }

  const startLocal = { x: startPx.x - originX, y: startPx.y - originY };
  const endLocal = { x: endPx.x - originX, y: endPx.y - originY };

  const scaleByWidth = (SCREEN_WIDTH - 32) / mosaicWidth;
  const scaleByHeight = MAP_MAX_HEIGHT / mosaicHeight;
  const scale = Math.min(scaleByWidth, scaleByHeight);

  return { tiles, mosaicWidth, mosaicHeight, startLocal, endLocal, scale };
}

function OrderTimeline({ steps, currentIndex }: { steps: string[]; currentIndex: number }) {
  return (
    <View>
      {steps.map((label, i) => {
        const isDone = i < currentIndex;
        const isCurrent = i === currentIndex;
        const isLast = i === steps.length - 1;
        return (
          <View key={label} className="flex-row">
            <View className="items-center mr-3">
              <View
                className={`w-6 h-6 rounded-full items-center justify-center ${
                  isDone || isCurrent ? 'bg-[#5b8c4d]' : 'bg-slate-100 border border-slate-300'
                }`}
              >
                {isDone ? (
                  <FontAwesome name="check" size={10} color="#ffffff" />
                ) : isCurrent ? (
                  <View className="w-2 h-2 rounded-full bg-white" />
                ) : null}
              </View>
              {!isLast && <View className={`w-0.5 flex-1 min-h-[24px] ${isDone ? 'bg-[#5b8c4d]' : 'bg-slate-200'}`} />}
            </View>
            <View className={`flex-1 pt-0.5 ${isLast ? '' : 'pb-5'}`}>
              <Text
                className={`text-xs ${
                  isCurrent ? 'font-ibm-bold text-[#365c2c]' : isDone ? 'font-ibm-bold text-slate-700' : 'font-ibm text-slate-400'
                }`}
              >
                {label}
              </Text>
              {isCurrent && <Text className="text-[10px] font-ibm text-[#5b8c4d] mt-0.5">กำลังดำเนินการ</Text>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** วันปัจจุบันตามเวลาไทย (YYYY-MM-DD) */
function bkkTodayIso(): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

interface SchoolPickupCardProps {
  status: string;
  pickup: OrderPickup | null;
  failed: boolean;
  isArriving: boolean;
  onArrive: () => void;
  onRetry: () => void;
}

/** การ์ดรับสินค้าที่โรงเรียน: วัน/เวลา/จุดรับ, รหัส 4 หลักขนาดใหญ่, ปุ่มฉันถึงแล้ว, ประกาศสินค้าค้างรับ */
function SchoolPickupCard({ status, pickup, failed, isArriving, onArrive, onRetry }: SchoolPickupCardProps) {
  if (!pickup) {
    return (
      <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 p-4 items-center">
        {failed ? (
          <>
            <Text className="font-ibm text-xs text-red-500 mb-3">โหลดรายละเอียดการรับสินค้าไม่สำเร็จ</Text>
            <TouchableOpacity onPress={onRetry} accessibilityRole="button" className="bg-[#5b8c4d] rounded-xl px-5 py-2">
              <Text className="font-ibm-bold text-xs text-white">ลองใหม่</Text>
            </TouchableOpacity>
          </>
        ) : (
          <ActivityIndicator size="small" color="#5b8c4d" />
        )}
      </View>
    );
  }

  const code = pickup.pickup_code;
  const showCode = !!code && PICKUP_CODE_STATUSES.includes(status);
  const isUnclaimed = status === 'unclaimed';
  const arrivedAt = pickup.buyer_arrived_at;
  const waitingForDate = status === 'ready_for_pickup' && !!pickup.pickup_date && pickup.pickup_date > bkkTodayIso();

  return (
    <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 p-4">
      <View className="flex-row items-center mb-3">
        <View className="w-9 h-9 rounded-full bg-[#eef4ea] items-center justify-center">
          <FontAwesome name="graduation-cap" size={15} color="#365c2c" />
        </View>
        <Text className="font-ibm-bold text-sm text-slate-800 ml-3 flex-1">การรับสินค้าที่โรงเรียน</Text>
      </View>

      <View className="flex-row items-start mb-2">
        <FontAwesome name="map-marker" size={12} color="#64748b" style={{ marginTop: 2, width: 18 }} />
        <Text className="font-ibm text-xs text-slate-600 ml-1 flex-1 leading-5">{pickup.location}</Text>
      </View>
      <View className="flex-row items-start mb-2">
        <FontAwesome name="calendar" size={12} color="#64748b" style={{ marginTop: 2, width: 18 }} />
        <Text className="font-ibm-bold text-xs text-slate-700 ml-1 flex-1 leading-5">
          {pickup.pickup_date ? formatPickupDateThai(pickup.pickup_date) : 'ยังไม่กำหนดวันรับ (แอดมินจะกำหนดให้)'}
        </Text>
      </View>
      <View className="flex-row items-start">
        <FontAwesome name="clock-o" size={12} color="#64748b" style={{ marginTop: 2, width: 18 }} />
        <Text className="font-ibm text-xs text-slate-600 ml-1 flex-1 leading-5">
          เวลารับ {formatTimeThai(pickup.pickup_start_time)} – {formatTimeThai(pickup.pickup_deadline_time)}
        </Text>
      </View>

      {showCode && code && (
        <View
          className="items-center bg-[#f1f5f2] rounded-xl py-5 mt-4"
          accessible
          accessibilityLabel={`รหัสรับสินค้า ${code.split('').join(' ')}`}
        >
          <Text className="font-ibm text-[11px] text-slate-500">รหัสรับสินค้า (แสดงให้เจ้าหน้าที่)</Text>
          <Text className="font-ibm-bold mt-1" style={{ fontSize: 40, letterSpacing: 8, color: '#365c2c' }} selectable>
            {code}
          </Text>
        </View>
      )}

      {waitingForDate && pickup.pickup_date && (
        <Text className="font-ibm text-[11px] text-slate-500 mt-3 leading-4">
          มารับได้ตั้งแต่วัน {formatPickupDateThai(pickup.pickup_date)}
        </Text>
      )}

      {arrivedAt ? (
        <View className="flex-row items-center bg-emerald-50 rounded-xl px-3 py-2.5 mt-4">
          <FontAwesome name="check-circle" size={13} color="#059669" />
          <Text className="font-ibm-bold text-xs text-emerald-700 ml-2 flex-1">
            แจ้งว่าถึงแล้วเมื่อ {formatBkkDateTimeThai(arrivedAt)}
          </Text>
        </View>
      ) : (
        pickup.can_mark_arrived && (
          <View className="mt-4">
            <TouchableOpacity
              onPress={onArrive}
              disabled={isArriving}
              accessibilityRole="button"
              className="bg-[#5b8c4d] py-3.5 rounded-xl items-center flex-row justify-center"
            >
              {isArriving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <FontAwesome name="map-marker" size={13} color="#fff" />
                  <Text className="font-ibm-bold text-white text-sm ml-2">ฉันถึงแล้ว</Text>
                </>
              )}
            </TouchableOpacity>
            <Text className="font-ibm text-[10px] text-slate-400 text-center mt-2">กดเมื่อคุณมาถึงจุดรับสินค้าแล้ว</Text>
          </View>
        )
      )}

      {isUnclaimed && (
        <View className="bg-amber-50 border border-amber-200 rounded-xl p-3 mt-4">
          <View className="flex-row items-center">
            <FontAwesome name="exclamation-triangle" size={12} color="#b45309" />
            <Text className="font-ibm-bold text-xs text-amber-800 ml-2 flex-1">เลยกำหนดรับของวันนี้แล้ว</Text>
          </View>
          <Text className="font-ibm text-[11px] text-amber-800 mt-1.5 leading-4">
            คุณยังรับสินค้าได้ในวันเปิดทำการถัดไป (ไม่รับประกันความสดใหม่) หากมีข้อสงสัยกรุณาติดต่อเจ้าหน้าที่
          </Text>
          {pickup.postponed_count > 0 && (
            <Text className="font-ibm text-[11px] text-amber-700 mt-1">เลื่อนวันรับแล้ว {pickup.postponed_count} ครั้ง</Text>
          )}
        </View>
      )}
    </View>
  );
}

interface OrderDetail {
  id: string;
  order_no: string;
  total_amount: string;
  status: string;
  delivery_method: 'home' | 'school' | null;
  shipping_address: string | null;
  cancel_reason: string | null;
  created_at: string;
  tracking_number: string | null;
  carrier: string | null;
  payment_id: number | null;
  return_status: ReturnStatus | null;
  completed_at: string | null;
  handed_over_at: string | null;
  items: { id: number; product_name: string; qty: number }[];
}

export default function OrderTrackScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isConfirming, setIsConfirming] = useState(false);
  const [returnModalVisible, setReturnModalVisible] = useState(false);
  const [pickup, setPickup] = useState<OrderPickup | null>(null);
  const [pickupFailed, setPickupFailed] = useState(false);
  const [isArriving, setIsArriving] = useState(false);
  const [autoCloseDays, setAutoCloseDays] = useState(DEFAULT_SCHOOL_AUTO_CLOSE_DAYS);
  const progress = useRef(new Animated.Value(0.08)).current;
  const [progressPct, setProgressPct] = useState(8);

  const layout = useMemo(() => buildMapLayout(), []);

  const { ready } = useRequireAuth();

  const fetchPickup = useCallback(async (orderId: string) => {
    try {
      setPickup(await getOrderPickup(Number(orderId)));
      setPickupFailed(false);
    } catch {
      setPickup(null);
      setPickupFailed(true);
    }
  }, []);

  const fetchOrder = useCallback(async () => {
    if (!ready) return;
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_no, total_amount, status, delivery_method, shipping_address, cancel_reason, created_at, tracking_number, carrier, payment_id, return_status, completed_at, handed_over_at, order_items(*)')
        .eq('id', id)
        .maybeSingle();
      if (!error && data) {
        setOrder({ ...(data as any), items: (data as any).order_items || [] });
        if ((data as any).delivery_method === 'school') await fetchPickup(String(id));
      }
    } catch (error) {
      console.error('ดึงข้อมูลคำสั่งซื้อล้มเหลว:', error);
    } finally {
      setIsLoading(false);
    }
  }, [id, ready, fetchPickup]);

  useFocusEffect(
    useCallback(() => {
      fetchOrder();
    }, [fetchOrder])
  );

  // วันปิดยอดอัตโนมัติของรับที่โรงเรียน: จาก get_public_settings (fallback 3 วัน)
  React.useEffect(() => {
    let active = true;
    getPublicSettings()
      .then((s) => {
        const days = s?.fulfillment?.school_auto_close_days;
        if (active && typeof days === 'number' && days > 0) setAutoCloseDays(days);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Review entry point: only for completed orders, re-checked whenever the screen regains focus
  // (the buyer may have just written a review on /review/[orderId]).
  const [reviewInfo, setReviewInfo] = useState<{ total: number; reviewed: number } | null>(null);
  const [reviewsEnabled, setReviewsEnabled] = useState(true);
  const orderId = Number(id) > 0 ? Number(id) : null;
  const orderStatus = order?.status ?? null;
  useFocusEffect(
    useCallback(() => {
      if (orderId === null || orderStatus !== 'completed') {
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
          rows.length > 0 ? { total: rows.length, reviewed: rows.filter((r) => r.review !== null).length } : null
        );
      });
      return () => {
        active = false;
      };
    }, [orderId, orderStatus])
  );

  const runConfirm = async () => {
    if (!order) return;
    setIsConfirming(true);
    try {
      try {
        await callRpc('buyer_confirm_received', { p_order_id: Number(order.id) });
      } catch {
        await supabase.from('orders').update({ status: 'completed' }).eq('id', Number(order.id));
      }
      await fetchOrder();
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsConfirming(false);
    }
  };

  const runMarkArrived = async () => {
    if (!order) return;
    setIsArriving(true);
    try {
      await markOrderArrived(Number(order.id));
      await fetchPickup(order.id);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsArriving(false);
    }
  };

  const confirmReceived = () => {
    const schoolPickup = order?.delivery_method === 'school';
    Alert.alert(
      'ยืนยันการรับสินค้า',
      schoolPickup
        ? 'ยืนยันว่าคุณได้รับสินค้าที่โรงเรียนเรียบร้อยแล้ว'
        : 'ยืนยันว่าได้รับสินค้าแล้ว ระบบจะโอนเงินให้ร้านค้าทันที',
      [
        { text: 'ยกเลิก', style: 'cancel' },
        { text: 'ยืนยัน', onPress: runConfirm },
      ]
    );
  };

  React.useEffect(() => {
    if (!order) return;
    const listenerId = progress.addListener(({ value }) => setProgressPct(Math.round(value * 100)));

    if (order.status === 'completed') {
      Animated.timing(progress, { toValue: 1, duration: 600, useNativeDriver: false }).start();
    } else if (order.status === 'shipped') {
      Animated.timing(progress, { toValue: 0.88, duration: 9000, useNativeDriver: false }).start();
    } else {
      progress.setValue(0.03);
    }
    return () => progress.removeListener(listenerId);
  }, [order?.status]);

  const markerLeft = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [layout.startLocal.x, layout.endLocal.x],
  });
  const markerTop = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [layout.startLocal.y, layout.endLocal.y],
  });

  const dx = layout.endLocal.x - layout.startLocal.x;
  const dy = layout.endLocal.y - layout.startLocal.y;
  const lineLength = Math.sqrt(dx * dx + dy * dy);
  const lineAngle = (Math.atan2(dy, dx) * 180) / Math.PI;

  const isSchool = order?.delivery_method === 'school';
  // handed_over_at: จาก get_order_pickup ก่อน; ถ้าไม่มี (backend เก่า) ใช้ค่าจากแถว orders ของผู้ซื้อ
  const handedOverAt = pickup?.handed_over_at ?? order?.handed_over_at ?? null;
  const awaitingHandover = !!order && isAwaitingHandover(order, handedOverAt);
  const steps = isSchool ? SCHOOL_STEPS : HOME_STEPS;
  const stepOf = isSchool ? SCHOOL_STEP_OF : HOME_STEP_OF;
  const currentIndex =
    order?.status === 'completed'
      ? steps.length
      : isSchool && !awaitingHandover && (order?.status === 'ready_for_pickup' || order?.status === 'unclaimed')
        ? 5
        : stepOf[order?.status ?? ''] ?? -1;
  const canConfirm =
    !!order && BUYER_CAN_CONFIRM.includes(order.status as OrderStatus) && order.return_status !== 'open' && !awaitingHandover;
  const canReturn = !!order && canRequestReturn(order);
  const returnBadge = order?.return_status ? RETURN_BADGE_COLOR[order.return_status] : null;

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">ติดตามการจัดส่ง</Text>
      </View>

      {isLoading || !order ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {isSchool ? (
            <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 p-4 flex-row items-start">
              <View className="w-9 h-9 rounded-full bg-[#eef4ea] items-center justify-center">
                <FontAwesome name="graduation-cap" size={15} color="#365c2c" />
              </View>
              <Text className="font-ibm-bold text-xs text-slate-800 ml-3 flex-1 leading-5">
                {pickup
                  ? `จุดรับสินค้า: ${pickup.location} · ${formatTimeThai(pickup.pickup_start_time)}–${formatTimeThai(pickup.pickup_deadline_time)}`
                  : 'จุดรับสินค้า: โรงเรียนชลประทานวิทยา (ประตู 7)'}
              </Text>
            </View>
          ) : (
            <View
              style={{
                width: layout.mosaicWidth * layout.scale,
                height: layout.mosaicHeight * layout.scale,
                alignSelf: 'center',
                marginTop: 16,
                borderRadius: 16,
                overflow: 'hidden',
                backgroundColor: '#e2e8f0',
              }}
            >
              <View
                style={{
                  width: layout.mosaicWidth,
                  height: layout.mosaicHeight,
                  transform: [{ scale: layout.scale }],
                  transformOrigin: 'top left' as any,
                }}
              >
                {layout.tiles.map((t) => (
                  <Image
                    key={`${t.x}-${t.y}`}
                    source={{ uri: `https://basemaps.cartocdn.com/rastertiles/voyager/${ZOOM}/${t.x}/${t.y}.png` }}
                    style={{ position: 'absolute', left: t.left, top: t.top, width: TILE_SIZE, height: TILE_SIZE }}
                  />
                ))}

                <View
                  style={{
                    position: 'absolute',
                    left: (layout.startLocal.x + layout.endLocal.x) / 2 - lineLength / 2,
                    top: (layout.startLocal.y + layout.endLocal.y) / 2 - 1,
                    width: lineLength,
                    height: 2,
                    backgroundColor: '#5b8c4d',
                    opacity: 0.6,
                    borderRadius: 2,
                    transform: [{ rotate: `${lineAngle}deg` }],
                  }}
                />

                <View style={{ position: 'absolute', left: layout.startLocal.x - 12, top: layout.startLocal.y - 24 }}>
                  <FontAwesome name="map-marker" size={26} color="#365c2c" />
                </View>
                <View style={{ position: 'absolute', left: layout.endLocal.x - 12, top: layout.endLocal.y - 24 }}>
                  <FontAwesome name="flag-checkered" size={22} color="#d97706" />
                </View>

                <Animated.View
                  style={{
                    position: 'absolute',
                    left: markerLeft,
                    top: markerTop,
                    transform: [{ translateX: -14 }, { translateY: -14 }],
                    width: 28,
                    height: 28,
                    borderRadius: 14,
                    backgroundColor: '#5b8c4d',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <FontAwesome name="motorcycle" size={14} color="#ffffff" />
                </Animated.View>
              </View>
            </View>
          )}

          {isSchool && (
            <SchoolPickupCard
              status={order.status}
              pickup={pickup ? { ...pickup, handed_over_at: handedOverAt } : null}
              failed={pickupFailed}
              isArriving={isArriving}
              onArrive={runMarkArrived}
              onRetry={() => fetchPickup(String(order.id))}
            />
          )}

          <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 p-4">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-sm text-slate-800">{order.order_no}</Text>
              <View className="bg-[#eef4ea] rounded-full px-3 py-1">
                <Text className="font-ibm-bold text-[11px] text-[#365c2c]">{STATUS_LABEL[order.status] || order.status}</Text>
              </View>
            </View>

            {!isSchool && (
              <>
                <View className="flex-row items-start mb-2">
                  <FontAwesome name="map-marker" size={14} color="#365c2c" style={{ marginTop: 2, width: 18 }} />
                  <Text className="font-ibm text-xs text-slate-600 ml-1 flex-1">{START.label}</Text>
                </View>
                <View className="flex-row items-start mb-4">
                  <FontAwesome name="flag-checkered" size={14} color="#d97706" style={{ marginTop: 2, width: 18 }} />
                  <Text className="font-ibm text-xs text-slate-600 ml-1 flex-1">{order.shipping_address || 'ที่อยู่จัดส่ง'}</Text>
                </View>

                <View className="bg-[#f1f5f2] rounded-full h-2 overflow-hidden">
                  <Animated.View
                    style={{
                      height: '100%',
                      borderRadius: 999,
                      backgroundColor: '#5b8c4d',
                      width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                    }}
                  />
                </View>
                <Text className="font-ibm text-[11px] text-slate-400 mt-1.5">{progressPct}% ของเส้นทาง</Text>
              </>
            )}

            {order.tracking_number && (
              <TouchableOpacity
                disabled={!trackingUrl(order.carrier, order.tracking_number)}
                onPress={() => {
                  const url = trackingUrl(order.carrier, order.tracking_number!);
                  if (url) Linking.openURL(url);
                }}
                className="flex-row items-center justify-between bg-[#f5f3ff] rounded-xl px-3 py-2.5 mt-3"
              >
                <View className="flex-row items-center">
                  <FontAwesome name="truck" size={13} color="#7c3aed" />
                  <Text className="font-ibm-bold text-xs text-[#7c3aed] ml-2">
                    {CARRIER_LABEL[order.carrier || ''] || order.carrier} · {order.tracking_number}
                  </Text>
                </View>
                {trackingUrl(order.carrier, order.tracking_number) && (
                  <Text className="font-ibm-bold text-[11px] text-[#7c3aed]">ติดตามพัสดุ ›</Text>
                )}
              </TouchableOpacity>
            )}

            <View className="border-t border-slate-100 mt-4 pt-3">
              {order.items.map((item) => (
                <View key={item.id} className="flex-row justify-between mb-1">
                  <Text className="font-ibm text-xs text-slate-600 flex-1" numberOfLines={1}>{item.product_name}</Text>
                  <Text className="font-ibm text-xs text-slate-400 ml-2">x{item.qty}</Text>
                </View>
              ))}
              <View className="flex-row justify-between mt-2">
                <Text className="font-ibm-bold text-xs text-slate-700">ยอดชำระ</Text>
                <Text className="font-ibm-bold text-xs text-[#5b8c4d]">฿{Number(order.total_amount).toLocaleString()}</Text>
              </View>
            </View>
          </View>

          {order.delivery_method === 'home' && order.tracking_number ? (
            <ShipmentTracking
              orderId={Number(order.id)}
              carrier={order.carrier}
              trackingNumber={order.tracking_number}
            />
          ) : null}

          {order.status === 'cancelled' ? (
            <View className="mx-4 mt-4 bg-red-50 border border-red-200 rounded-xl p-4 flex-row items-center">
              <FontAwesome name="times-circle" size={16} color="#dc2626" />
              <View className="ml-2.5 flex-1">
                <Text className="font-ibm-bold text-xs text-red-600">คำสั่งซื้อนี้ถูกยกเลิก</Text>
                {order.cancel_reason && (
                  <Text className="font-ibm text-[11px] text-red-500 mt-0.5">{order.cancel_reason}</Text>
                )}
              </View>
            </View>
          ) : (
            <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 p-4">
              <Text className="font-ibm-bold text-sm text-slate-800 mb-4">ขั้นตอนคำสั่งซื้อ</Text>
              <OrderTimeline steps={steps} currentIndex={currentIndex} />
            </View>
          )}

          {returnBadge && order.return_status && (
            <View
              className="mx-4 mt-4 flex-row items-center rounded-xl px-4 py-3"
              style={{ backgroundColor: returnBadge.bg }}
            >
              <FontAwesome name="undo" size={13} color={returnBadge.color} />
              <Text className="font-ibm-bold text-xs ml-2 flex-1" style={{ color: returnBadge.color }}>
                {RETURN_STATUS_LABEL[order.return_status]}
              </Text>
            </View>
          )}

          {order.status === 'pending_payment' && order.payment_id != null && (
            <TouchableOpacity
              onPress={() => router.push(`/payment/${order.payment_id}` as any)}
              className="mx-4 mt-4 bg-[#5b8c4d] py-3.5 rounded-xl items-center flex-row justify-center"
            >
              <FontAwesome name="qrcode" size={14} color="#fff" />
              <Text className="font-ibm-bold text-white text-sm ml-2">ชำระเงิน</Text>
            </TouchableOpacity>
          )}

          {awaitingHandover && (
            <View className="mx-4 mt-4 bg-amber-50 border border-amber-200 rounded-xl p-3 flex-row items-center">
              <FontAwesome name="clock-o" size={13} color="#b45309" />
              <Text className="font-ibm-bold text-xs text-amber-800 ml-2 flex-1">รอเจ้าหน้าที่ส่งมอบสินค้า</Text>
            </View>
          )}

          {canConfirm && (
            <View className="mx-4 mt-4">
              <TouchableOpacity
                onPress={confirmReceived}
                disabled={isConfirming}
                className="bg-[#5b8c4d] py-3.5 rounded-xl items-center flex-row justify-center"
              >
                {isConfirming ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <FontAwesome name="check" size={13} color="#fff" />
                    <Text className="font-ibm-bold text-white text-sm ml-2">ได้รับสินค้าแล้ว</Text>
                  </>
                )}
              </TouchableOpacity>
              <Text className="font-ibm text-[10px] text-slate-400 text-center mt-2">
                {autoCloseNote(order.status, autoCloseDays)}
              </Text>
            </View>
          )}

          {reviewInfo && reviewsEnabled ? (
            <TouchableOpacity
              onPress={() => router.push(`/review/${orderId}` as any)}
              accessibilityRole="button"
              className="mx-4 mt-3 bg-white border border-amber-400 py-3.5 rounded-xl items-center flex-row justify-center"
            >
              <FontAwesome name="star" size={13} color="#d97706" />
              <Text className="font-ibm-bold text-sm text-amber-600 ml-2">
                {reviewInfo.reviewed > 0 ? 'ดู/แก้ไขรีวิว' : 'รีวิวสินค้า'}
              </Text>
            </TouchableOpacity>
          ) : null}

          {canReturn && (
            <TouchableOpacity
              onPress={() => setReturnModalVisible(true)}
              className="mx-4 mt-3 flex-row items-center justify-center border border-slate-300 bg-white rounded-xl py-3"
            >
              <FontAwesome name="undo" size={13} color="#475569" />
              <Text className="font-ibm-bold text-xs text-slate-600 ml-2">ขอคืนสินค้า</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      )}

      <ReturnRequestModal
        visible={returnModalVisible}
        orderId={order?.id ?? null}
        orderNo={order?.order_no ?? ''}
        onClose={() => setReturnModalVisible(false)}
        onSubmitted={fetchOrder}
      />
    </View>
  );
}
