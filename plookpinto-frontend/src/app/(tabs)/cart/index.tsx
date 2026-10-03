import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useCart } from '../../../context/CartContext';
import { supabase } from '../../../lib/supabase';
import { getSession } from '../../../lib/session';

interface PromoRow {
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  min_order_amount: number;
}

export default function CartScreen() {
  const router = useRouter();
  const { items, loaded, setQty, removeItem, subtotal, clearCart, replaceItems } = useCart();

  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoRow | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const isCheckingOutRef = useRef(false);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const appliedPromoRef = useRef(appliedPromo);
  appliedPromoRef.current = appliedPromo;

  // ตรวจสอบตะกร้าใหม่ทุกครั้งที่กลับมาหน้านี้ (ราคา/สต็อก/สินค้าถูกถอดออก)
  // รอให้ตะกร้าโหลดจาก storage เสร็จก่อน (loaded) เพื่อไม่ให้ทำงานด้วยข้อมูลเปล่า/ซ้ำ
  useFocusEffect(
    useCallback(() => {
      if (!loaded) return;
      let active = true;
      (async () => {
        const currentItems = itemsRef.current;
        if (currentItems.length === 0) return;
        const ids = currentItems.map((i) => i.product_id);
        const { data, error } = await supabase
          .from('v_products_with_shop')
          .select('id, name, price, image_url, stock, status')
          .in('id', ids);
        if (!active || error || !Array.isArray(data)) return;

        const map = new Map(data.map((p: any) => [p.id, p]));
        let changed = false;
        const next: typeof currentItems = [];
        for (const item of currentItems) {
          const p = map.get(item.product_id);
          if (!p || (p.status && p.status !== 'อนุมัติ')) {
            changed = true;
            continue;
          }
          let qty = item.qty;
          if (typeof p.stock === 'number' && p.stock < qty) {
            qty = Math.max(0, Math.floor(p.stock));
            changed = true;
          }
          if (qty <= 0) {
            changed = true;
            continue;
          }
          const price = Number(p.price);
          if (price !== item.price || p.name !== item.name || p.image_url !== item.image_url) {
            changed = true;
          }
          next.push({ product_id: item.product_id, name: p.name, price, image_url: p.image_url, qty });
        }

        if (changed) {
          const newSubtotal = next.reduce((sum, i) => sum + i.price * i.qty, 0);
          const currentPromo = appliedPromoRef.current;
          replaceItems(next);
          if (currentPromo && newSubtotal < currentPromo.min_order_amount) {
            setAppliedPromo(null);
            Alert.alert(
              'แจ้งเตือน',
              'ตะกร้าสินค้าของคุณมีการอัปเดต (ราคา/สต็อก หรือสินค้าบางรายการไม่พร้อมขายแล้ว) และยอดสั่งซื้อต่ำกว่าขั้นต่ำที่กำหนด จึงยกเลิกส่วนลดให้แล้ว กรุณาตรวจสอบอีกครั้งก่อนสั่งซื้อ'
            );
          } else {
            Alert.alert('แจ้งเตือน', 'ตะกร้าสินค้าของคุณมีการอัปเดต (ราคา/สต็อก หรือสินค้าบางรายการไม่พร้อมขายแล้ว) กรุณาตรวจสอบอีกครั้งก่อนสั่งซื้อ');
          }
        }
      })();
      return () => {
        active = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loaded])
  );

  const discount = useMemo(() => {
    if (!appliedPromo) return 0;
    if (subtotal < appliedPromo.min_order_amount) return 0;
    const raw =
      appliedPromo.discount_type === 'percent'
        ? Math.round((subtotal * Number(appliedPromo.discount_value)) / 100)
        : Number(appliedPromo.discount_value);
    return Math.min(raw, subtotal);
  }, [appliedPromo, subtotal]);

  // ถ้ายอดรวมลดต่ำกว่าขั้นต่ำของโค้ด ให้ยกเลิกโค้ดอัตโนมัติ
  useEffect(() => {
    if (appliedPromo && subtotal < appliedPromo.min_order_amount) {
      setAppliedPromo(null);
      Alert.alert('แจ้งเตือน', 'ยอดสั่งซื้อต่ำกว่าขั้นต่ำที่กำหนด จึงยกเลิกส่วนลดให้แล้ว');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal]);

  const total = Math.max(subtotal - discount, 0);

  const handleApplyPromo = async () => {
    const code = promoCode.trim().toUpperCase();
    if (!code) return;
    setIsApplyingPromo(true);
    try {
      const { data: promo, error } = await supabase
        .from('promo_codes')
        .select('code, discount_type, discount_value, min_order_amount, is_active, expires_at')
        .eq('code', code)
        .eq('is_active', true)
        .maybeSingle();

      if (error || !promo) throw new Error('โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว');
      if (promo.expires_at && new Date(promo.expires_at) <= new Date()) {
        throw new Error('โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว');
      }
      if (subtotal < Number(promo.min_order_amount)) {
        throw new Error(`ยอดสั่งซื้อขั้นต่ำ ฿${Number(promo.min_order_amount).toLocaleString()} จึงจะใช้โค้ดนี้ได้`);
      }

      setAppliedPromo({
        code: promo.code,
        discount_type: promo.discount_type,
        discount_value: Number(promo.discount_value),
        min_order_amount: Number(promo.min_order_amount),
      });
      Alert.alert('สำเร็จ', `ใช้โค้ด ${promo.code} แล้ว`);
    } catch (error) {
      setAppliedPromo(null);
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถใช้โค้ดได้');
    } finally {
      setIsApplyingPromo(false);
    }
  };

  const buildShippingAddress = async (userId: string): Promise<string | null> => {
    const { data: user, error } = await supabase
      .from('users')
      .select('house_number, village, soi, road, sub_district, district, province, postal_code')
      .eq('id', Number(userId))
      .maybeSingle();

    if (error || !user) return null;
    if (!user.house_number || !user.sub_district || !user.district || !user.province) return null;

    const parts = [
      `บ้านเลขที่ ${user.house_number}`,
      user.village ? `หมู่บ้าน ${user.village}` : null,
      user.soi ? `ซอย ${user.soi}` : null,
      user.road ? `ถนน ${user.road}` : null,
      `ตำบล${user.sub_district}`,
      `อำเภอ${user.district}`,
      `จังหวัด${user.province}`,
      user.postal_code || null,
    ].filter(Boolean);

    return parts.join(' ');
  };

  const handleCheckout = async () => {
    if (isCheckingOutRef.current) return;
    isCheckingOutRef.current = true;
    setIsCheckingOut(true);

    try {
      const session = await getSession();
      if (!session) {
        Alert.alert('ผิดพลาด', 'กรุณาเข้าสู่ระบบก่อนสั่งซื้อสินค้าครับ');
        return;
      }

      const shippingAddress = await buildShippingAddress(session.userId);
      if (!shippingAddress) {
        Alert.alert('ยังไม่มีที่อยู่จัดส่ง', 'กรุณาเพิ่มที่อยู่จัดส่งก่อนทำการสั่งซื้อ', [
          { text: 'ยกเลิก', style: 'cancel' },
          { text: 'ไปเพิ่มที่อยู่', onPress: () => router.push('/account/edit-address') },
        ]);
        return;
      }

      const { data, error } = await supabase.rpc('create_order', {
        p_user_id: Number(session.userId),
        p_items: itemsRef.current.map((i) => ({ product_id: i.product_id, qty: i.qty })),
        p_promo_code: appliedPromo?.code || null,
        p_shipping_address: shippingAddress,
      });
      if (error) throw new Error(error.message);

      const orderNo = data?.order?.order_no;
      clearCart();
      setAppliedPromo(null);
      setPromoCode('');
      router.replace('/history');
      Alert.alert('สั่งซื้อสำเร็จ', orderNo ? `เลขที่ ${orderNo}` : 'คำสั่งซื้อของคุณถูกบันทึกแล้ว');
    } catch (error) {
      Alert.alert('สั่งซื้อไม่สำเร็จ', error instanceof Error ? error.message : 'เกิดข้อผิดพลาด');
    } finally {
      isCheckingOutRef.current = false;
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
          </ScrollView>

          <View className="bg-white border-t border-slate-100 px-4 pt-3 pb-8">
            <View className="flex-row justify-between mb-1">
              <Text className="font-ibm text-slate-500 text-xs">ยอดรวมสินค้า</Text>
              <Text className="font-ibm-bold text-slate-700 text-xs">฿{subtotal.toLocaleString()}</Text>
            </View>
            {appliedPromo && discount > 0 && (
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
    </View>
  );
}
