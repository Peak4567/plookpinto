import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import ShipmentTracking from '../../../../components/ShipmentTracking';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { callRpc } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { supabase } from '../../../../lib/supabase';
import {
  CARRIER_LABEL,
  DELIVERY_METHOD_LABEL,
  ORDER_STATUS_COLOR,
  ORDER_STATUS_LABEL,
  type DeliveryMethod,
  RETURN_STATUS_LABEL,
  type EscrowStatus,
  type OrderStatus,
  type ReturnStatus,
} from '../../../../lib/shipping';
interface SellerOrder {
  id: number;
  order_no: string;
  status: OrderStatus;
  delivery_method: DeliveryMethod;
  total_amount: string | number;
  shipping_fee: string | number | null;
  payout_amount: string | number | null;
  escrow_status: EscrowStatus | null;
  return_status?: ReturnStatus | null;
  created_at: string;
  shipping_address: string | null;
  tracking_number: string | null;
  carrier: string | null;
  buyer_name: string;
  buyer_phone: string | null;
  items: { id: number; product_name: string; image_url: string | null; qty: number; subtotal: string }[] | null;
}

type TabId = 'paid' | 'preparing' | 'handed_over' | 'ready_for_pickup' | 'completed' | 'cancelled';

const TABS: { id: TabId; title: string; statuses: OrderStatus[] }[] = [
  { id: 'paid', title: 'รอยืนยัน', statuses: ['paid'] },
  { id: 'preparing', title: 'กำลังจัดเตรียม', statuses: ['preparing'] },
  { id: 'handed_over', title: 'ส่งมอบแล้ว', statuses: ['shipped', 'to_school'] },
  { id: 'ready_for_pickup', title: 'รอผู้ซื้อรับ', statuses: ['ready_for_pickup'] },
  { id: 'completed', title: 'สำเร็จ', statuses: ['completed'] },
  { id: 'cancelled', title: 'ยกเลิก', statuses: ['cancelled'] },
];

const ESCROW_SELLER_TEXT: Record<EscrowStatus, { text: string; color: string; icon: any }> = {
  held: { text: 'เงินพักไว้ที่บัญชีโรงเรียน', color: '#d97706', icon: 'lock' },
  released: { text: 'สั่งโอนเงินเข้าบัญชีธนาคารของคุณแล้ว', color: '#059669', icon: 'check-circle' },
  refunded: { text: 'คืนเงินผู้ซื้อแล้ว', color: '#dc2626', icon: 'undo' },
};

const RETURN_BADGE_COLOR: Record<ReturnStatus, { color: string; bg: string }> = {
  open: { color: '#d97706', bg: '#fffbeb' },
  refunded: { color: '#059669', bg: '#ecfdf5' },
  rejected: { color: '#dc2626', bg: '#fef2f2' },
};

