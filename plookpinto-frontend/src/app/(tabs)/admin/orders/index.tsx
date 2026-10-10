import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { adminCancelOrder, adminCompleteOrder, upsertShipment } from '../../../../lib/api/admin';
import { listEnabledCarriers } from '../../../../lib/api/seller';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { supabase } from '../../../../lib/supabase';
import type { OrderStatus, PublicCarrier } from '../../../../types/api';

interface Order {
  id: number;
  order_no: string;
  total_amount: string;
  status: OrderStatus;
  created_at: string;
  buyer_name: string;
  item_count: string;
}

const STATUS_MAP: Record<OrderStatus, { label: string; color: string; bg: string }> = {
  awaiting_payment: { label: 'รอชำระเงิน', color: '#64748b', bg: '#f1f5f9' },
  paid: { label: 'รอจัดส่ง', color: '#2563eb', bg: '#eff6ff' },
  shipped: { label: 'กำลังจัดส่ง', color: '#d97706', bg: '#fffbeb' },
  completed: { label: 'สำเร็จ', color: '#059669', bg: '#ecfdf5' },
  cancelled: { label: 'ยกเลิก', color: '#dc2626', bg: '#fef2f2' },
  refunded: { label: 'คืนเงินแล้ว', color: '#9333ea', bg: '#faf5ff' },
};

