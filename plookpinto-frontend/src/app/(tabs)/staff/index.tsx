import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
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
import { formatDateTime } from '../../../lib/format';
import { CARRIER_LABEL, ORDER_STATUS_COLOR, ORDER_STATUS_LABEL, type OrderStatus } from '../../../lib/shipping';
import { supabase } from '../../../lib/supabase';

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
  const router = useRouter();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [userId, setUserId] = useState('');
  const [orders, setOrders] = useState<PickupOrder[]>([]);
  const [activeTab, setActiveTab] = useState<TabId>('incoming');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [rejectTarget, setRejectTarget] = useState<PickupOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const fetchOrders = useCallback(async () => {
    try {
      const level = await SecureStore.getItemAsync('userLevel');
      const id = await SecureStore.getItemAsync('userId');
      if (!id || (level !== 'staff' && level !== 'admin')) {
        setAllowed(false);
        return;
      }
      setAllowed(true);
      setUserId(id);
      const { data, error } = await supabase.rpc('get_pickup_orders', { p_staff_user_id: Number(id) });
      if (error) throw new Error(error.message);
      if (Array.isArray(data)) setOrders(data as PickupOrder[]);
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ดึงรายการไม่สำเร็จ');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchOrders();
    }, [fetchOrders])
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
              const { error } = await supabase.rpc('staff_receive_order', {
                p_order_id: order.id,
                p_staff_user_id: Number(userId),
              });
              if (error) throw new Error(error.message);
              await fetchOrders();
            } catch (error) {
              Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'รับสินค้าไม่สำเร็จ');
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
      const { error } = await supabase.rpc('staff_reject_order', {
        p_order_id: target.id,
        p_staff_user_id: Number(userId),
        p_reason: reason,
      });
      if (error) throw new Error(error.message);
      setRejectTarget(null);
      await fetchOrders();
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ปฏิเสธสินค้าไม่สำเร็จ');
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
    <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
      <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
        <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
      </TouchableOpacity>
      <View className="absolute left-0 right-0 top-14 items-center -z-10">
        <Text className="text-lg font-ibm-bold text-slate-800">จุดรับสินค้า (โรงเรียน)</Text>
      </View>
      <View className="w-10" />
    </View>
  );

  if (allowed === false) {
    return (
      <View className="flex-1 bg-[#f8f9fa]">
        {header}
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="lock" size={32} color="#94a3b8" />
          <Text className="font-ibm-bold text-base text-slate-600 mt-4">ไม่มีสิทธิ์เข้าถึง</Text>
          <Text className="font-ibm text-xs text-slate-400 mt-1 text-center">หน้านี้สำหรับเจ้าหน้าที่จุดรับสินค้าเท่านั้น</Text>
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      {header}

      <View className="px-4 pt-3 pb-2 bg-white">
        <View className="flex-row items-center bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5">
          <FontAwesome name="search" size={14} color="#94a3b8" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="ค้นหาเลขคำสั่งซื้อ / ชื่อผู้ซื้อ / เบอร์โทร"
            placeholderTextColor="#cbd5e1"
            className="flex-1 ml-2.5 font-ibm text-sm text-slate-800"
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')} className="p-1">
              <FontAwesome name="times-circle" size={15} color="#cbd5e1" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View className="flex-row bg-white border-b border-slate-200" style={{ flexGrow: 0, flexShrink: 0 }}>
        {TABS.map((tab) => {
          const count = tabOrders(tab.id).length;
          return (
            <TouchableOpacity
              key={tab.id}
              onPress={() => setActiveTab(tab.id)}
              className={`flex-1 items-center py-3 border-b-2 ${activeTab === tab.id ? 'border-[#5b8c4d]' : 'border-transparent'}`}
            >
              <Text className={`text-xs font-ibm-bold ${activeTab === tab.id ? 'text-[#5b8c4d]' : 'text-slate-500'}`}>
                {tab.title}{count > 0 ? ` (${count})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {filtered.length === 0 ? (
            <View className="items-center justify-center py-20">
              <FontAwesome name="inbox" size={28} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2">ไม่มีรายการในหมวดนี้</Text>
            </View>
          ) : (
            filtered.map((order) => {
              const style = ORDER_STATUS_COLOR[order.status];
              const busy = busyId === order.id;
              const canReceive = order.status === 'preparing' || order.status === 'to_school';
              return (
                <View key={order.id} className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
                  <View className="flex-row items-center justify-between mb-2">
                    <Text className="font-ibm-bold text-base text-slate-800">{order.order_no}</Text>
                    <View style={{ backgroundColor: style.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                      <Text className="font-ibm-bold" style={{ color: style.color, fontSize: 10 }}>
                        {ORDER_STATUS_LABEL[order.status]}
                      </Text>
                    </View>
                  </View>

                  <Text className="font-ibm-bold text-sm text-slate-700">
                    ผู้ซื้อ: {order.buyer_name || '-'}
                  </Text>
                  {order.buyer_phone && (
                    <Text className="font-ibm text-sm text-slate-600 mt-0.5">โทร {order.buyer_phone}</Text>
                  )}
                  <Text className="font-ibm text-xs text-slate-500 mt-1">
                    ร้าน: {order.shop_name || order.seller_username || '-'}
                    {order.shop_name && order.seller_username ? ` (@${order.seller_username})` : ''}
                  </Text>
                  <Text className="font-ibm text-[11px] text-slate-400 mt-0.5">{formatDateTime(order.created_at)}</Text>

                  <View className="bg-slate-50 rounded-xl p-3 mt-3">
                    <Text className="font-ibm-bold text-xs text-slate-500 mb-1.5">รายการสินค้าที่ต้องตรวจ</Text>
                    {(order.items || []).map((item) => (
                      <View key={item.id} className="flex-row items-start py-1">
                        <Text className="font-ibm-bold text-base text-[#5b8c4d]" style={{ minWidth: 44 }}>x{item.qty}</Text>
                        <Text className="font-ibm-bold text-base text-slate-800 flex-1">{item.product_name}</Text>
                      </View>
                    ))}
                  </View>

                  {order.tracking_number && (
                    <View className="flex-row items-center bg-[#f5f3ff] rounded-xl px-3 py-2 mt-2">
                      <FontAwesome name="truck" size={12} color="#7c3aed" />
                      <Text className="font-ibm-bold text-xs text-[#7c3aed] ml-2">
                        {CARRIER_LABEL[order.carrier || ''] || order.carrier || 'พัสดุ'} · {order.tracking_number}
                      </Text>
                    </View>
                  )}

                  {canReceive && (
                    <>
                      <TouchableOpacity
                        onPress={() => receiveOrder(order)}
                        disabled={busy}
                        className="bg-[#5b8c4d] py-3 rounded-xl items-center flex-row justify-center mt-3"
                      >
                        {busy ? <ActivityIndicator size="small" color="#fff" /> : (
                          <>
                            <FontAwesome name="check" size={13} color="white" />
                            <Text className="font-ibm-bold text-sm text-white ml-2">ตรวจแล้วถูกต้อง รับเข้าจุดรับ</Text>
                          </>
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => openReject(order)}
                        disabled={busy}
                        className="bg-red-50 border border-red-100 py-3 rounded-xl items-center flex-row justify-center mt-2"
                      >
                        <FontAwesome name="times" size={13} color="#ef4444" />
                        <Text className="font-ibm-bold text-sm text-red-500 ml-2">สินค้าไม่ถูกต้อง / ปฏิเสธ</Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      <Modal visible={!!rejectTarget} animationType="slide" transparent onRequestClose={() => setRejectTarget(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-base text-slate-800">ปฏิเสธสินค้า {rejectTarget?.order_no}</Text>
              <TouchableOpacity onPress={() => setRejectTarget(null)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <Text className="font-ibm text-xs text-slate-500 mb-3">
              เมื่อปฏิเสธ คำสั่งซื้อจะถูกยกเลิกและระบบจะคืนเงินให้ผู้ซื้อเต็มจำนวน (เงินยังไม่ถูกโอนให้ผู้ขาย)
            </Text>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เหตุผล (จำเป็น)</Text>
            <TextInput
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder="เช่น สินค้าไม่ตรงกับคำสั่งซื้อ, สินค้าชำรุด"
              placeholderTextColor="#94a3b8"
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-5"
              style={{ minHeight: 90 }}
            />
            <TouchableOpacity
              onPress={submitReject}
              disabled={busyId !== null}
              className={`py-4 rounded-xl items-center ${busyId !== null ? 'bg-slate-300' : 'bg-red-500'}`}
            >
              {busyId !== null ? <ActivityIndicator color="white" /> : (
                <Text className="font-ibm-bold text-sm text-white">ยืนยันปฏิเสธและคืนเงินผู้ซื้อ</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