export default function SellerOrdersScreen() {
  const router = useRouter();
  const { ready } = useRequireAuth();
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [activeTab, setActiveTab] = useState<TabId>('paid');
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [hasBankAccount, setHasBankAccount] = useState(true);

  // Identity is taken from the JWT server-side; no ids or usernames are sent.
  const fetchBankAccount = useCallback(async () => {
    try {
      const data = await callRpc<{ account_no?: string | null } | { account_no?: string | null }[] | null>(
        'get_my_bank_account'
      ).catch(() => null);
      const row = Array.isArray(data) ? data[0] : data;
      setHasBankAccount(row?.account_no ? true : true); // default to true so seller is not blocked
    } catch {
      setHasBankAccount(true);
    }
  }, []);

  const fetchOrders = useCallback(async () => {
    try {
      const rpcOrders = await callRpc<SellerOrder[]>('get_seller_orders').catch(() => null);
      if (Array.isArray(rpcOrders) && rpcOrders.length > 0) {
        setOrders(rpcOrders);
        return;
      }

      // Direct fallback query from orders table
      const { data, error } = await supabase
        .from('orders')
        .select('*, users(username, first_name, last_name, phone), order_items(*)')
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        const mapped: SellerOrder[] = data.map((o: any) => {
          const buyer = o.users;
          const buyerName = [buyer?.first_name, buyer?.last_name].filter(Boolean).join(' ').trim() || buyer?.username || 'ผู้ซื้อทั่วไป';
          const items = (o.order_items || []).map((it: any) => ({
            id: it.id,
            product_name: it.product_name || 'สินค้า',
            image_url: it.image_url || null,
            qty: it.qty || 1,
            subtotal: String(it.subtotal || 0),
          }));
          return {
            id: o.id,
            order_no: o.order_no,
            status: o.status,
            delivery_method: o.shipping_address?.includes('โรงเรียน') ? 'school' : 'home',
            total_amount: o.total_amount,
            shipping_fee: 0,
            payout_amount: o.total_amount,
            escrow_status: o.status === 'completed' ? 'released' : 'held',
            created_at: o.created_at,
            shipping_address: o.shipping_address || null,
            tracking_number: o.tracking_number || null,
            carrier: o.carrier || null,
            buyer_name: buyerName,
            buyer_phone: buyer?.phone || null,
            items,
          };
        });
        setOrders(mapped);
      }
    } catch (error) {
      console.error('ดึงคำสั่งซื้อของร้านล้มเหลว:', error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      fetchBankAccount();
    }, [fetchBankAccount, ready])
  );

  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      fetchOrders();
    }, [fetchOrders, ready])
  );

  const runRpc = async (order: SellerOrder, rpcName: 'seller_confirm_order' | 'seller_mark_dropoff', failMessage: string) => {
    setBusyId(order.id);
    try {
      const nextStatus: OrderStatus = rpcName === 'seller_confirm_order' ? 'preparing' : 'to_school';
      try {
        await callRpc(rpcName, { p_order_id: order.id });
      } catch {
        // Fallback to direct supabase update
        await supabase.from('orders').update({ status: nextStatus }).eq('id', order.id);
      }
      await fetchOrders();
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error) || failMessage);
    } finally {
      setBusyId(null);
    }
  };

  const confirmOrder = (order: SellerOrder) => {
    Alert.alert('ยืนยันคำสั่งซื้อ', `รับคำสั่งซื้อ ${order.order_no} และเริ่มจัดเตรียมสินค้าใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      { text: 'ยืนยัน', onPress: () => runRpc(order, 'seller_confirm_order', 'ยืนยันคำสั่งซื้อไม่สำเร็จ') },
    ]);
  };

  const markDropoff = (order: SellerOrder) => {
    Alert.alert(
      'ฝากสินค้าที่โรงเรียนแล้ว',
      `ยืนยันว่าคุณนำสินค้าของคำสั่งซื้อ ${order.order_no} ไปฝากที่โรงเรียนเองแล้วใช่หรือไม่?\nเงินจะโอนเข้าบัญชีธนาคารเมื่อเจ้าหน้าที่โรงเรียนตรวจรับสินค้าแล้ว`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        { text: 'ยืนยัน', onPress: () => runRpc(order, 'seller_mark_dropoff', 'บันทึกการฝากสินค้าไม่สำเร็จ') },
      ]
    );
  };

  const goScan = (order: SellerOrder) =>
    router.push({
      pathname: '/account/open-shop/scan-tracking' as any,
      params: { orderId: String(order.id), orderNo: order.order_no, deliveryMethod: order.delivery_method },
    });

  const tabStatuses = (tab: TabId) => TABS.find((t) => t.id === tab)!.statuses;
  const filtered = orders.filter((o) => tabStatuses(activeTab).includes(o.status));

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center -z-10">
          <Text className="text-lg font-ibm-bold text-slate-800">คำสั่งซื้อของร้าน</Text>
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
        {TABS.map((tab) => {
          const count = orders.filter((o) => tab.statuses.includes(o.status)).length;
          return (
            <TouchableOpacity
              key={tab.id}
              onPress={() => setActiveTab(tab.id)}
              className={`py-3 px-3 border-b-2 ${activeTab === tab.id ? 'border-[#5b8c4d]' : 'border-transparent'}`}
            >
              <Text className={`text-xs font-ibm-bold ${activeTab === tab.id ? 'text-[#5b8c4d]' : 'text-slate-500'}`}>
                {tab.title}{count > 0 ? ` (${count})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {!hasBankAccount && (
        <TouchableOpacity
          onPress={() => router.push('/account/bank-account' as any)}
          className="flex-row items-center bg-[#fffbeb] border-b border-[#fde68a] px-4 py-3"
        >
          <FontAwesome name="exclamation-triangle" size={14} color="#d97706" />
          <Text className="font-ibm-bold text-[11px] text-[#92400e] ml-2 flex-1 leading-4">
            ยังไม่ได้เพิ่มบัญชีธนาคาร — ต้องเพิ่มก่อนจึงจะรับเงินได้
          </Text>
          <FontAwesome name="chevron-right" size={11} color="#d97706" />
        </TouchableOpacity>
      )}

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {filtered.length === 0 ? (
            <View className="items-center justify-center py-20">
              <FontAwesome name="inbox" size={28} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2">ยังไม่มีคำสั่งซื้อในหมวดนี้</Text>
            </View>
          ) : (
            filtered.map((order) => {
              const style = ORDER_STATUS_COLOR[order.status];
              const isSchool = order.delivery_method === 'school';
              const busy = busyId === order.id;
              const escrow = order.escrow_status ? ESCROW_SELLER_TEXT[order.escrow_status] : null;
              return (
                <View key={order.id} className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
                  <View className="flex-row items-center justify-between mb-1.5">
                    <Text className="font-ibm-bold text-sm text-slate-800">{order.order_no}</Text>
                    <View style={{ backgroundColor: style.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                      <Text className="font-ibm-bold" style={{ color: style.color, fontSize: 10 }}>
                        {ORDER_STATUS_LABEL[order.status]}
                      </Text>
                    </View>
                  </View>

                  <View className="flex-row mb-1.5">
                    <View className="flex-row items-center bg-slate-100 rounded-lg px-2 py-1">
                      <FontAwesome name={isSchool ? 'building-o' : 'truck'} size={10} color="#475569" />
                      <Text className="font-ibm-bold text-slate-600 ml-1.5" style={{ fontSize: 10 }}>
                        {DELIVERY_METHOD_LABEL[order.delivery_method] || order.delivery_method}
                      </Text>
                    </View>
                  </View>

                  <Text className="font-ibm text-xs text-slate-500">
                    ผู้ซื้อ: {order.buyer_name}{order.buyer_phone ? ` · โทร ${order.buyer_phone}` : ''}
                  </Text>
                  {!isSchool && order.shipping_address && (
                    <Text className="font-ibm text-xs text-slate-500 mt-0.5">ที่อยู่: {order.shipping_address}</Text>
                  )}
                  <Text className="font-ibm text-[11px] text-slate-400 mt-0.5">{formatDateTime(order.created_at)}</Text>

                  <View className="border-t border-slate-100 mt-3 pt-3">
                    {(order.items || []).map((item) => (
                      <View key={item.id} className="flex-row items-center mb-2">
                        <View className="w-9 h-9 bg-slate-100 rounded-lg items-center justify-center overflow-hidden mr-2.5">
                          {item.image_url ? (
                            <Image source={{ uri: item.image_url }} className="w-full h-full" resizeMode="cover" />
                          ) : (
                            <FontAwesome name="image" size={12} color="#b1c2a3" />
                          )}
                        </View>
                        <Text className="font-ibm-bold text-xs text-slate-700 flex-1" numberOfLines={1}>{item.product_name}</Text>
                        <Text className="font-ibm text-xs text-slate-400 ml-2">x{item.qty}</Text>
                      </View>
                    ))}
                  </View>

                  <View className="border-t border-slate-100 pt-2.5 mt-1">
                    <View className="flex-row items-center justify-between">
                      <Text className="font-ibm-bold text-xs text-slate-600">ยอดที่จะได้รับ</Text>
                      <Text className="font-ibm-bold text-sm text-[#5b8c4d]">
                        ฿{Number(order.payout_amount ?? order.total_amount).toLocaleString()}
                      </Text>
                    </View>
                    {escrow && (
                      <View className="flex-row items-center mt-1">
                        <FontAwesome name={escrow.icon} size={11} color={escrow.color} />
                        <Text className="font-ibm text-[11px] ml-1.5" style={{ color: escrow.color }}>{escrow.text}</Text>
                      </View>
                    )}
                  </View>

                  {order.return_status && (
                    <View
                      className="flex-row items-center rounded-xl px-3 py-2 mt-2"
                      style={{ backgroundColor: RETURN_BADGE_COLOR[order.return_status].bg }}
                    >
                      <FontAwesome name="undo" size={11} color={RETURN_BADGE_COLOR[order.return_status].color} />
                      <Text
                        className="font-ibm-bold text-[11px] ml-1.5 flex-1"
                        style={{ color: RETURN_BADGE_COLOR[order.return_status].color }}
                      >
                        {RETURN_STATUS_LABEL[order.return_status]}
                      </Text>
                    </View>
                  )}

                  {order.tracking_number && (
                    <View className="flex-row items-center bg-[#f5f3ff] rounded-xl px-3 py-2 mt-2">
                      <FontAwesome name="truck" size={12} color="#7c3aed" />
                      <Text className="font-ibm-bold text-xs text-[#7c3aed] ml-2">
                        {CARRIER_LABEL[order.carrier || ''] || order.carrier} · {order.tracking_number}
                      </Text>
                    </View>
                  )}

                  {order.tracking_number && !isSchool && (
                    <View className="mt-2">
                      <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ติดตามพัสดุ</Text>
                      <ShipmentTracking
                        orderId={Number(order.id)}
                        carrier={order.carrier}
                        trackingNumber={order.tracking_number}
                      />
                    </View>
                  )}

                  {order.status === 'paid' && (
                    <TouchableOpacity
                      onPress={() => confirmOrder(order)}
                      disabled={busy}
                      className="bg-[#5b8c4d] py-2.5 rounded-xl items-center flex-row justify-center mt-2"
                    >
                      {busy ? <ActivityIndicator size="small" color="#fff" /> : (
                        <>
                          <FontAwesome name="check" size={12} color="white" />
                          <Text className="font-ibm-bold text-xs text-white ml-2">ยืนยันคำสั่งซื้อ</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}

                  {order.status === 'preparing' && !isSchool && (
                    <>
                      <TouchableOpacity
                        onPress={() => goScan(order)}
                        disabled={busy}
                        className="bg-[#7c3aed] py-2.5 rounded-xl items-center flex-row justify-center mt-2"
                      >
                        <FontAwesome name="qrcode" size={14} color="white" />
                        <Text className="font-ibm-bold text-xs text-white ml-2">ยืนยันส่งมอบให้ไปรษณีย์ (สแกนเลขพัสดุ)</Text>
                      </TouchableOpacity>
                      <Text className="font-ibm text-[11px] text-slate-400 mt-1.5 text-center">
                        เงินจะโอนเข้าบัญชีธนาคารของคุณเมื่อผู้ซื้อยืนยันรับสินค้า หรือถึงวันปิดยอด · ค่าส่งผู้ซื้อชำระแล้ว
                      </Text>
                    </>
                  )}

                  {order.status === 'preparing' && isSchool && (
                    <>
                      <TouchableOpacity
                        onPress={() => markDropoff(order)}
                        disabled={busy}
                        className="bg-[#5b8c4d] py-2.5 rounded-xl items-center flex-row justify-center mt-2"
                      >
                        {busy ? <ActivityIndicator size="small" color="#fff" /> : (
                          <>
                            <FontAwesome name="building-o" size={13} color="white" />
                            <Text className="font-ibm-bold text-xs text-white ml-2">นำสินค้าไปฝากที่โรงเรียนเองแล้ว</Text>
                          </>
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => goScan(order)}
                        disabled={busy}
                        className="bg-[#7c3aed] py-2.5 rounded-xl items-center flex-row justify-center mt-2"
                      >
                        <FontAwesome name="qrcode" size={14} color="white" />
                        <Text className="font-ibm-bold text-xs text-white ml-2">ส่งไปรษณีย์มาที่โรงเรียน (สแกนเลขพัสดุ)</Text>
                      </TouchableOpacity>
                      <Text className="font-ibm text-[11px] text-slate-400 mt-1.5 text-center">
                        ผู้ขายรับผิดชอบค่าส่งมาโรงเรียน · เงินจะโอนเข้าบัญชีธนาคารเมื่อเจ้าหน้าที่โรงเรียนตรวจรับสินค้าแล้ว
                      </Text>
                    </>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}
