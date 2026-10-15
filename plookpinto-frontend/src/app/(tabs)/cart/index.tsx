import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useCart } from '../../../context/CartContext';
import { supabase } from '../../../lib/supabase';

export default function CartScreen() {
  const router = useRouter();
  const { items, setQty, removeItem, subtotal, clearCart } = useCart();

  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discount: number } | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [processingOrder, setProcessingOrder] = useState<{ id: string; order_no: string } | null>(null);
  const [countdown, setCountdown] = useState(5);

  useEffect(() => {
    if (!processingOrder) return;
    if (countdown <= 0) {
      const finished = processingOrder;
      (async () => {
        try {
          await supabase.from('orders').update({ status: 'shipped' }).eq('id', finished.id);
        } catch {}
        setProcessingOrder(null);
        Alert.alert(
          'เริ่มจัดส่งแล้ว',
          `เลขที่คำสั่งซื้อ ${finished.order_no}\nสถานะ: กำลังจัดส่ง — ดูเส้นทางได้ที่ประวัติการสั่งซื้อ`,
          [{ text: 'ตกลง', onPress: () => router.push('/history') }]
        );
      })();
      return;
    }
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [processingOrder, countdown]);

  const discount = appliedPromo?.discount || 0;
  const total = Math.max(subtotal - discount, 0);

  const handleApplyPromo = async () => {
    if (!promoCode.trim()) return;
    setIsApplyingPromo(true);
    try {
      const { data: promo, error } = await supabase
        .from('promo_codes')
        .select('*')
        .ilike('code', promoCode.trim())
        .eq('is_active', true)
        .maybeSingle();

      if (error || !promo) throw new Error('โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว');
      if (promo.expires_at && new Date(promo.expires_at) <= new Date()) {
        throw new Error('โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว');
      }
      if (subtotal < Number(promo.min_order_amount)) {
        throw new Error(`ยอดสั่งซื้อขั้นต่ำ ฿${Number(promo.min_order_amount).toLocaleString()} จึงจะใช้โค้ดนี้ได้`);
      }

      let discountValue =
        promo.discount_type === 'percent'
          ? Math.round((subtotal * Number(promo.discount_value)) / 100)
          : Number(promo.discount_value);
      discountValue = Math.min(discountValue, subtotal);

      setAppliedPromo({ code: promo.code, discount: discountValue });
      Alert.alert('สำเร็จ', `ใช้โค้ด ${promo.code} แล้ว ได้ส่วนลด ฿${discountValue.toLocaleString()}`);
    } catch (error) {
      setAppliedPromo(null);
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถใช้โค้ดได้');
    } finally {
      setIsApplyingPromo(false);
    }
  };

  const handleCheckout = async () => {
    const userId = await SecureStore.getItemAsync('userId');
    if (!userId) {
      Alert.alert('ผิดพลาด', 'กรุณาเข้าสู่ระบบก่อนสั่งซื้อสินค้าครับ');
      return;
    }

    setIsCheckingOut(true);
    try {
      const { data, error } = await supabase.rpc('create_order', {
        p_user_id: Number(userId),
        p_items: items.map((i) => ({ product_id: i.product_id, qty: i.qty })),
        p_promo_code: appliedPromo?.code || null,
        p_shipping_address: null,
      });
      if (error) throw new Error(error.message);

      clearCart();
      setAppliedPromo(null);
      setPromoCode('');
      setCountdown(5);
      setProcessingOrder({ id: String(data.order.id), order_no: data.order.order_no });
    } catch (error) {
      Alert.alert('สั่งซื้อไม่สำเร็จ', error instanceof Error ? error.message : 'เกิดข้อผิดพลาด');
    } finally {
      setIsCheckingOut(false);
    }
  };

  return (
    <View className="flex-1 bg-white">
      <View className="pt-14 pb-3 px-4 flex-row items-center bg-white border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="mr-3">
          <FontAwesome name="arrow-left" size={18} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="font-ibm-bold text-slate-800 text-base">ตะกร้าสินค้า</Text>
      </View>

      {items.length === 0 ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="shopping-basket" size={56} color="#d1d5db" />
          <Text className="font-ibm-bold text-slate-700 text-base mt-5 mb-2">
            ตะกร้าของคุณยังว่างอยู่
          </Text>
          <Text className="font-ibm text-slate-400 text-sm text-center leading-5">
            เลือกสินค้าเกษตรที่คุณต้องการแล้วเพิ่มลงตะกร้าได้เลย
          </Text>
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/home')}
            className="mt-8 bg-[#5b8c4d] px-8 py-3 rounded-xl"
          >
            <Text className="font-ibm-bold text-white text-sm">เลือกสินค้า</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <ScrollView className="flex-1 bg-[#f8f9fa]" contentContainerStyle={{ padding: 16, paddingBottom: 20 }}>
            {items.map((item) => (
              <View key={item.product_id} className="bg-white rounded-xl border border-slate-200 p-3 mb-3 flex-row items-center">
                <View className="w-16 h-16 rounded-xl bg-slate-100 overflow-hidden mr-3">
                  {item.image_url ? (
                    <Image source={{ uri: item.image_url }} className="w-full h-full" resizeMode="cover" />
                  ) : (
                    <View className="w-full h-full items-center justify-center">
                      <FontAwesome name="image" size={18} color="#b1c2a3" />
                    </View>
                  )}
                </View>
                <View className="flex-1">
                  <Text className="font-ibm-bold text-slate-800 text-xs" numberOfLines={1}>{item.name}</Text>
                  <Text className="font-ibm-bold text-[#5b8c4d] text-sm mt-1">฿{Number(item.price).toLocaleString()}</Text>
                  <View className="flex-row items-center mt-2">
                    <TouchableOpacity
                      onPress={() => setQty(item.product_id, item.qty - 1)}
                      className="w-7 h-7 items-center justify-center border border-slate-200 rounded-xl"
                    >
                      <FontAwesome name="minus" size={10} color="#5b8c4d" />
                    </TouchableOpacity>
                    <Text className="font-ibm-bold text-slate-800 text-xs mx-3">{item.qty}</Text>
                    <TouchableOpacity
                      onPress={() => setQty(item.product_id, item.qty + 1)}
                      className="w-7 h-7 items-center justify-center border border-slate-200 rounded-xl"
                    >
                      <FontAwesome name="plus" size={10} color="#5b8c4d" />
                    </TouchableOpacity>
                  </View>
                </View>
                <TouchableOpacity onPress={() => removeItem(item.product_id)} className="p-2">
                  <FontAwesome name="trash-o" size={16} color="#ef4444" />
                </TouchableOpacity>
              </View>
            ))}

            <View className="bg-white rounded-xl border border-slate-200 p-3 flex-row items-center mt-1">
              <FontAwesome name="tag" size={14} color="#d97706" />
              <TextInput
                value={promoCode}
                onChangeText={setPromoCode}
                placeholder="กรอกโค้ดส่วนลด"
                placeholderTextColor="#a0aec0"
                autoCapitalize="characters"
                className="flex-1 ml-2.5 font-ibm-bold text-sm text-slate-800"
              />
              <TouchableOpacity
                onPress={handleApplyPromo}
                disabled={isApplyingPromo}
                className="bg-[#5b8c4d] rounded-xl px-3 py-1.5"
              >
                {isApplyingPromo ? <ActivityIndicator size="small" color="#fff" /> : (
                  <Text className="font-ibm-bold text-white text-xs">ใช้โค้ด</Text>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>

          <View className="bg-white border-t border-slate-100 px-4 pt-3 pb-8">
            <View className="flex-row justify-between mb-1">
              <Text className="font-ibm text-slate-500 text-xs">ยอดรวมสินค้า</Text>
              <Text className="font-ibm-bold text-slate-700 text-xs">฿{subtotal.toLocaleString()}</Text>
            </View>
            <View className="flex-row justify-between mb-1">
              <Text className="font-ibm text-slate-500 text-xs">การจัดส่ง (ตัดระบบขนส่ง)</Text>
              <Text className="font-ibm-bold text-emerald-600 text-xs">฿0 (ส่งมอบทันที)</Text>
            </View>
            {appliedPromo && (
              <View className="flex-row justify-between mb-1">
                <Text className="font-ibm text-slate-500 text-xs">ส่วนลด ({appliedPromo.code})</Text>
                <Text className="font-ibm-bold text-red-500 text-xs">-฿{discount.toLocaleString()}</Text>
              </View>
            )}
            <View className="flex-row justify-between items-center mb-3 mt-1 pt-2 border-t border-slate-100">
              <Text className="font-ibm-bold text-slate-800 text-sm">ยอดชำระทั้งหมด</Text>
              <Text className="font-ibm-bold text-[#5b8c4d] text-lg">฿{total.toLocaleString()}</Text>
            </View>
            <TouchableOpacity
              onPress={handleCheckout}
              disabled={isCheckingOut}
              className="bg-[#5b8c4d] py-3.5 rounded-xl items-center flex-row justify-center"
            >
              {isCheckingOut ? <ActivityIndicator size="small" color="#fff" /> : (
                <>
                  <FontAwesome name="credit-card" size={14} color="white" />
                  <Text className="font-ibm-bold text-white text-sm ml-2">ชำระเงินผ่าน MyWallet</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </>
      )}

      <Modal visible={!!processingOrder} transparent animationType="fade">
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,17,0.55)', alignItems: 'center', justifyContent: 'center' }}>
          <View className="bg-white rounded-2xl p-6 items-center" style={{ width: 260 }}>
            <View className="w-16 h-16 rounded-full bg-[#eef4ea] items-center justify-center mb-4">
              <FontAwesome name="motorcycle" size={28} color="#5b8c4d" />
            </View>
            <Text className="font-ibm-bold text-slate-800 text-sm mb-1">กำลังเตรียมจัดส่งสินค้า...</Text>
            <Text className="font-ibm text-slate-400 text-xs mb-4">คำสั่งซื้อ {processingOrder?.order_no}</Text>
            <Text className="font-ibm-bold text-[#5b8c4d]" style={{ fontSize: 34 }}>{countdown}</Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}
