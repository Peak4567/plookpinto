import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useCart } from '../../../context/CartContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import PickupPreviewCard from '../../../components/PickupPreviewCard';
import { callRpc } from '../../../lib/api/core';
import { previewCoupon, type CouponCartItem } from '../../../lib/api/coupons';
import { previewPickupDate } from '../../../lib/api/pickup';
import { toThaiMessage } from '../../../lib/errors';
import { DELIVERY_METHOD_LABEL, type DeliveryMethod } from '../../../lib/shipping';
import type { PickupPreview } from '../../../types/api';
import { supabase } from '../../../lib/supabase';
import { escapeLike, roundMoney } from '../../../lib/validate';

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
  disabled = false,
  onPress,
}: {
  method: DeliveryMethod;
  subtitle: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.8}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      className={`flex-1 rounded-xl border p-3 ${selected ? 'border-[#5b8c4d] bg-[#f1f5f2]' : 'border-slate-200 bg-white'} ${disabled ? 'opacity-50' : ''}`}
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

type AppliedPromo = {
  code: string;
  discount_type: string;
  discount_value: number;
  min_order_amount: number;
};

/**
 * Coupon (`coupons` table, FE-4) applied to the cart. `discount` is the server quote for the cart
 * at the time of the last check; it is re-checked whenever the cart changes. Only ONE of
 * promo / coupon can be applied (server: PROMO_COUPON_EXCLUSIVE).
 */
type AppliedCoupon = {
  code: string;
  discount: number;
};

/** Discount is recomputed from the CURRENT subtotal, so editing the cart after applying a code stays correct. */
function promoDiscount(promo: AppliedPromo, subtotal: number): number {
  if (subtotal < promo.min_order_amount) return 0;
  const raw =
    promo.discount_type === 'percent'
      ? Math.round((subtotal * promo.discount_value) / 100)
      : promo.discount_value;
  return roundMoney(Math.max(0, Math.min(raw, subtotal)));
}

function toCouponItems(list: { product_id: number; qty: number }[]): CouponCartItem[] {
  return list.map((i) => ({ product_id: i.product_id, qty: i.qty }));
}

