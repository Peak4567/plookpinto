import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useCart } from '../../../context/CartContext';
import { DELIVERY_METHOD_LABEL, type DeliveryMethod } from '../../../lib/shipping';
import { supabase } from '../../../lib/supabase';

const DEFAULT_HOME_DELIVERY_FEE = 50;

function formatShippingAddress(user: Record<string, string | null | undefined>) {
  const addressLine = [
    user.house_number,
    user.village,
    user.soi,
    user.road,
    user.sub_district,
    user.district,
    user.province,
    user.postal_code,
  ]
    .filter(Boolean)
    .join(' ') || user.address || '';
  if (!addressLine) return null;

  const name = [user.first_name, user.last_name].filter(Boolean).join(' ');
  const contact = [name, user.phone].filter(Boolean).join(' · ');
  return [contact, addressLine].filter(Boolean).join('\n');
}

function DeliveryOption({
  method,
  subtitle,
  selected,
  onPress,
}: {
  method: DeliveryMethod;
  subtitle: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      className={`flex-1 rounded-xl border p-3 ${selected ? 'border-[#5b8c4d] bg-[#f1f5f2]' : 'border-slate-200 bg-white'}`}
    >
      <View className="flex-row items-center justify-between mb-2">
        <FontAwesome name={method === 'home' ? 'truck' : 'graduation-cap'} size={16} color={selected ? '#5b8c4d' : '#94a3b8'} />
        <FontAwesome name={selected ? 'dot-circle-o' : 'circle-o'} size={16} color={selected ? '#5b8c4d' : '#cbd5e1'} />
      </View>
      <Text className="font-ibm-bold text-xs text-slate-800">{DELIVERY_METHOD_LABEL[method]}</Text>
      <Text className="font-ibm text-[10px] text-slate-500 mt-1 leading-4">{subtitle}</Text>
    </TouchableOpacity>
  );
}

