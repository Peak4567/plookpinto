import { FontAwesome } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useCart } from '../../../context/CartContext';
import { createOrderV2 } from '../../../lib/api/orders';
import { ApiError } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { supabase } from '../../../lib/supabase';
import { roundMoney } from '../../../lib/validate';

interface PromoRow {
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  min_order_amount: number;
}

type PaymentMethod = 'wallet' | 'promptpay';

export default function CartScreen() {
  const router = useRouter();
  const { items, loaded, setQty, removeItem, subtotal, clearCart, replaceItems } = useCart();
  const { profile } = useAuth();

  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoRow | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('wallet');
  const isCheckingOutRef = useRef(false);

  // Idempotency key for create_order_v2 (idempotent on (user, client_request_id) — E.4). It is kept
  // stable across retries of the SAME cart, and regenerated whenever the cart contents (items/qty),
  // payment method or promo code change, so a stale key is never reused for a different order.
  const clientRequestIdRef = useRef<string>(Crypto.randomUUID());
  const checkoutSignature = JSON.stringify([
    paymentMethod,
    appliedPromo?.code ?? null,
    items.map((i) => [i.product_id, i.qty]),
  ]);
  useEffect(() => {
    clientRequestIdRef.current = Crypto.randomUUID();
  }, [checkoutSignature]);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const appliedPromoRef = useRef(appliedPromo);
  appliedPromoRef.current = appliedPromo;

  const walletBalance = profile?.wallet_balance ?? 0;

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
    if (appliedPromo.discount_type === 'percent') {
      // Mirrors create_order_v2: v_discount := round(v_subtotal * discount_value / 100, 2).
      // Work in integer satang to avoid float drift; numeric round() is half away from zero.
      const subtotalSatang = Math.round(subtotal * 100);
      const rawSatang = (subtotalSatang * Number(appliedPromo.discount_value)) / 100;
      const roundedSatang = Math.sign(rawSatang) * Math.round(Math.abs(rawSatang) + 1e-9);
      return Math.min(roundedSatang / 100, subtotal);
    }
    return Math.min(roundMoney(Number(appliedPromo.discount_value)), subtotal);
  }, [appliedPromo, subtotal]);

  // ถ้ายอดรวมลดต่ำกว่าขั้นต่ำของโค้ด ให้ยกเลิกโค้ดอัตโนมัติ
  useEffect(() => {
    if (appliedPromo && subtotal < appliedPromo.min_order_amount) {
      setAppliedPromo(null);
      Alert.alert('แจ้งเตือน', 'ยอดสั่งซื้อต่ำกว่าขั้นต่ำที่กำหนด จึงยกเลิกส่วนลดให้แล้ว');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal]);

  // Same value the server charges (2 decimals). Used for display AND the wallet pre-check.
  const total = roundMoney(Math.max(subtotal - discount, 0));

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

  const handleCheckout = async () => {
    if (isCheckingOutRef.current) return;
    if (!profile) {
      Alert.alert('ผิดพลาด', 'กรุณาเข้าสู่ระบบก่อนสั่งซื้อสินค้าครับ');
      return;
    }
    if (paymentMethod === 'wallet' && walletBalance < total) {
      Alert.alert('ยอดเงินไม่พอ', 'ยอดเงินใน MyWallet ไม่เพียงพอ กรุณาเติมเงินหรือเลือกชำระผ่านพร้อมเพย์แทน');
      return;
    }

    isCheckingOutRef.current = true;
    setIsCheckingOut(true);

    try {
      const { order } = await createOrderV2({
        p_items: itemsRef.current.map((i) => ({ product_id: i.product_id, qty: i.qty })),
        p_promo_code: appliedPromo?.code || null,
        p_payment_method: paymentMethod,
        p_client_request_id: clientRequestIdRef.current,
      });

      clearCart();
      setAppliedPromo(null);
      setPromoCode('');
      // Reset for the next checkout attempt now that this one succeeded.
      clientRequestIdRef.current = Crypto.randomUUID();

      if (order.payment_method === 'promptpay' && order.status === 'awaiting_payment') {
        router.replace(`/order/pay/${order.id}` as any);
      } else {
        router.replace('/history');
        Alert.alert('สั่งซื้อสำเร็จ', `เลขที่ ${order.order_no}`);
      }
    } catch (error) {
      const message = toThaiMessage(error);
      if (error instanceof ApiError && error.code === 'ADDRESS_REQUIRED') {
        Alert.alert('ยังไม่มีที่อยู่จัดส่ง', 'กรุณาเพิ่มที่อยู่จัดส่งก่อนทำการสั่งซื้อ', [
          { text: 'ยกเลิก', style: 'cancel' },
          { text: 'ไปเพิ่มที่อยู่', onPress: () => router.push('/account/edit-address') },
        ]);
      } else {
        Alert.alert('สั่งซื้อไม่สำเร็จ', message);
      }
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

            <View className="bg-white rounded-xl border border-slate-200 p-3 flex-row items-center mt-1 mb-4">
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

            <Text className="font-ibm-bold text-sm text-slate-800 mb-2">ช่องทางชำระเงิน</Text>
            <TouchableOpacity
              onPress={() => setPaymentMethod('wallet')}
              className={`bg-white rounded-xl border p-3.5 mb-2.5 flex-row items-center ${
                paymentMethod === 'wallet' ? 'border-[#5b8c4d]' : 'border-slate-200'
              }`}
            >
              <View
                className={`w-9 h-9 rounded-full items-center justify-center ${
                  paymentMethod === 'wallet' ? 'bg-[#e2edd9]' : 'bg-slate-100'
                }`}
              >
                <FontAwesome name="credit-card" size={14} color={paymentMethod === 'wallet' ? '#5b8c4d' : '#94a3b8'} />
              </View>
              <View className="flex-1 ml-3">
                <Text className="font-ibm-bold text-sm text-slate-800">MyWallet</Text>
                <Text className="font-ibm text-xs text-slate-400 mt-0.5">
                  ยอดคงเหลือ ฿{walletBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </Text>
              </View>
              <FontAwesome
                name={paymentMethod === 'wallet' ? 'dot-circle-o' : 'circle-o'}
                size={18}
                color={paymentMethod === 'wallet' ? '#5b8c4d' : '#cbd5e1'}
              />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setPaymentMethod('promptpay')}
              className={`bg-white rounded-xl border p-3.5 flex-row items-center ${
                paymentMethod === 'promptpay' ? 'border-[#5b8c4d]' : 'border-slate-200'
              }`}
            >
              <View
                className={`w-9 h-9 rounded-full items-center justify-center ${
                  paymentMethod === 'promptpay' ? 'bg-[#e2edd9]' : 'bg-slate-100'
                }`}
              >
                <FontAwesome name="qrcode" size={14} color={paymentMethod === 'promptpay' ? '#5b8c4d' : '#94a3b8'} />
              </View>
              <View className="flex-1 ml-3">
                <Text className="font-ibm-bold text-sm text-slate-800">พร้อมเพย์ (PromptPay)</Text>
                <Text className="font-ibm text-xs text-slate-400 mt-0.5">สแกน QR แล้วแนบสลิปเพื่อยืนยัน</Text>
              </View>
              <FontAwesome
                name={paymentMethod === 'promptpay' ? 'dot-circle-o' : 'circle-o'}
                size={18}
                color={paymentMethod === 'promptpay' ? '#5b8c4d' : '#cbd5e1'}
              />
            </TouchableOpacity>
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
                  <FontAwesome name={paymentMethod === 'wallet' ? 'credit-card' : 'qrcode'} size={14} color="white" />
                  <Text className="font-ibm-bold text-white text-sm ml-2">
                    {paymentMethod === 'wallet' ? 'ชำระเงินผ่าน MyWallet' : 'สั่งซื้อและชำระผ่านพร้อมเพย์'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </>
      )}
    </View>
  );
}