export default function AdminOrdersScreen() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [loadError, setLoadError] = useState(false);
  const submitRef = useRef(false);

  const [carriers, setCarriers] = useState<PublicCarrier[]>([]);
  const [carriersError, setCarriersError] = useState(false);

  const [trackingModalVisible, setTrackingModalVisible] = useState(false);
  const [trackingTarget, setTrackingTarget] = useState<Order | null>(null);
  const [trackingCarrier, setTrackingCarrier] = useState('');
  const [trackingNo, setTrackingNo] = useState('');

  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const fetchOrders = useCallback(async () => {
    setLoadError(false);
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_no, total_amount, status, created_at, users(username, first_name, last_name), order_items(id)')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error || !Array.isArray(data)) {
        setOrders([]);
        setLoadError(true);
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
          };
        })
      );
    } catch {
      setOrders([]);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, []);

  const fetchCarriers = useCallback(async () => {
    setCarriersError(false);
    try {
      setCarriers(await listEnabledCarriers());
    } catch {
      setCarriers([]);
      setCarriersError(true);
    }
  }, []);

  useEffect(() => {
    fetchOrders();
    fetchCarriers();
  }, [fetchOrders, fetchCarriers]);

  const openTrackingModal = (order: Order) => {
    setTrackingTarget(order);
    setTrackingCarrier(carriers[0]?.code ?? '');
    setTrackingNo('');
    setTrackingModalVisible(true);
  };

  const confirmTracking = async () => {
    if (!trackingTarget || submitRef.current) return;
    if (!trackingCarrier) {
      Alert.alert('ข้อผิดพลาด', 'ยังไม่มีผู้ให้บริการขนส่งที่เปิดใช้งาน กรุณาเปิดใช้งานที่หน้า "ตั้งค่าขนส่ง"');
      return;
    }
    if (!trackingNo.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกหมายเลขพัสดุ');
      return;
    }
    submitRef.current = true;
    setBusyId(trackingTarget.id);
    try {
      const { order_status } = await upsertShipment({
        p_order_id: trackingTarget.id,
        p_carrier_code: trackingCarrier,
        p_tracking_no: trackingNo.trim(),
        p_shop_id: null,
      });
      setOrders((prev) => prev.map((o) => (o.id === trackingTarget.id ? { ...o, status: order_status } : o)));
      setTrackingModalVisible(false);
      Alert.alert('สำเร็จ', 'บันทึกหมายเลขพัสดุเรียบร้อยแล้ว');
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      submitRef.current = false;
      setBusyId(null);
    }
  };

  const handleComplete = (order: Order) => {
    Alert.alert('ยืนยันคำสั่งซื้อสำเร็จ', `ยืนยันว่าคำสั่งซื้อ ${order.order_no} จัดส่งสำเร็จแล้วใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ยืนยัน',
        onPress: async () => {
          if (submitRef.current) return;
          submitRef.current = true;
          setBusyId(order.id);
          try {
            const { status } = await adminCompleteOrder({ p_order_id: order.id });
            setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status } : o)));
          } catch (err) {
            Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
          } finally {
            submitRef.current = false;
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const openCancelModal = (order: Order) => {
    setCancelTarget(order);
    setCancelReason('');
    setCancelModalVisible(true);
  };

  const confirmCancel = async () => {
    if (!cancelTarget || submitRef.current) return;
    if (!cancelReason.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณาระบุเหตุผลการยกเลิก');
      return;
    }
    submitRef.current = true;
    setBusyId(cancelTarget.id);
    try {
      const { status, refunded_amount } = await adminCancelOrder({
        p_order_id: cancelTarget.id,
        p_reason: cancelReason.trim(),
        p_restock: true,
      });
      setOrders((prev) => prev.map((o) => (o.id === cancelTarget.id ? { ...o, status } : o)));
      setCancelModalVisible(false);
      if (refunded_amount > 0) {
        Alert.alert('สำเร็จ', `ยกเลิกคำสั่งซื้อแล้ว และคืนเงินเข้ากระเป๋าผู้ซื้อ ฿${refunded_amount.toLocaleString()}`);
      } else {
        Alert.alert('สำเร็จ', 'ยกเลิกคำสั่งซื้อเรียบร้อยแล้ว');
      }
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      submitRef.current = false;
      setBusyId(null);
    }
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center">
        <ActivityIndicator size="large" color="#5b8c4d" />
      </View>
    );
  }

  if (loadError) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center px-8">
        <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
        <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดคำสั่งซื้อไม่สำเร็จ</Text>
        <TouchableOpacity
          onPress={() => {
            setIsFetching(true);
            fetchOrders();
          }}
          className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5"
        >
          <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
        </TouchableOpacity>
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
        {orders.length === 0 ? (
          <View className="items-center justify-center py-24">
            <FontAwesome name="shopping-cart" size={28} color="#94a3b8" />
            <Text className="font-ibm-bold text-base text-slate-600 mt-4">ยังไม่มีคำสั่งซื้อ</Text>
          </View>
        ) : (
          orders.map((order) => {
            const style = STATUS_MAP[order.status];
            const busy = busyId === order.id;
            const canEnterTracking = order.status === 'paid' || order.status === 'shipped';
            const canComplete = order.status === 'shipped';
            const canCancel = order.status === 'awaiting_payment' || order.status === 'paid' || order.status === 'shipped';
            return (
              <View key={order.id} className="bg-white rounded-xl border border-slate-200 mb-3 p-3.5">
                <View className="flex-row items-center justify-between mb-1.5">
                  <Text className="font-ibm-bold text-sm text-slate-800">{order.order_no}</Text>
                  <View style={{ backgroundColor: style.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                    <Text className="font-ibm-bold" style={{ color: style.color, fontSize: 10 }}>{style.label}</Text>
                  </View>
                </View>
                <Text className="font-ibm text-xs text-slate-500">ผู้ซื้อ: {order.buyer_name}</Text>
                <Text className="font-ibm text-xs text-slate-400 mt-0.5">{order.item_count} รายการ · {order.created_at}</Text>
                <Text className="font-ibm-bold text-sm text-[#5b8c4d] mt-1.5">฿{Number(order.total_amount).toLocaleString()}</Text>

                {(canEnterTracking || canComplete || canCancel) && (
                  <View className="flex-row flex-wrap mt-3" style={{ gap: 8 }}>
                    {canEnterTracking && (
                      <TouchableOpacity
                        onPress={() => openTrackingModal(order)}
                        disabled={busy}
                        className="flex-1 bg-blue-50 border border-blue-100 py-2.5 rounded-xl items-center justify-center flex-row"
                      >
                        <FontAwesome name="truck" size={12} color="#2563eb" />
                        <Text className="font-ibm-bold text-xs text-blue-600 ml-2">กรอกเลขพัสดุ</Text>
                      </TouchableOpacity>
                    )}
                    {canComplete && (
                      <TouchableOpacity
                        onPress={() => handleComplete(order)}
                        disabled={busy}
                        className="flex-1 bg-emerald-500 py-2.5 rounded-xl items-center flex-row justify-center"
                      >
                        {busy ? <ActivityIndicator size="small" color="#fff" /> : (
                          <Text className="font-ibm-bold text-xs text-white">ทำเครื่องหมายว่าสำเร็จ</Text>
                        )}
                      </TouchableOpacity>
                    )}
                    {canCancel && (
                      <TouchableOpacity
                        onPress={() => openCancelModal(order)}
                        disabled={busy}
                        className="bg-red-50 border border-red-100 py-2.5 px-4 rounded-xl items-center justify-center"
                      >
                        <Text className="font-ibm-bold text-xs text-red-500">ยกเลิก</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={trackingModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">
                กรอกเลขพัสดุ{trackingTarget ? `: ${trackingTarget.order_no}` : ''}
              </Text>
              <TouchableOpacity onPress={() => setTrackingModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ผู้ให้บริการขนส่ง</Text>
            <View className="flex-row mb-4" style={{ gap: 8 }}>
              {carriers.length === 0 ? (
                <Text className="font-ibm text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl p-3 mb-4">
                  {carriersError ? 'โหลดรายชื่อผู้ให้บริการขนส่งไม่สำเร็จ' : 'ยังไม่มีผู้ให้บริการขนส่งที่เปิดใช้งาน'}
                </Text>
              ) : (
                carriers.map((c) => (
                  <TouchableOpacity
                    key={c.code}
                    onPress={() => setTrackingCarrier(c.code)}
                    className={`flex-1 py-3 rounded-xl border items-center ${
                      trackingCarrier === c.code ? 'bg-emerald-50 border-emerald-400' : 'border-slate-200'
                    }`}
                  >
                    <Text className={`font-ibm-bold text-xs ${trackingCarrier === c.code ? 'text-emerald-600' : 'text-slate-500'}`}>
                      {c.name_th}
                    </Text>
                  </TouchableOpacity>
                ))
              )}
            </View>

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หมายเลขพัสดุ</Text>
            <TextInput
              value={trackingNo}
              onChangeText={setTrackingNo}
              placeholder="เช่น EX123456789TH"
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-6"
            />

            <TouchableOpacity onPress={confirmTracking} className="bg-[#6b9649] py-4 rounded-xl items-center">
              <Text className="font-ibm-bold text-sm text-white">บันทึกหมายเลขพัสดุ</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={cancelModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">
                ยกเลิกคำสั่งซื้อ{cancelTarget ? `: ${cancelTarget.order_no}` : ''}
              </Text>
              <TouchableOpacity onPress={() => setCancelModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <Text className="font-ibm text-[10px] text-amber-600 bg-amber-50 border border-amber-100 rounded-xl p-3 mb-4">
              หากคำสั่งซื้อนี้ชำระเงินแล้ว ระบบจะคืนเงินเข้ากระเป๋าผู้ซื้อให้อัตโนมัติและคืนสต็อกสินค้า
            </Text>

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เหตุผล</Text>
            <TextInput
              value={cancelReason}
              onChangeText={setCancelReason}
              placeholder="เช่น สินค้าหมด, ผู้ขายไม่สามารถจัดส่งได้..."
              placeholderTextColor="#94a3b8"
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-6"
              style={{ minHeight: 90 }}
            />

            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => setCancelModalVisible(false)}
                className="flex-1 border border-slate-300 py-4 rounded-xl items-center"
              >
                <Text className="font-ibm-bold text-sm text-slate-600">ไม่</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={confirmCancel} className="flex-1 bg-red-500 py-4 rounded-xl items-center">
                <Text className="font-ibm-bold text-sm text-white">ยืนยันยกเลิกคำสั่งซื้อ</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
