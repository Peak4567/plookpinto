import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import ShipmentTracking from '../../../../components/ShipmentTracking';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { callRpc } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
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
import { colors } from '../../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../../components/ui';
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
  held: { text: 'เงินพักไว้ที่บัญชีโรงเรียน', color: colors.warn, icon: 'lock-closed-outline' },
  released: { text: 'สั่งโอนเงินเข้าบัญชีธนาคารของคุณแล้ว', color: colors.brand, icon: 'checkmark-circle' },
  refunded: { text: 'คืนเงินผู้ซื้อแล้ว', color: colors.sale, icon: 'arrow-undo-outline' },
};

const RETURN_BADGE_COLOR: Record<ReturnStatus, { color: string; bg: string }> = {
  open: { color: colors.warn, bg: colors.warnSoft },
  refunded: { color: colors.brand, bg: colors.brandSoft },
  rejected: { color: colors.sale, bg: colors.saleSoft },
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
      );
      const row = Array.isArray(data) ? data[0] : data;
      setHasBankAccount(!!row && !!row.account_no);
    } catch (error) {
      console.error('ดึงบัญชีธนาคารล้มเหลว:', error);
    }
  }, []);

  const fetchOrders = useCallback(async () => {
    try {
      const data = await callRpc<SellerOrder[]>('get_seller_orders');
      if (Array.isArray(data)) setOrders(data);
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
      await callRpc(rpcName, { p_order_id: order.id });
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
      pathname: '/account/open-shop/scan-tracking',
      params: { orderId: String(order.id), orderNo: order.order_no, deliveryMethod: order.delivery_method },
    });

  const tabStatuses = (tab: TabId) => TABS.find((t) => t.id === tab)!.statuses;
  const filtered = orders.filter((o) => tabStatuses(activeTab).includes(o.status));

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader tone="work" title={'คำสั่งซื้อของร้าน'}/>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="bg-white border-b border-line"
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={{ paddingHorizontal: 8, alignItems: 'center' }}
      >
        {TABS.map((tab) => {
          const count = orders.filter((o) => tab.statuses.includes(o.status)).length;
          return (
            <TouchableOpacity
              key={tab.id}
              onPress={() => setActiveTab(tab.id)}
              className={`py-3 px-3 border-b-2 ${activeTab === tab.id ? 'border-brand' : 'border-transparent'}`}
            >
              <Text className={`text-small font-kanit-medium ${activeTab === tab.id ? 'text-brand' : 'text-ink-3'}`}>
                {tab.title}{count > 0 ? ` (${count})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {!hasBankAccount && (
        <TouchableOpacity
          onPress={() => router.push('/account/bank-account' as any)}
          className="flex-row items-center bg-warn-soft border-b border-warn-soft px-4 py-3"
        >
          <Ionicons name="warning-outline" size={14} color={colors.warn} />
          <Text className="font-kanit-medium text-caption text-warn ml-2 flex-1 leading-4">
            ยังไม่ได้เพิ่มบัญชีธนาคาร — ต้องเพิ่มก่อนจึงจะรับเงินได้
          </Text>
          <Ionicons name="chevron-forward" size={11} color={colors.warn} />
        </TouchableOpacity>
      )}

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {filtered.length === 0 ? (
            <View className="items-center justify-center py-20">
              <Ionicons name="file-tray-outline" size={28} color={colors.ink4} />
              <Text className="text-small font-kanit-medium text-ink-3 mt-2">ยังไม่มีคำสั่งซื้อในหมวดนี้</Text>
            </View>
          ) : (
            filtered.map((order) => {
              const style = ORDER_STATUS_COLOR[order.status];
              const isSchool = order.delivery_method === 'school';
              const busy = busyId === order.id;
              const escrow = order.escrow_status ? ESCROW_SELLER_TEXT[order.escrow_status] : null;
              return (
                <View key={order.id} className="bg-white rounded-card border border-line p-4 mb-3">
                  <View className="flex-row items-center justify-between mb-1.5">
                    <Text className="font-kanit-medium text-body text-ink">{order.order_no}</Text>
                    <View style={{ backgroundColor: style.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                      <Text className="font-kanit-medium" style={{ color: style.color, fontSize: 11 }}>
                        {ORDER_STATUS_LABEL[order.status]}
                      </Text>
                    </View>
                  </View>

                  <View className="flex-row mb-1.5">
                    <View className="flex-row items-center bg-page rounded-card px-2 py-1">
                      <Ionicons name={isSchool ? 'business-outline' : 'car-outline'} size={10} color={colors.ink2} />
                      <Text className="font-kanit-medium text-ink-2 ml-1.5" style={{ fontSize: 11 }}>
                        {DELIVERY_METHOD_LABEL[order.delivery_method] || order.delivery_method}
                      </Text>
                    </View>
                  </View>

                  <Text className="font-kanit text-small text-ink-3">
                    ผู้ซื้อ: {order.buyer_name}{order.buyer_phone ? ` · โทร ${order.buyer_phone}` : ''}
                  </Text>
                  {!isSchool && order.shipping_address && (
                    <Text className="font-kanit text-small text-ink-3 mt-0.5">ที่อยู่: {order.shipping_address}</Text>
                  )}
                  <Text className="font-kanit text-caption text-ink-3 mt-0.5">{formatDateTime(order.created_at)}</Text>

                  <View className="border-t border-line mt-3 pt-3">
                    {(order.items || []).map((item) => (
                      <View key={item.id} className="flex-row items-center mb-2">
                        <View className="w-9 h-9 bg-page rounded-card items-center justify-center overflow-hidden mr-2.5">
                          {item.image_url ? (
                            <Image source={{ uri: item.image_url }} className="w-full h-full" resizeMode="cover" />
                          ) : (
                            <Ionicons name="image-outline" size={12} color={colors.ink4} />
                          )}
                        </View>
                        <Text className="font-kanit-medium text-small text-ink-2 flex-1" numberOfLines={1}>{item.product_name}</Text>
                        <Text className="font-kanit text-small text-ink-3 ml-2">x{item.qty}</Text>
                      </View>
                    ))}
                  </View>

                  <View className="border-t border-line pt-2.5 mt-1">
                    <View className="flex-row items-center justify-between">
                      <Text className="font-kanit-medium text-small text-ink-2">ยอดที่จะได้รับ</Text>
                      <Text className="font-kanit-medium text-body text-brand">
                        ฿{Number(order.payout_amount ?? order.total_amount).toLocaleString()}
                      </Text>
                    </View>
                    {escrow && (
                      <View className="flex-row items-center mt-1">
                        <Ionicons name={escrow.icon} size={11} color={escrow.color} />
                        <Text className="font-kanit text-caption ml-1.5" style={{ color: escrow.color }}>{escrow.text}</Text>
                      </View>
                    )}
                  </View>

                  {order.return_status && (
                    <View
                      className="flex-row items-center rounded-card px-3 py-2 mt-2"
                      style={{ backgroundColor: RETURN_BADGE_COLOR[order.return_status].bg }}
                    >
                      <Ionicons name="arrow-undo-outline" size={11} color={RETURN_BADGE_COLOR[order.return_status].color} />
                      <Text
                        className="font-kanit-medium text-caption ml-1.5 flex-1"
                        style={{ color: RETURN_BADGE_COLOR[order.return_status].color }}
                      >
                        {RETURN_STATUS_LABEL[order.return_status]}
                      </Text>
                    </View>
                  )}

                  {order.tracking_number && (
                    <View className="flex-row items-center bg-info-soft rounded-card px-3 py-2 mt-2">
                      <Ionicons name="car-outline" size={12} color={colors.info} />
                      <Text className="font-kanit-medium text-small text-info ml-2">
                        {CARRIER_LABEL[order.carrier || ''] || order.carrier} · {order.tracking_number}
                      </Text>
                    </View>
                  )}

                  {order.tracking_number && !isSchool && (
                    <View className="mt-2">
                      <Text className="font-kanit-medium text-small text-ink-2 mb-1.5">ติดตามพัสดุ</Text>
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
                      className="bg-brand py-2.5 rounded-card items-center flex-row justify-center mt-2"
                    >
                      {busy ? <ActivityIndicator size="small" color={colors.card} /> : (
                        <>
                          <Ionicons name="checkmark" size={12} color="white" />
                          <Text className="font-kanit-medium text-small text-white ml-2">ยืนยันคำสั่งซื้อ</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}

                  {order.status === 'preparing' && !isSchool && (
                    <>
                      <TouchableOpacity
                        onPress={() => goScan(order)}
                        disabled={busy}
                        className="bg-info py-2.5 rounded-card items-center flex-row justify-center mt-2"
                      >
                        <Ionicons name="qr-code-outline" size={14} color="white" />
                        <Text className="font-kanit-medium text-small text-white ml-2">ยืนยันส่งมอบให้ไปรษณีย์ (สแกนเลขพัสดุ)</Text>
                      </TouchableOpacity>
                      <Text className="font-kanit text-caption text-ink-3 mt-1.5 text-center">
                        เงินจะโอนเข้าบัญชีธนาคารของคุณเมื่อผู้ซื้อยืนยันรับสินค้า หรือถึงวันปิดยอด · ค่าส่งผู้ซื้อชำระแล้ว
                      </Text>
                    </>
                  )}

                  {order.status === 'preparing' && isSchool && (
                    <>
                      <TouchableOpacity
                        onPress={() => markDropoff(order)}
                        disabled={busy}
                        className="bg-brand py-2.5 rounded-card items-center flex-row justify-center mt-2"
                      >
                        {busy ? <ActivityIndicator size="small" color={colors.card} /> : (
                          <>
                            <Ionicons name="business-outline" size={13} color="white" />
                            <Text className="font-kanit-medium text-small text-white ml-2">นำสินค้าไปฝากที่โรงเรียนเองแล้ว</Text>
                          </>
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => goScan(order)}
                        disabled={busy}
                        className="bg-info py-2.5 rounded-card items-center flex-row justify-center mt-2"
                      >
                        <Ionicons name="qr-code-outline" size={14} color="white" />
                        <Text className="font-kanit-medium text-small text-white ml-2">ส่งไปรษณีย์มาที่โรงเรียน (สแกนเลขพัสดุ)</Text>
                      </TouchableOpacity>
                      <Text className="font-kanit text-caption text-ink-3 mt-1.5 text-center">
                        ผู้ขายรับผิดชอบค่าส่งมาโรงเรียน · เงินจะโอนเข้าบัญชีธนาคารเมื่อเจ้าหน้าที่โรงเรียนตรวจรับสินค้าแล้ว
                      </Text>
                    </>
                  )}
                </View>
              );
            })
          )}
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
