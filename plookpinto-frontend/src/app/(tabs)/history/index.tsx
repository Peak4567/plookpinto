import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useState } from 'react';
<<<<<<< HEAD
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';

const API_BASE_URL = 'http://10.0.2.2:8001/api';
=======
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { formatDateTime } from '../../../lib/format';
import { supabase } from '../../../lib/supabase';
>>>>>>> 7fe44027ab5e241096e2af30143405539168b699

const TABS = [
  { id: 'all', title: 'ทั้งหมด' },
  { id: 'pending', title: 'ที่ต้องชำระ' },
  { id: 'toShip', title: 'ที่ต้องจัดส่ง' },
  { id: 'toReceive', title: 'ที่ต้องได้รับ' },
  { id: 'toRate', title: 'ให้คะแนน' },
  { id: 'other', title: 'อื่นๆ' },
];

// Map system order status (paid/shipped/completed/cancelled) to buyer UI tabs
const STATUS_TO_TAB: Record<string, string> = {
  pending: 'pending',
  paid: 'toShip',
  shipped: 'toReceive',
  completed: 'toRate',
  cancelled: 'other',
};
const STATUS_LABEL: Record<string, string> = {
  pending: 'รอชำระเงิน',
  paid: 'ชำระแล้ว (สำเร็จ)',
  shipped: 'กำลังจัดส่ง',
  completed: 'สำเร็จแล้ว',
  cancelled: 'ยกเลิกแล้ว',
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
  created_at: string;
  items: OrderItem[];
}

export default function OrderHistoryScreen() {
  const router = useRouter();
  const { status } = useLocalSearchParams<{ status?: string }>();
  const initialTab = TABS.some((tab) => tab.id === status) ? (status as string) : 'all';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);

  const fetchOrders = async () => {
    try {
      const userId = await SecureStore.getItemAsync('userId');
      if (!userId) {
        setIsLoading(false);
        return;
      }
      const res = await fetch(`${API_BASE_URL}/orders/mine/${userId}`);
      const data = await res.json();
      if (Array.isArray(data)) setOrders(data);
    } catch (error) {
      console.error('ดึงข้อมูลคำสั่งซื้อล้มเหลว:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
<<<<<<< HEAD
=======
      const fetchOrders = async () => {
        try {
          const userId = await SecureStore.getItemAsync('userId');
          if (!userId) {
            setIsLoading(false);
            return;
          }
          const { data, error } = await supabase
            .from('orders')
            .select('id, order_no, subtotal, discount_amount, promo_code, total_amount, status, created_at, order_items(*)')
            .eq('user_id', userId)
            .order('created_at', { ascending: false });

          if (!error && Array.isArray(data)) {
            setOrders(
              data.map((o: any) => ({ ...o, created_at: formatDateTime(o.created_at), items: o.order_items || [] }))
            );
          }
        } catch (error) {
          console.error('ดึงข้อมูลคำสั่งซื้อล้มเหลว:', error);
        } finally {
          setIsLoading(false);
        }
      };
>>>>>>> 7fe44027ab5e241096e2af30143405539168b699
      setIsLoading(true);
      fetchOrders();
    }, [])
  );

  const handlePayOrder = async (order: Order) => {
    const userId = await SecureStore.getItemAsync('userId');
    if (!userId) return;

    Alert.alert(
      'ยืนยันการชำระเงิน',
      `คำสั่งซื้อ ${order.order_no}\nยอดชำระ ฿${Number(order.total_amount).toLocaleString()}\nระบบจะตัดเงินจาก MyWallet และตัดสต็อกสินค้าทันที`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ชำระเงินทันที',
          onPress: async () => {
            setPayingOrderId(order.id);
            try {
              const res = await fetch(`${API_BASE_URL}/orders/${order.id}/pay`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: userId }),
              });
              const data = await res.json();
              if (!res.ok || !data.success) {
                throw new Error(data.error || 'ชำระเงินไม่สำเร็จ');
              }
              Alert.alert('สำเร็จ 🎉', 'ชำระเงินสำเร็จ ตัดเงินและตัดสต็อกสินค้าเรียบร้อยแล้ว!');
              await fetchOrders();
            } catch (err) {
              Alert.alert('ชำระเงินไม่สำเร็จ', err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
            } finally {
              setPayingOrderId(null);
            }
          },
        },
      ]
    );
  };

  const filtered = orders.filter((order) => activeTab === 'all' || STATUS_TO_TAB[order.status] === activeTab);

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
                onPress={() => router.push(`/order/track/${order.id}` as any)}
                className="mx-4 mb-4 bg-white rounded-xl border border-slate-200 p-4"
              >
                <View className="flex-row justify-between items-center border-b border-slate-100 pb-2 mb-3">
                  <View className="flex-row items-center">
                    <FontAwesome name="shopping-basket" size={14} color="#5b8c4d" />
                    <Text className="text-xs font-ibm-bold text-slate-800 ml-2">{order.order_no}</Text>
                  </View>
                  <Text className={`text-[11px] font-ibm-bold ${order.status === 'completed' ? 'text-[#5b8c4d]' : order.status === 'cancelled' ? 'text-red-500' : 'text-orange-500'}`}>
                    {STATUS_LABEL[order.status] || order.status}
                  </Text>
                </View>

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

<<<<<<< HEAD
                {order.status === 'pending' && (
                  <View className="mt-3 pt-3 border-t border-slate-100 flex-row items-center justify-between">
                    <View className="flex-row items-center flex-1 mr-2">
                      <FontAwesome name="bolt" size={12} color="#059669" />
                      <Text className="text-[10px] font-ibm text-emerald-700 ml-1.5">
                        ตัดระบบขนส่ง · ชำระเพื่อตัดสต็อก
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => handlePayOrder(order)}
                      disabled={payingOrderId === order.id}
                      className="bg-[#5b8c4d] px-4 py-2 rounded-xl flex-row items-center active:bg-[#4a733e]"
                    >
                      {payingOrderId === order.id ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <>
                          <FontAwesome name="credit-card" size={12} color="#fff" />
                          <Text className="text-xs font-ibm-bold text-white ml-1.5">
                            ชำระเงินทันที
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                )}
              </View>
=======
                {(order.status === 'shipped' || order.status === 'completed') && (
                  <View className="flex-row items-center justify-center bg-[#f1f5f2] rounded-xl py-2 mt-3">
                    <FontAwesome name="map-marker" size={12} color="#5b8c4d" />
                    <Text className="text-[11px] font-ibm-bold text-[#5b8c4d] ml-1.5">ดูเส้นทางจัดส่ง</Text>
                  </View>
                )}
              </TouchableOpacity>
>>>>>>> 7fe44027ab5e241096e2af30143405539168b699
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}