export default function CartScreen() {
  const router = useRouter();
  const { items, setQty, removeItem, subtotal, clearCart } = useCart();

  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discount: number } | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('school');
  const [homeFee, setHomeFee] = useState(DEFAULT_HOME_DELIVERY_FEE);
  const [sellerCount, setSellerCount] = useState(0);
  const [shippingAddress, setShippingAddress] = useState<string | null>(null);
  const [isAddressLoading, setIsAddressLoading] = useState(false);

  const discount = appliedPromo?.discount || 0;
  const productIdKey = items.map((i) => i.product_id).join(',');
  const shippingTotal = deliveryMethod === 'home' ? homeFee * sellerCount : 0;
  const total = Math.max(subtotal - discount, 0) + shippingTotal;

  useEffect(() => {
    const loadFee = async () => {
      const { data, error } = await supabase
        .from('system_settings')
        .select('home_delivery_fee')
        .eq('id', 1)
        .maybeSingle();
      const fee = data?.home_delivery_fee;
      if (!error && fee != null && Number.isFinite(Number(fee))) setHomeFee(Number(fee));
    };
    loadFee();
  }, []);

  useEffect(() => {
    if (!productIdKey) {
      setSellerCount(0);
      return;
    }
    let cancelled = false;
    const loadSellers = async () => {
      const { data, error } = await supabase
        .from('products')
        .select('id, added_by')
        .in('id', productIdKey.split(',').map(Number));
      if (cancelled || error || !data) return;
      setSellerCount(new Set(data.map((p) => p.added_by).filter(Boolean)).size);
    };
    loadSellers();
    return () => {
      cancelled = true;
    };
  }, [productIdKey]);

  const loadShippingAddress = useCallback(async () => {
    setIsAddressLoading(true);
    try {
      const userId = await SecureStore.getItemAsync('userId');
      if (!userId) {
        setShippingAddress(null);
        return;
      }
      const { data, error } = await supabase
        .from('users')
        .select('first_name, last_name, phone, address, house_number, village, soi, road, sub_district, district, province, postal_code')
        .eq('id', userId)
        .maybeSingle();
      setShippingAddress(!error && data ? formatShippingAddress(data) : null);
    } finally {
      setIsAddressLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (deliveryMethod === 'home') loadShippingAddress();
    }, [deliveryMethod, loadShippingAddress])
  );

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
    if (deliveryMethod === 'home' && !shippingAddress) {
      Alert.alert('ผิดพลาด', 'กรุณาเพิ่มที่อยู่จัดส่งก่อน');
      return;
    }

    setIsCheckingOut(true);
    try {
      const { data, error } = await supabase.rpc('create_order', {
        p_user_id: Number(userId),
        p_items: items.map((i) => ({ product_id: i.product_id, qty: i.qty })),
        p_promo_code: appliedPromo?.code || null,
        p_shipping_address: deliveryMethod === 'home' ? shippingAddress : null,
        p_delivery_method: deliveryMethod,
      });
      if (error) throw new Error(error.message);

      const paymentId = data?.payment?.id;
      if (!paymentId) throw new Error('ไม่พบรายการชำระเงิน กรุณาตรวจสอบที่หน้าประวัติการสั่งซื้อ');
      clearCart();
      setAppliedPromo(null);
      setPromoCode('');
      router.replace(`/payment/${paymentId}` as any);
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
                  <Text className="font-ibm-bold text-[#5b8c4d] text-sm mt-1">฿{item.price.toLocaleString()}</Text>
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

            <Text className="font-ibm-bold text-slate-800 text-sm mt-5 mb-2">วิธีรับสินค้า</Text>
            <View className="flex-row gap-2.5">
              <DeliveryOption
                method="school"
                subtitle="ไม่มีค่าส่ง · รับได้ช่วง 15:30–17:30 น."
                selected={deliveryMethod === 'school'}
                onPress={() => setDeliveryMethod('school')}
              />
              <DeliveryOption
                method="home"
                subtitle={`ผู้ซื้อชำระค่าส่ง ฿${homeFee.toLocaleString()} ต่อร้าน`}
                selected={deliveryMethod === 'home'}
                onPress={() => setDeliveryMethod('home')}
              />
            </View>

            {deliveryMethod === 'home' && (
              <View className="bg-white rounded-xl border border-slate-200 p-3 mt-3">
                <View className="flex-row items-center justify-between mb-2">
                  <View className="flex-row items-center">
                    <FontAwesome name="map-marker" size={14} color="#5b8c4d" />
                    <Text className="font-ibm-bold text-xs text-slate-800 ml-2">ที่อยู่จัดส่ง</Text>
                  </View>
                  <TouchableOpacity onPress={() => router.push('/account/edit-address')}>
                    <Text className="font-ibm-bold text-[11px] text-[#5b8c4d]">แก้ไขที่อยู่</Text>
                  </TouchableOpacity>
                </View>
                {isAddressLoading ? (
                  <ActivityIndicator size="small" color="#5b8c4d" />
                ) : shippingAddress ? (
                  <Text className="font-ibm text-xs text-slate-600 leading-5">{shippingAddress}</Text>
                ) : (
                  <Text className="font-ibm text-xs text-red-500 leading-5">ยังไม่มีที่อยู่จัดส่ง กรุณาเพิ่มที่อยู่ก่อนสั่งซื้อ</Text>
                )}
              </View>
            )}
          </ScrollView>

          <View className="bg-white border-t border-slate-100 px-4 pt-3 pb-8">
            <View className="flex-row justify-between mb-1">
              <Text className="font-ibm text-slate-500 text-xs">ยอดรวมสินค้า</Text>
              <Text className="font-ibm-bold text-slate-700 text-xs">฿{subtotal.toLocaleString()}</Text>
            </View>
            {appliedPromo && (
              <View className="flex-row justify-between mb-1">
                <Text className="font-ibm text-slate-500 text-xs">ส่วนลด ({appliedPromo.code})</Text>
                <Text className="font-ibm-bold text-red-500 text-xs">-฿{discount.toLocaleString()}</Text>
              </View>
            )}
            <View className="flex-row justify-between mb-1">
              <Text className="font-ibm text-slate-500 text-xs">
                ค่าส่ง{deliveryMethod === 'home' && sellerCount > 0 ? ` (${sellerCount} ร้าน)` : ''}
              </Text>
              <Text className="font-ibm-bold text-slate-700 text-xs">
                {deliveryMethod === 'home' ? `฿${shippingTotal.toLocaleString()}` : 'ฟรี'}
              </Text>
            </View>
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
                  <FontAwesome name="qrcode" size={14} color="white" />
                  <Text className="font-ibm-bold text-white text-sm ml-2">ชำระเงินด้วย QR พร้อมเพย์</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </>
      )}
    </View>
  );
}