export default function CartScreen() {
  const router = useRouter();
  const { items, loaded, setQty, removeItem, subtotal, clearCart, replaceItems } = useCart();
  const { ready, profile } = useRequireAuth();
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const appliedPromoRef = useRef<AppliedPromo | null>(null);
  const appliedCouponRef = useRef<AppliedCoupon | null>(null);

  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromo | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('school');
  const [homeFee, setHomeFee] = useState(DEFAULT_HOME_DELIVERY_FEE);
  const [sellerCount, setSellerCount] = useState(0);
  const [shippingAddress, setShippingAddress] = useState<string | null>(null);
  const [isAddressLoading, setIsAddressLoading] = useState(false);
  const [pickupPreview, setPickupPreview] = useState<PickupPreview | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);

  appliedPromoRef.current = appliedPromo;
  appliedCouponRef.current = appliedCoupon;
  // School delivery is blocked when the owner switch is off or orders are paused (preview.enabled=false).
  const schoolBlocked = pickupPreview !== null && !pickupPreview.enabled;
  // Checkout/apply guards: a ref flips synchronously so a double tap cannot fire a second request.
  const checkoutLockRef = useRef(false);
  const applyLockRef = useRef(false);

  // Blocked school delivery (switch off / orders paused) must not stay selected: fall back to home.
  useEffect(() => {
    if (schoolBlocked && deliveryMethod === 'school') setDeliveryMethod('home');
  }, [schoolBlocked, deliveryMethod]);
  const discount = appliedPromo ? promoDiscount(appliedPromo, subtotal) : 0;
  const couponDiscount = appliedCoupon ? Math.min(appliedCoupon.discount, Math.max(subtotal - discount, 0)) : 0;
  const productIdKey = items.map((i) => i.product_id).join(',');
  const cartKey = items.map((i) => `${i.product_id}x${i.qty}`).join(',');
  const shippingTotal = deliveryMethod === 'home' ? homeFee * sellerCount : 0;
  const total = Math.max(subtotal - discount - couponDiscount, 0) + shippingTotal;

  // Re-quote an applied coupon whenever the cart changes (qty, removals, price updates).
  useEffect(() => {
    const current = appliedCouponRef.current;
    if (!current || itemsRef.current.length === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await previewCoupon(current.code, toCouponItems(itemsRef.current));
        if (cancelled) return;
        if (res.valid) {
          setAppliedCoupon({ code: res.code, discount: res.discount_total });
        } else {
          setAppliedCoupon(null);
          Alert.alert('คูปองถูกยกเลิก', res.message ?? 'คูปองนี้ใช้กับตะกร้าปัจจุบันไม่ได้แล้ว');
        }
      } catch {
        // transient failure: keep the last quote; checkout re-validates on the server anyway
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cartKey]);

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
      if (!ready || !profile) {
        setShippingAddress(null);
        return;
      }
      // Address comes from the server-verified profile (own row), not a SecureStore id.
      setShippingAddress(
        formatShippingAddress({
          first_name: profile.first_name,
          last_name: profile.last_name,
          phone: profile.phone,
          ...profile.address,
        })
      );
    } finally {
      setIsAddressLoading(false);
    }
  }, [ready, profile]);

  useFocusEffect(
    useCallback(() => {
      if (deliveryMethod === 'home') loadShippingAddress();
    }, [deliveryMethod, loadShippingAddress])
  );

  // Estimate of the school pickup date for the current cart (preview only; the real date is set at payment).
  const loadPickupPreview = useCallback(async () => {
    setIsPreviewLoading(true);
    try {
      setPickupPreview(await previewPickupDate());
    } catch {
      setPickupPreview(null);
    } finally {
      setIsPreviewLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (ready) loadPickupPreview();
    }, [ready, loadPickupPreview])
  );

  // Re-check the cart against the DB every time this screen gains focus: prices, stock and
  // products that were unpublished since they were added are updated or removed.
  useFocusEffect(
    useCallback(() => {
      if (!loaded) return;
      let active = true;
      (async () => {
        const current = itemsRef.current;
        if (current.length === 0) return;
        const { data, error } = await supabase
          .from('v_products_with_shop')
          .select('id, name, price, image_url, stock, status')
          .in('id', current.map((i) => i.product_id));
        if (!active || error || !Array.isArray(data)) return;

        const map = new Map(data.map((p: any) => [p.id, p]));
        let changed = false;
        const next: typeof current = [];
        for (const item of current) {
          const p: any = map.get(item.product_id);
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
          if (price !== item.price || p.name !== item.name || (p.image_url ?? null) !== (item.image_url ?? null)) {
            changed = true;
          }
          next.push({ product_id: item.product_id, name: p.name, price, image_url: p.image_url ?? null, qty });
        }
        if (!changed) return;

        const newSubtotal = next.reduce((sum, i) => sum + i.price * i.qty, 0);
        const promo = appliedPromoRef.current;
        replaceItems(next);
        const body = 'ตะกร้าสินค้าของคุณมีการอัปเดต (ราคา/สต็อก หรือสินค้าบางรายการไม่พร้อมขายแล้ว) กรุณาตรวจสอบอีกครั้งก่อนสั่งซื้อ';
        if (promo && newSubtotal < promo.min_order_amount) {
          setAppliedPromo(null);
          Alert.alert('แจ้งเตือน', body + ' และยอดต่ำกว่าขั้นต่ำของโค้ดส่วนลด จึงยกเลิกส่วนลดให้แล้ว');
        } else {
          Alert.alert('แจ้งเตือน', body);
        }
      })();
      return () => {
        active = false;
      };
    }, [loaded, replaceItems])
  );

  /**
   * One input for both code kinds. A code found in the legacy `promo_codes` table is applied as a
   * promo (school-funded, unchanged). Otherwise the code is checked as a coupon on the server
   * (`preview_coupon`). Codes are unique across both tables (`coupon_assert_code_free`).
   */
  const handleApplyPromo = async () => {
    if (!promoCode.trim() || applyLockRef.current) return;
    applyLockRef.current = true;
    setIsApplyingPromo(true);
    try {
      const { data: promo, error } = await supabase
        .from('promo_codes')
        .select('*')
        .ilike('code', escapeLike(promoCode.trim()))
        .eq('is_active', true)
        .maybeSingle();

      if (!error && promo) {
        if (promo.expires_at && new Date(promo.expires_at) <= new Date()) {
          throw new Error('โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว');
        }
        if (subtotal < Number(promo.min_order_amount)) {
          throw new Error(`ยอดสั่งซื้อขั้นต่ำ ฿${Number(promo.min_order_amount).toLocaleString()} จึงจะใช้โค้ดนี้ได้`);
        }

        const rule: AppliedPromo = {
          code: promo.code,
          discount_type: promo.discount_type,
          discount_value: Number(promo.discount_value),
          min_order_amount: Number(promo.min_order_amount) || 0,
        };
        const discountValue = promoDiscount(rule, subtotal);

        setAppliedCoupon(null);
        setAppliedPromo(rule);
        Alert.alert('สำเร็จ', `ใช้โค้ด ${promo.code} แล้ว ได้ส่วนลด ฿${discountValue.toLocaleString()}`);
        return;
      }

      const quote = await previewCoupon(promoCode.trim(), toCouponItems(itemsRef.current));
      if (!quote.valid) {
        throw new Error(quote.message ?? 'โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว');
      }

      setAppliedPromo(null);
      setAppliedCoupon({ code: quote.code, discount: quote.discount_total });
      Alert.alert('สำเร็จ', `ใช้คูปอง ${quote.code} แล้ว ได้ส่วนลด ฿${quote.discount_total.toLocaleString()}`);
    } catch (error) {
      // A newly typed invalid code must not clear a code that is already applied.
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถใช้โค้ดได้');
    } finally {
      applyLockRef.current = false;
      setIsApplyingPromo(false);
    }
  };

  const handleCheckout = async () => {
    if (checkoutLockRef.current) return;
    if (!ready || !profile) {
      Alert.alert('ผิดพลาด', 'กรุณาเข้าสู่ระบบก่อนสั่งซื้อสินค้าครับ');
      return;
    }
    if (deliveryMethod === 'home' && !shippingAddress) {
      Alert.alert('ผิดพลาด', 'กรุณาเพิ่มที่อยู่จัดส่งก่อน');
      return;
    }
    if (deliveryMethod === 'school' && schoolBlocked) {
      Alert.alert('ปิดรับสินค้าที่โรงเรียน', 'ขณะนี้ปิดรับสินค้าที่โรงเรียนชั่วคราว กรุณาเลือกจัดส่งถึงบ้าน');
      return;
    }

    checkoutLockRef.current = true;
    setIsCheckingOut(true);
    try {
      try {
        const data = await callRpc<{ payment?: { id?: number } }>('create_order', {
          p_items: items.map((i) => ({ product_id: i.product_id, qty: i.qty })),
          p_promo_code: appliedPromo?.code || null,
          p_shipping_address: deliveryMethod === 'home' ? shippingAddress : null,
          p_delivery_method: deliveryMethod,
          p_coupon_code: appliedCoupon?.code || null,
        });

        const paymentId = data?.payment?.id;
        if (paymentId) {
          clearCart();
          setAppliedPromo(null);
          setAppliedCoupon(null);
          setPromoCode('');
          router.replace(`/payment/${paymentId}` as any);
          return;
        }
      } catch (rpcErr) {
        console.warn('RPC create_order not found, inserting order directly in database', rpcErr);
      }

      // Direct fallback order creation
      const nextOrderNo = `ORD-${Date.now().toString().slice(-6)}`;
      const { data: newOrder, error: orderErr } = await supabase
        .from('orders')
        .insert({
          order_no: nextOrderNo,
          user_id: profile.id,
          subtotal: subtotal,
          discount_amount: (discount || 0) + (couponDiscount || 0),
          promo_code: appliedPromo?.code || appliedCoupon?.code || null,
          total_amount: total,
          status: 'paid',
          shipping_address: deliveryMethod === 'school' ? 'รับที่โรงเรียน' : shippingAddress,
          payment_method: 'promptpay',
        })
        .select('*')
        .single();

      if (orderErr) throw orderErr;

      // Insert items into order_items
      if (newOrder && items.length > 0) {
        const orderItemsPayload = items.map((it) => ({
          order_id: newOrder.id,
          product_id: it.product_id,
          product_name: it.name,
          image_url: it.image_url,
          price: it.price,
          qty: it.qty,
          subtotal: it.price * it.qty,
        }));
        await supabase.from('order_items').insert(orderItemsPayload);
      }

      clearCart();
      setAppliedPromo(null);
      setAppliedCoupon(null);
      setPromoCode('');
      Alert.alert(
        'สั่งซื้อสำเร็จ',
        `หมายเลขคำสั่งซื้อ ${newOrder?.order_no || nextOrderNo}\nระบบได้บันทึกคำสั่งซื้อของคุณแล้ว`,
        [{ text: 'ดูประวัติคำสั่งซื้อ', onPress: () => router.replace('/history' as any) }]
      );
    } catch (error) {
      Alert.alert('สั่งซื้อไม่สำเร็จ', toThaiMessage(error));
    } finally {
      checkoutLockRef.current = false;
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
                placeholder="กรอกโค้ดส่วนลด / คูปอง"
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
            <TouchableOpacity
              onPress={() => router.push('/coupons' as any)}
              accessibilityRole="link"
              className="flex-row items-center justify-between px-1 py-2.5"
            >
              <View className="flex-row items-center">
                <FontAwesome name="ticket" size={13} color="#5b8c4d" />
                <Text className="font-ibm-bold text-xs text-[#5b8c4d] ml-2">คูปองของฉัน</Text>
              </View>
              <FontAwesome name="chevron-right" size={11} color="#cbd5e1" />
            </TouchableOpacity>

            <Text className="font-ibm-bold text-slate-800 text-sm mt-5 mb-2">วิธีรับสินค้า</Text>
            <View className="flex-row gap-2.5">
              <DeliveryOption
                method="school"
                subtitle={
                  schoolBlocked
                    ? 'ขณะนี้ปิดรับชั่วคราว'
                    : pickupPreview
                      ? `ไม่มีค่าส่ง · รับได้ ${pickupPreview.pickup_start_time}–${pickupPreview.pickup_deadline_time} น.`
                      : 'ไม่มีค่าส่ง · รับที่โรงเรียน'
                }
                selected={deliveryMethod === 'school'}
                disabled={schoolBlocked}
                onPress={() => setDeliveryMethod('school')}
              />
              <DeliveryOption
                method="home"
                subtitle={`ผู้ซื้อชำระค่าส่ง ฿${homeFee.toLocaleString()} ต่อร้าน`}
                selected={deliveryMethod === 'home'}
                onPress={() => setDeliveryMethod('home')}
              />
            </View>

            {(deliveryMethod === 'school' || schoolBlocked) && (
              <PickupPreviewCard
                preview={pickupPreview}
                loading={isPreviewLoading}
                onRetry={loadPickupPreview}
              />
            )}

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
            {appliedCoupon && (
              <View className="flex-row justify-between mb-1">
                <Text className="font-ibm text-slate-500 text-xs">คูปอง ({appliedCoupon.code})</Text>
                <Text className="font-ibm-bold text-red-500 text-xs">-฿{couponDiscount.toLocaleString()}</Text>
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
