import { Ionicons } from '@expo/vector-icons';
import { Redirect, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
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
import { useAuth } from '../../../../context/AuthContext';
import { callRpc } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { CARRIER_LABEL, ORDER_STATUS_COLOR, ORDER_STATUS_LABEL, type OrderStatus } from '../../../../lib/shipping';

import { colors } from '../../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../../components/ui';
interface PickupOrder {
  id: number;
  order_no: string;
  status: OrderStatus;
  created_at: string;
  buyer_name: string | null;
  buyer_phone: string | null;
  seller_username: string | null;
  shop_name: string | null;
  tracking_number: string | null;
  carrier: string | null;
  items: { id: number; product_name: string; image_url?: string | null; qty: number }[] | null;
}

type TabId = 'incoming' | 'ready' | 'done';

const TABS: { id: TabId; title: string; statuses: OrderStatus[] }[] = [
  { id: 'incoming', title: 'รอของเข้า', statuses: ['preparing', 'to_school'] },
  { id: 'ready', title: 'พร้อมให้รับ', statuses: ['ready_for_pickup'] },
  { id: 'done', title: 'รับแล้ววันนี้', statuses: ['completed'] },
];

export default function StaffPickupScreen() {
  const { status: authStatus, profile } = useAuth();
  const allowed = authStatus === 'signedIn' && (profile?.level === 'staff' || profile?.level === 'admin');
  const [orders, setOrders] = useState<PickupOrder[]>([]);
  const [activeTab, setActiveTab] = useState<TabId>('incoming');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [rejectTarget, setRejectTarget] = useState<PickupOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const fetchOrders = useCallback(async () => {
    try {
      const data = await callRpc<PickupOrder[]>('get_pickup_orders');
      if (Array.isArray(data)) setOrders(data);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (allowed) fetchOrders();
    }, [allowed, fetchOrders])
  );

  const receiveOrder = (order: PickupOrder) => {
    Alert.alert(
      'รับสินค้าเข้าจุดรับ',
      `ยืนยันว่าสินค้าครบและตรงกับคำสั่งซื้อ ${order.order_no}\nเงินจะโอนให้ผู้ขายทันที`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ยืนยัน',
          onPress: async () => {
            setBusyId(order.id);
            try {
              await callRpc('staff_receive_order', { p_order_id: order.id });
              await fetchOrders();
            } catch (error) {
              Alert.alert('ผิดพลาด', toThaiMessage(error));
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  const openReject = (order: PickupOrder) => {
    setRejectTarget(order);
    setRejectReason('');
  };

  const submitReject = async () => {
    if (!rejectTarget) return;
    const reason = rejectReason.trim();
    if (!reason) {
      Alert.alert('กรุณาระบุเหตุผล', 'ต้องระบุเหตุผลที่ปฏิเสธสินค้า');
      return;
    }
    const target = rejectTarget;
    setBusyId(target.id);
    try {
      await callRpc('staff_reject_order', { p_order_id: target.id, p_reason: reason });
      setRejectTarget(null);
      await fetchOrders();
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const query = search.trim().toLowerCase();
  const matchesSearch = (o: PickupOrder) =>
    !query ||
    o.order_no?.toLowerCase().includes(query) ||
    (o.buyer_name || '').toLowerCase().includes(query) ||
    (o.buyer_phone || '').toLowerCase().includes(query);

  const tabOrders = (tab: TabId) =>
    orders.filter((o) => TABS.find((t) => t.id === tab)!.statuses.includes(o.status) && matchesSearch(o));
  const filtered = tabOrders(activeTab);

  const header = (
    <ScreenHeader tone="work" title={'รับของจากร้าน'}/>
  );

  if (authStatus === 'signedOut') {
    return <Redirect href="/login" />;
  }

  if (authStatus !== 'signedIn') {
    return (
      <View className="flex-1 bg-page">
        {header}
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      </View>
    );
  }

  if (!allowed) {
    return (
      <View className="flex-1 bg-page">
        {header}
        <View className="flex-1 items-center justify-center px-8">
          <Ionicons name="lock-closed-outline" size={32} color={colors.ink4} />
          <Text className="font-kanit-medium text-title text-ink-2 mt-4">ไม่มีสิทธิ์เข้าถึง</Text>
          <Text className="font-kanit text-small text-ink-3 mt-1 text-center">หน้านี้สำหรับเจ้าหน้าที่จุดรับสินค้าเท่านั้น</Text>
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-page">
      {header}

      <View className="px-4 pt-3 pb-2 bg-white">
        <View className="flex-row items-center bg-page border border-line rounded-card px-3 py-2.5">
          <Ionicons name="search-outline" size={14} color={colors.ink4} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="ค้นหาเลขคำสั่งซื้อ / ชื่อผู้ซื้อ / เบอร์โทร"
            placeholderTextColor={colors.ink4}
            className="flex-1 ml-2.5 font-kanit text-body text-ink"
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')} className="p-1">
              <Ionicons name="close-circle-outline" size={15} color={colors.ink4} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View className="flex-row bg-white border-b border-line" style={{ flexGrow: 0, flexShrink: 0 }}>
        {TABS.map((tab) => {
          const count = tabOrders(tab.id).length;
          return (
            <TouchableOpacity
              key={tab.id}
              onPress={() => setActiveTab(tab.id)}
              className={`flex-1 items-center py-3 border-b-2 ${activeTab === tab.id ? 'border-brand' : 'border-transparent'}`}
            >
              <Text className={`text-small font-kanit-medium ${activeTab === tab.id ? 'text-brand' : 'text-ink-3'}`}>
                {tab.title}{count > 0 ? ` (${count})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {filtered.length === 0 ? (
            <View className="items-center justify-center py-20">
              <Ionicons name="file-tray-outline" size={28} color={colors.ink4} />
              <Text className="text-small font-kanit-medium text-ink-3 mt-2">ไม่มีรายการในหมวดนี้</Text>
            </View>
          ) : (
            filtered.map((order) => {
              const style = ORDER_STATUS_COLOR[order.status];
              const busy = busyId === order.id;
              const canReceive = order.status === 'preparing' || order.status === 'to_school';
              return (
                <View key={order.id} className="bg-white rounded-card border border-line p-4 mb-3">
                  <View className="flex-row items-center justify-between mb-2">
                    <Text className="font-kanit-medium text-title text-ink">{order.order_no}</Text>
                    <View style={{ backgroundColor: style.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                      <Text className="font-kanit-medium" style={{ color: style.color, fontSize: 11 }}>
                        {ORDER_STATUS_LABEL[order.status]}
                      </Text>
                    </View>
                  </View>

                  <Text className="font-kanit-medium text-body text-ink-2">
                    ผู้ซื้อ: {order.buyer_name || '-'}
                  </Text>
                  {order.buyer_phone && (
                    <Text className="font-kanit text-body text-ink-2 mt-0.5">โทร {order.buyer_phone}</Text>
                  )}
                  <Text className="font-kanit text-small text-ink-3 mt-1">
                    ร้าน: {order.shop_name || order.seller_username || '-'}
                    {order.shop_name && order.seller_username ? ` (@${order.seller_username})` : ''}
                  </Text>
                  <Text className="font-kanit text-caption text-ink-3 mt-0.5">{formatDateTime(order.created_at)}</Text>

                  <View className="bg-page rounded-card p-3 mt-3">
                    <Text className="font-kanit-medium text-small text-ink-3 mb-1.5">รายการสินค้าที่ต้องตรวจ</Text>
                    {(order.items || []).map((item) => (
                      <View key={item.id} className="flex-row items-start py-1">
                        <Text className="font-kanit-medium text-title text-brand" style={{ minWidth: 44 }}>x{item.qty}</Text>
                        <Text className="font-kanit-medium text-title text-ink flex-1">{item.product_name}</Text>
                      </View>
                    ))}
                  </View>

                  {order.tracking_number && (
                    <View className="flex-row items-center bg-info-soft rounded-card px-3 py-2 mt-2">
                      <Ionicons name="car-outline" size={12} color={colors.info} />
                      <Text className="font-kanit-medium text-small text-info ml-2">
                        {CARRIER_LABEL[order.carrier || ''] || order.carrier || 'พัสดุ'} · {order.tracking_number}
                      </Text>
                    </View>
                  )}

                  {canReceive && (
                    <>
                      <TouchableOpacity
                        onPress={() => receiveOrder(order)}
                        disabled={busy}
                        className="bg-brand py-3 rounded-card items-center flex-row justify-center mt-3"
                      >
                        {busy ? <ActivityIndicator size="small" color={colors.card} /> : (
                          <>
                            <Ionicons name="checkmark" size={13} color="white" />
                            <Text className="font-kanit-medium text-body text-white ml-2">ตรวจแล้วถูกต้อง รับเข้าจุดรับ</Text>
                          </>
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => openReject(order)}
                        disabled={busy}
                        className="bg-sale-soft border border-red-100 py-3 rounded-card items-center flex-row justify-center mt-2"
                      >
                        <Ionicons name="close" size={13} color={colors.sale} />
                        <Text className="font-kanit-medium text-body text-sale ml-2">สินค้าไม่ถูกต้อง / ปฏิเสธ</Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              );
            })
          )}
          <DoodleFill />
        </ScrollView>
      )}

      <Modal visible={!!rejectTarget} animationType="slide" transparent onRequestClose={() => setRejectTarget(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-kanit-medium text-title text-ink">ปฏิเสธสินค้า {rejectTarget?.order_no}</Text>
              <TouchableOpacity onPress={() => setRejectTarget(null)}>
                <Ionicons name="close" size={18} color={colors.ink4} />
              </TouchableOpacity>
            </View>
            <Text className="font-kanit text-small text-ink-3 mb-3">
              เมื่อปฏิเสธ คำสั่งซื้อจะถูกยกเลิกและระบบจะคืนเงินให้ผู้ซื้อเต็มจำนวน (เงินยังไม่ถูกโอนให้ผู้ขาย)
            </Text>
            <Text className="font-kanit-medium text-small text-ink-2 mb-1.5">เหตุผล (จำเป็น)</Text>
            <TextInput
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder="เช่น สินค้าไม่ตรงกับคำสั่งซื้อ, สินค้าชำรุด"
              placeholderTextColor={colors.ink4}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              className="bg-page border border-line rounded-card px-4 py-3.5 font-kanit text-body text-ink mb-5"
              style={{ minHeight: 90 }}
            />
            <TouchableOpacity
              onPress={submitReject}
              disabled={busyId !== null}
              className={`py-4 rounded-card items-center ${busyId !== null ? 'bg-slate-300' : 'bg-sale'}`}
            >
              {busyId !== null ? <ActivityIndicator color="white" /> : (
                <Text className="font-kanit-medium text-body text-white">ยืนยันปฏิเสธและคืนเงินผู้ซื้อ</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
