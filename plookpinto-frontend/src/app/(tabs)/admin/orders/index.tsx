import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { formatDateTime } from '../../../../lib/format';
import { supabase } from '../../../../lib/supabase';

type OrderStatus = 'paid' | 'shipped' | 'completed' | 'cancelled';

interface Order {
  id: string;
  order_no: string;
  total_amount: string;
  status: OrderStatus;
  created_at: string;
  buyer_name: string;
  item_count: string;
}

const STATUS_MAP: Record<OrderStatus, { label: string; color: string; bg: string }> = {
  paid: { label: 'ชำระแล้ว', color: '#2563eb', bg: '#eff6ff' },
  shipped: { label: 'กำลังจัดส่ง', color: '#d97706', bg: '#fffbeb' },
  completed: { label: 'สำเร็จ', color: '#059669', bg: '#ecfdf5' },
  cancelled: { label: 'ยกเลิก', color: '#dc2626', bg: '#fef2f2' },
};

const NEXT_STATUS: Record<OrderStatus, OrderStatus | null> = {
  paid: 'shipped',
  shipped: 'completed',
  completed: null,
  cancelled: null,
};

export default function AdminOrdersScreen() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [loadError, setLoadError] = useState(false);

  const fetchOrders = async () => {
    setLoadError(false);
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_no, total_amount, status, created_at, users(username, first_name, last_name), order_items(id)')
        .order('created_at', { ascending: false });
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
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  const advanceStatus = async (order: Order) => {
    const next = NEXT_STATUS[order.status];
    if (!next) return;
    setUpdatingId(order.id);
    try {
      const { data, error } = await supabase
        .from('orders')
        .update({ status: next })
        .eq('id', order.id)
        .eq('status', order.status)
        .select('id');
      if (error) throw error;
      if (!data || data.length === 0) {
        Alert.alert('แจ้งเตือน', 'สถานะถูกเปลี่ยนไปแล้ว กรุณารีเฟรช');
        await fetchOrders();
        return;
      }
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status: next } : o)));
    } catch {
      Alert.alert('ผิดพลาด', 'ไม่สามารถอัปเดตสถานะได้');
    } finally {
      setUpdatingId(null);
    }
  };

  const cancelOrder = (order: Order) => {
    Alert.alert(
      'ยกเลิกคำสั่งซื้อ',
      `ต้องการยกเลิกคำสั่งซื้อ ${order.order_no} ใช่หรือไม่?\n\nคำเตือน: การยกเลิกจะไม่คืนเงินเข้ากระเป๋าผู้ซื้ออัตโนมัติ`,
      [
        { text: 'ไม่', style: 'cancel' },
        {
          text: 'ยกเลิกคำสั่งซื้อ',
          style: 'destructive',
          onPress: async () => {
            setUpdatingId(order.id);
            try {
              const { data, error } = await supabase
                .from('orders')
                .update({ status: 'cancelled' })
                .eq('id', order.id)
                .eq('status', order.status)
                .select('id');
              if (error) throw error;
              if (!data || data.length === 0) {
                Alert.alert('แจ้งเตือน', 'สถานะถูกเปลี่ยนไปแล้ว กรุณารีเฟรช');
                await fetchOrders();
                return;
              }
              setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status: 'cancelled' } : o)));
            } catch {
              Alert.alert('ผิดพลาด', 'ไม่สามารถยกเลิกคำสั่งซื้อได้');
            } finally {
              setUpdatingId(null);
            }
          },
        },
      ]
    );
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
            const next = NEXT_STATUS[order.status];
            const updating = updatingId === order.id;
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

                {(next || order.status === 'paid' || order.status === 'shipped') && (
                  <View className="flex-row mt-3" style={{ gap: 8 }}>
                    {next && (
                      <TouchableOpacity
                        onPress={() => advanceStatus(order)}
                        disabled={updating}
                        className="flex-1 bg-emerald-500 py-2.5 rounded-xl items-center flex-row justify-center"
                      >
                        {updating ? <ActivityIndicator size="small" color="#fff" /> : (
                          <Text className="font-ibm-bold text-xs text-white">
                            {order.status === 'paid' ? 'ทำเครื่องหมายว่าจัดส่งแล้ว' : 'ทำเครื่องหมายว่าสำเร็จ'}
                          </Text>
                        )}
                      </TouchableOpacity>
                    )}
                    {(order.status === 'paid' || order.status === 'shipped') && (
                      <TouchableOpacity
                        onPress={() => cancelOrder(order)}
                        disabled={updating}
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
    </View>
  );
}
