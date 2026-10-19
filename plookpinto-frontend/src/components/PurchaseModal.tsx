import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useAuth } from '../context/AuthContext';
import { API_BASE_URL } from '../lib/api';
import { supabase } from '../lib/supabase';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

export interface PurchaseProduct {
  id: number;
  name: string;
  price: number;
  image_url?: string | null;
  shop_name?: string;
  stock?: number;
}

interface PurchaseModalProps {
  visible: boolean;
  product: PurchaseProduct | null;
  initialQty?: number;
  onClose: () => void;
  onSuccess?: (order: any) => void;
}

type PurchaseStep = 'confirm' | 'pending' | 'success';
type PaymentMethodKey = 'promptpay' | 'kbank' | 'scb' | 'ktb' | 'bbl' | 'truemoney' | 'wallet';

interface BankOption {
  key: PaymentMethodKey;
  name: string;
  shortName: string;
  color: string;
  accountNo: string;
  accountName: string;
}

const BANK_OPTIONS: BankOption[] = [
  {
    key: 'kbank',
    name: 'ธนาคารกสิกรไทย (K PLUS)',
    shortName: 'KBank',
    color: '#137e44',
    accountNo: '089-1-23456-7',
    accountName: 'บจก. ปลูกปิ่นโต',
  },
  {
    key: 'scb',
    name: 'ธนาคารไทยพาณิชย์ (SCB Easy)',
    shortName: 'SCB',
    color: '#4e2a84',
    accountNo: '456-1-78901-2',
    accountName: 'บจก. ปลูกปิ่นโต',
  },
  {
    key: 'ktb',
    name: 'ธนาคารกรุงไทย (Krungthai NEXT)',
    shortName: 'KTB',
    color: '#00a5e5',
    accountNo: '789-0-12345-6',
    accountName: 'บจก. ปลูกปิ่นโต',
  },
  {
    key: 'bbl',
    name: 'ธนาคารกรุงเทพ (Bualuang mBanking)',
    shortName: 'BBL',
    color: '#1e3a8a',
    accountNo: '321-4-56789-0',
    accountName: 'บจก. ปลูกปิ่นโต',
  },
];

const METHOD_NAMES: Record<PaymentMethodKey, string> = {
  promptpay: 'พร้อมเพย์ (PromptPay QR)',
  kbank: 'ธนาคารกสิกรไทย (KBank)',
  scb: 'ธนาคารไทยพาณิชย์ (SCB)',
  ktb: 'ธนาคารกรุงไทย (KTB)',
  bbl: 'ธนาคารกรุงเทพ (BBL)',
  truemoney: 'TrueMoney Wallet',
  wallet: 'MyWallet (กระเป๋าเงิน)',
};

export default function PurchaseModal({
  visible,
  product,
  initialQty = 1,
  onClose,
  onSuccess,
}: PurchaseModalProps) {
  const router = useRouter();
  const { profile } = useAuth();

  const [step, setStep] = useState<PurchaseStep>('confirm');
  const [qty, setQty] = useState(initialQty || 1);
  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discount: number } | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);

  // Payment channel states
  const [selectedChannel, setSelectedChannel] = useState<'promptpay' | 'bank' | 'truemoney' | 'wallet'>('promptpay');
  const [selectedBankKey, setSelectedBankKey] = useState<PaymentMethodKey>('kbank');

  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [createdOrder, setCreatedOrder] = useState<any>(null);

  const [isLoadingOrder, setIsLoadingOrder] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);

  // Address
  const userShippingAddress = [
    profile?.address?.house_number ? `บ้านเลขที่ ${profile.address.house_number}` : '',
    profile?.address?.village ? `${profile.address.village}` : '',
    profile?.address?.sub_district ? `ต.${profile.address.sub_district}` : '',
    profile?.address?.district ? `อ.${profile.address.district}` : '',
    profile?.address?.province ? `จ.${profile.address.province}` : '',
    profile?.address?.postal_code || '',
  ]
    .filter(Boolean)
    .join(' ') || (profile?.first_name ? `${profile.first_name} ${profile.last_name || ''}` : 'จัดส่งตรงถึงที่อยู่ของคุณ');

  // Reset modal state when product changes or modal opens
  useEffect(() => {
    if (visible && product) {
      setStep('confirm');
      setQty(initialQty > 0 ? initialQty : 1);
      setPromoCode('');
      setAppliedPromo(null);
      setCreatedOrder(null);
      setSelectedChannel('promptpay');
      setSelectedBankKey('kbank');
      fetchUserAndWallet();
    }
  }, [visible, product, initialQty]);

  const fetchUserAndWallet = async () => {
    try {
      let uid = profile?.id ? String(profile.id) : null;
      if (!uid) {
        uid = await SecureStore.getItemAsync('userId');
      }
      setUserId(uid);

      if (uid) {
        const res = await fetch(`${API_BASE_URL}/wallet/${uid}`);
        const data = await res.json();
        if (data.success && typeof data.balance === 'number') {
          setWalletBalance(data.balance);
        }
      }
    } catch {
      // ignore wallet fetch error
    }
  };

  if (!product) return null;

  const itemPrice = Number(product.price) || 0;
  const maxStock = typeof product.stock === 'number' && product.stock > 0 ? product.stock : 999;
  const subtotal = itemPrice * qty;
  const discount = appliedPromo?.discount || 0;
  const totalAmount = Math.max(subtotal - discount, 0);

  const handleApplyPromo = async () => {
    if (!promoCode.trim()) return;
    setIsApplyingPromo(true);
    try {
      const res = await fetch(`${API_BASE_URL}/promo-codes/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: promoCode.trim(), subtotal }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'ใช้โค้ดไม่สำเร็จ');
      setAppliedPromo({ code: data.promo.code, discount: data.discount });
      Alert.alert('สำเร็จ ✨', `ใช้โค้ด ${data.promo.code} แล้ว ได้รับส่วนลด ฿${data.discount.toLocaleString()}`);
    } catch (error) {
      setAppliedPromo(null);
      Alert.alert('แจ้งเตือน', error instanceof Error ? error.message : 'ไม่สามารถใช้โค้ดนี้ได้');
    } finally {
      setIsApplyingPromo(false);
    }
  };

  // Step 1 -> Step 2: Create Order in 'pending' status for direct payment
  const handleProceedToPayment = async () => {
    const activeUserId = userId || (profile?.id ? String(profile.id) : null);
    if (!activeUserId) {
      Alert.alert('กรุณาเข้าสู่ระบบ', 'กรุณาเข้าสู่ระบบก่อนทำการสั่งซื้อสินค้าครับ', [
        { text: 'ยกเลิก', style: 'cancel' },
        { text: 'ไปหน้าเข้าสู่ระบบ', onPress: () => { onClose(); router.push('/login'); } },
      ]);
      return;
    }

    if (qty > maxStock) {
      Alert.alert('สินค้าไม่เพียงพอ', `สินค้าคงเหลือเพียง ${maxStock} ชิ้น`);
      return;
    }

    setIsLoadingOrder(true);
    try {
      const res = await fetch(`${API_BASE_URL}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: activeUserId,
          items: [{ product_id: product.id, qty }],
          promo_code: appliedPromo?.code,
          status: 'pending',
          shipping_address: userShippingAddress,
          payment_method: selectedChannel === 'bank' ? selectedBankKey : selectedChannel,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'สร้างคำสั่งซื้อไม่สำเร็จ');
      }

      setCreatedOrder(data.order);
      await fetchUserAndWallet();
      setStep('pending');
    } catch (error) {
      // Fallback: direct Supabase insert if backend endpoint has network issue
      try {
        const nextOrderNo = `ORD-${Date.now().toString().slice(-6)}`;
        const { data: newOrder, error: orderErr } = await supabase
          .from('orders')
          .insert({
            order_no: nextOrderNo,
            user_id: Number(activeUserId),
            subtotal: subtotal,
            discount_amount: discount,
            promo_code: appliedPromo?.code || null,
            total_amount: totalAmount,
            status: 'pending',
            shipping_address: userShippingAddress,
            payment_method: 'promptpay',
          })
          .select('*')
          .single();

        if (orderErr) throw orderErr;
        setCreatedOrder(newOrder);
        setStep('pending');
      } catch (fallbackErr) {
        Alert.alert('เกิดข้อผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถสร้างคำสั่งซื้อได้');
      }
    } finally {
      setIsLoadingOrder(false);
    }
  };

  // Step 2 -> Step 3: Direct Payment (จำลองสแกน QR จ่ายเงินตรงได้ทันที ไม่ต้องเติมเงินเข้ากระเป๋า)
  const handleConfirmPay = async (overrideMethod?: PaymentMethodKey) => {
    const activeUserId = userId || (profile?.id ? String(profile.id) : null);
    if (!createdOrder?.id || !activeUserId) return;

    let finalMethod: PaymentMethodKey;
    if (overrideMethod) {
      finalMethod = overrideMethod;
    } else if (selectedChannel === 'bank') {
      finalMethod = selectedBankKey;
    } else {
      finalMethod = selectedChannel;
    }

    // Only validate wallet balance if user deliberately chooses 'wallet'
    if (finalMethod === 'wallet') {
      const currentOrderAmount = Number(createdOrder.total_amount || totalAmount);
      if (walletBalance !== null && walletBalance < currentOrderAmount) {
        Alert.alert(
          'ยอดเงินใน MyWallet ไม่พอ',
          `ยอดเงินคงเหลือ ฿${walletBalance.toLocaleString()} ไม่พอสำหรับชำระยอด ฿${currentOrderAmount.toLocaleString()}\n\nคุณสามารถเลือกชำระผ่าน PromptPay QR หรือ Mobile Banking เพื่อจ่ายเงินตรงได้ทันทีโดยไม่ต้องเติมเงิน`,
          [{ text: 'เลือกช่องทางสแกน QR', onPress: () => setSelectedChannel('promptpay') }]
        );
        return;
      }
    }

    setIsPaying(true);
    try {
      const res = await fetch(`${API_BASE_URL}/orders/${createdOrder.id}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: activeUserId,
          payment_method: finalMethod,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'การชำระเงินไม่สำเร็จ');
      }

      setCreatedOrder(data.order);
      setStep('success');
      if (onSuccess) onSuccess(data.order);
    } catch {
      // Fallback: direct Supabase status update if server API is unavailable
      try {
        await supabase
          .from('orders')
          .update({ status: 'paid', payment_method: finalMethod })
          .eq('id', createdOrder.id);

        setCreatedOrder({ ...createdOrder, status: 'paid', payment_method: finalMethod });
        setStep('success');
        if (onSuccess) onSuccess(createdOrder);
      } catch (err: any) {
        Alert.alert('การชำระเงินล้มเหลว', err?.message || 'เกิดข้อผิดพลาดในการยืนยันยอด');
      }
    } finally {
      setIsPaying(false);
    }
  };

  const handleCopy = (text: string, label: string) => {
    if (typeof navigator !== 'undefined' && (navigator as any).clipboard) {
      (navigator as any).clipboard.writeText(text).catch(() => {});
    }
    Alert.alert('คัดลอกแล้ว 📋', `คัดลอก${label}: ${text} เรียบร้อยแล้ว`);
  };

  const handleGoToViewGoods = () => {
    onClose();
    router.push('/history');
  };

  const handleCloseModal = () => {
    if (step === 'pending') {
      Alert.alert(
        'คำสั่งซื้อรอชำระเงิน',
        'คำสั่งซื้อของคุณถูกบันทึกไว้ในระบบ สามารถกลับมาชำระเงินได้ทุกเมื่อที่เมนู "ประวัติการสั่งซื้อ" ครับ',
        [
          { text: 'อยู่หน้านี้ต่อ', style: 'cancel' },
          { text: 'ปิดหน้าต่าง', onPress: onClose },
        ]
      );
    } else {
      onClose();
    }
  };

  const effectiveTotal = Number(createdOrder?.total_amount ?? totalAmount);
  const promptPayPayload = `00020101021229370016A000000677010111011301055670123455802TH5303764540${effectiveTotal.toFixed(
    2
  ).length.toString().padStart(2, '0')}${effectiveTotal.toFixed(2)}6304`;

  const selectedBank = BANK_OPTIONS.find((b) => b.key === selectedBankKey) || BANK_OPTIONS[0];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleCloseModal}
    >
      <View className="flex-1 justify-end bg-black/60">
        <View
          style={{ maxHeight: SCREEN_HEIGHT * 0.92 }}
          className="bg-white rounded-t-3xl overflow-hidden shadow-2xl"
        >
          {/* Header Bar */}
          <View className="flex-row items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 bg-white">
            <View className="flex-row items-center">
              <View className="w-8 h-8 rounded-full bg-[#eaf4e2] items-center justify-center mr-2.5">
                <FontAwesome
                  name={step === 'confirm' ? 'shopping-bag' : step === 'pending' ? 'qrcode' : 'check'}
                  size={14}
                  color="#5b8c4d"
                />
              </View>
              <Text className="font-ibm-bold text-slate-800 text-base">
                {step === 'confirm' && 'สั่งซื้อสินค้า & ชำระเงินตรง'}
                {step === 'pending' && 'สแกน QR ชำระเงินตรง'}
                {step === 'success' && 'ชำระเงินสำเร็จเรียบร้อย'}
              </Text>
            </View>

            <TouchableOpacity
              onPress={handleCloseModal}
              className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center active:bg-slate-200"
            >
              <FontAwesome name="times" size={14} color="#64748b" />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20 }}>
            {/* ─── STEP 1: CONFIRM PURCHASE & QUANTITY ─── */}
            {step === 'confirm' && (
              <>
                {/* Product Summary Card */}
                <View className="flex-row bg-[#f8faf8] border border-slate-200/80 rounded-2xl p-3 mb-4">
                  <View className="w-20 h-20 rounded-xl bg-slate-100 overflow-hidden mr-3">
                    {product.image_url ? (
                      <Image source={{ uri: product.image_url }} className="w-full h-full" resizeMode="cover" />
                    ) : (
                      <View className="w-full h-full items-center justify-center bg-slate-100">
                        <FontAwesome name="image" size={24} color="#cbd5e1" />
                      </View>
                    )}
                  </View>
                  <View className="flex-1 justify-between">
                    <View>
                      <Text className="font-ibm-bold text-slate-800 text-sm" numberOfLines={2}>
                        {product.name}
                      </Text>
                      <Text className="font-ibm text-slate-400 text-[11px] mt-0.5" numberOfLines={1}>
                        ร้านค้า: {product.shop_name || 'ร้านค้า PlookPinto'}
                      </Text>
                    </View>
                    <View className="flex-row items-baseline justify-between mt-1">
                      <Text className="font-ibm-bold text-[#5b8c4d] text-base">
                        ฿{itemPrice.toLocaleString()} / ชิ้น
                      </Text>
                      {typeof product.stock === 'number' && (
                        <Text className="font-ibm text-slate-400 text-[10px]">
                          สต็อก {product.stock} ชิ้น
                        </Text>
                      )}
                    </View>
                  </View>
                </View>

                {/* Direct Payment Highlight */}
                <View className="bg-emerald-50/90 border border-emerald-200 rounded-2xl p-3.5 mb-4 flex-row items-center">
                  <View className="w-9 h-9 rounded-xl bg-emerald-500/15 items-center justify-center mr-3">
                    <FontAwesome name="bolt" size={16} color="#059669" />
                  </View>
                  <View className="flex-1">
                    <View className="flex-row items-center">
                      <Text className="font-ibm-bold text-emerald-900 text-xs">
                        ระบบใหม่: สแกน QR CODE จ่ายโดยตรงได้ทันที
                      </Text>
                    </View>
                    <Text className="font-ibm text-emerald-700 text-[11px] mt-0.5">
                      ไม่ต้องเติมเงินเข้ากระเป๋าก่อน สามารถสแกนจ่ายผ่านแอปธนาคารใดก็ได้
                    </Text>
                  </View>
                </View>

                {/* Quantity Control Stepper */}
                <View className="bg-white border border-slate-200 rounded-2xl p-4 mb-4">
                  <View className="flex-row items-center justify-between">
                    <View>
                      <Text className="font-ibm-bold text-slate-800 text-xs">ปรับจำนวนสินค้า</Text>
                      <Text className="font-ibm text-slate-400 text-[10px] mt-0.5">
                        สูงสุด {maxStock} ชิ้น
                      </Text>
                    </View>
                    <View className="flex-row items-center">
                      <TouchableOpacity
                        onPress={() => setQty((prev) => Math.max(prev - 1, 1))}
                        disabled={qty <= 1}
                        className={`w-9 h-9 rounded-xl items-center justify-center border ${
                          qty <= 1 ? 'border-slate-200 bg-slate-50 opacity-40' : 'border-slate-300 bg-white'
                        }`}
                      >
                        <FontAwesome name="minus" size={12} color="#5b8c4d" />
                      </TouchableOpacity>

                      <View className="w-12 items-center justify-center">
                        <Text className="font-ibm-bold text-slate-800 text-base">{qty}</Text>
                      </View>

                      <TouchableOpacity
                        onPress={() => setQty((prev) => Math.min(prev + 1, maxStock))}
                        disabled={qty >= maxStock}
                        className={`w-9 h-9 rounded-xl items-center justify-center border ${
                          qty >= maxStock ? 'border-slate-200 bg-slate-50 opacity-40' : 'border-slate-300 bg-white'
                        }`}
                      >
                        <FontAwesome name="plus" size={12} color="#5b8c4d" />
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>

                {/* Shipping Address Preview */}
                <View className="bg-white border border-slate-200 rounded-2xl p-3.5 mb-4">
                  <View className="flex-row items-center justify-between mb-1.5">
                    <View className="flex-row items-center">
                      <FontAwesome name="map-marker" size={13} color="#5b8c4d" />
                      <Text className="font-ibm-bold text-slate-700 text-xs ml-1.5">ที่อยู่จัดส่ง</Text>
                    </View>
                    <TouchableOpacity onPress={() => { onClose(); router.push('/account/manage-account'); }}>
                      <Text className="text-[10px] font-ibm-bold text-[#5b8c4d]">แก้ไขที่อยู่</Text>
                    </TouchableOpacity>
                  </View>
                  <Text className="font-ibm text-slate-600 text-[11px] leading-4" numberOfLines={2}>
                    {userShippingAddress}
                  </Text>
                </View>

                {/* Promo Code Input */}
                <View className="bg-white border border-slate-200 rounded-2xl p-3 flex-row items-center mb-4">
                  <FontAwesome name="tag" size={14} color="#d97706" />
                  <TextInput
                    value={promoCode}
                    onChangeText={setPromoCode}
                    placeholder="กรอกโค้ดส่วนลด (เช่น PLOOK50)"
                    placeholderTextColor="#a0aec0"
                    autoCapitalize="characters"
                    className="flex-1 ml-2.5 font-ibm-bold text-xs text-slate-800 p-0"
                  />
                  <TouchableOpacity
                    onPress={handleApplyPromo}
                    disabled={isApplyingPromo}
                    className="bg-[#5b8c4d] rounded-xl px-3.5 py-2 active:bg-[#4a733e]"
                  >
                    {isApplyingPromo ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text className="font-ibm-bold text-white text-xs">ใช้โค้ด</Text>
                    )}
                  </TouchableOpacity>
                </View>

                {/* Price Breakdown */}
                <View className="bg-slate-50/90 rounded-2xl p-4 mb-4 border border-slate-200/70">
                  <View className="flex-row justify-between mb-1.5">
                    <Text className="font-ibm text-slate-500 text-xs">ราคารวม ({qty} ชิ้น)</Text>
                    <Text className="font-ibm-bold text-slate-700 text-xs">฿{subtotal.toLocaleString()}</Text>
                  </View>

                  <View className="flex-row justify-between mb-1.5">
                    <Text className="font-ibm text-slate-500 text-xs">ค่าจัดส่ง</Text>
                    <Text className="font-ibm-bold text-emerald-600 text-xs">฿0 (ส่งฟรี)</Text>
                  </View>

                  {appliedPromo && (
                    <View className="flex-row justify-between mb-1.5">
                      <Text className="font-ibm text-slate-500 text-xs">ส่วนลด ({appliedPromo.code})</Text>
                      <Text className="font-ibm-bold text-rose-500 text-xs">-฿{discount.toLocaleString()}</Text>
                    </View>
                  )}

                  <View className="flex-row justify-between items-center pt-2.5 mt-1 border-t border-slate-200">
                    <Text className="font-ibm-bold text-slate-800 text-sm">ยอดชำระสุทธิ</Text>
                    <Text className="font-ibm-bold text-[#5b8c4d] text-2xl">฿{totalAmount.toLocaleString()}</Text>
                  </View>
                </View>

                {/* Action Button: Proceed to Direct Payment */}
                <TouchableOpacity
                  onPress={handleProceedToPayment}
                  disabled={isLoadingOrder}
                  className="bg-[#5b8c4d] py-4 rounded-2xl items-center flex-row justify-center active:bg-[#4a733e] shadow-md shadow-emerald-700/20"
                >
                  {isLoadingOrder ? (
                    <>
                      <ActivityIndicator size="small" color="#fff" />
                      <Text className="font-ibm-bold text-white text-sm ml-2">กำลังเตรียม QR ชำระเงิน...</Text>
                    </>
                  ) : (
                    <>
                      <FontAwesome name="qrcode" size={17} color="white" />
                      <Text className="font-ibm-bold text-white text-base ml-2">
                        สแกน QR จ่ายเงินทันที ฿{totalAmount.toLocaleString()}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            )}

            {/* ─── STEP 2: DIRECT QR PAYMENT (ไม่ต้องเติมเงิน) ─── */}
            {step === 'pending' && (
              <>
                {/* Total Lock Card */}
                <View className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 mb-4 items-center">
                  <View className="flex-row items-center mb-1">
                    <FontAwesome name="lock" size={13} color="#059669" />
                    <Text className="font-ibm-bold text-emerald-800 text-xs ml-1.5">
                      ยอดชำระตรง (ล็อคตามคำสั่งซื้อ)
                    </Text>
                  </View>
                  <Text className="font-ibm-bold text-emerald-800 text-3xl my-1">
                    ฿{effectiveTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </Text>
                  <Text className="font-ibm text-emerald-700 text-[11px]">
                    คำสั่งซื้อ: {createdOrder?.order_no || '-'} · {product.name} (x{qty})
                  </Text>
                </View>

                {/* Channel Selector Tabs */}
                <Text className="font-ibm-bold text-slate-800 text-xs mb-2">เลือกช่องทางชำระเงิน:</Text>
                <View className="flex-row bg-slate-100 p-1 rounded-2xl mb-4">
                  <TouchableOpacity
                    onPress={() => setSelectedChannel('promptpay')}
                    className={`flex-1 py-2.5 rounded-xl items-center flex-row justify-center ${
                      selectedChannel === 'promptpay' ? 'bg-white shadow-sm' : ''
                    }`}
                  >
                    <FontAwesome
                      name="qrcode"
                      size={14}
                      color={selectedChannel === 'promptpay' ? '#5b8c4d' : '#64748b'}
                    />
                    <Text
                      className={`text-xs ml-1.5 ${
                        selectedChannel === 'promptpay' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'
                      }`}
                    >
                      พร้อมเพย์
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setSelectedChannel('bank')}
                    className={`flex-1 py-2.5 rounded-xl items-center flex-row justify-center ${
                      selectedChannel === 'bank' ? 'bg-white shadow-sm' : ''
                    }`}
                  >
                    <FontAwesome
                      name="university"
                      size={13}
                      color={selectedChannel === 'bank' ? '#5b8c4d' : '#64748b'}
                    />
                    <Text
                      className={`text-xs ml-1.5 ${
                        selectedChannel === 'bank' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'
                      }`}
                    >
                      โอนธนาคาร
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setSelectedChannel('truemoney')}
                    className={`flex-1 py-2.5 rounded-xl items-center flex-row justify-center ${
                      selectedChannel === 'truemoney' ? 'bg-white shadow-sm' : ''
                    }`}
                  >
                    <FontAwesome
                      name="mobile"
                      size={15}
                      color={selectedChannel === 'truemoney' ? '#5b8c4d' : '#64748b'}
                    />
                    <Text
                      className={`text-xs ml-1.5 ${
                        selectedChannel === 'truemoney' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'
                      }`}
                    >
                      TrueMoney
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setSelectedChannel('wallet')}
                    className={`flex-1 py-2.5 rounded-xl items-center flex-row justify-center ${
                      selectedChannel === 'wallet' ? 'bg-white shadow-sm' : ''
                    }`}
                  >
                    <FontAwesome
                      name="credit-card"
                      size={12}
                      color={selectedChannel === 'wallet' ? '#5b8c4d' : '#64748b'}
                    />
                    <Text
                      className={`text-xs ml-1.5 ${
                        selectedChannel === 'wallet' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'
                      }`}
                    >
                      MyWallet
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* ── Channel 1: PromptPay Thai QR Payment ── */}
                {selectedChannel === 'promptpay' && (
                  <View className="bg-white border border-slate-200 rounded-3xl p-5 mb-4 items-center shadow-sm">
                    {/* Thai QR Header Badge */}
                    <View className="bg-[#003b64] px-5 py-2 rounded-full mb-4 flex-row items-center">
                      <FontAwesome name="qrcode" size={14} color="#fff" />
                      <Text className="font-ibm-bold text-white text-xs ml-2">Thai QR Payment · พร้อมเพย์</Text>
                    </View>

                    {/* QR Code Container using react-native-qrcode-svg */}
                    <View className="bg-white p-4 rounded-3xl border border-slate-200 shadow-md items-center justify-center my-1">
                      <QRCode
                        value={promptPayPayload}
                        size={210}
                        color="#0f172a"
                        backgroundColor="#ffffff"
                      />
                    </View>

                    {/* QR Details */}
                    <View className="w-full bg-slate-50 rounded-2xl p-3.5 mt-4 border border-slate-200/70">
                      <View className="flex-row justify-between mb-1.5">
                        <Text className="font-ibm text-slate-400 text-xs">ชื่อบัญชีรับเงิน</Text>
                        <Text className="font-ibm-bold text-slate-700 text-xs">บจก. ปลูกปิ่นโต (PlookPinto)</Text>
                      </View>
                      <View className="flex-row justify-between mb-1.5">
                        <Text className="font-ibm text-slate-400 text-xs">เลขอ้างอิงพร้อมเพย์</Text>
                        <TouchableOpacity
                          onPress={() => handleCopy('0105567012345', 'เลขอ้างอิงพร้อมเพย์')}
                          className="flex-row items-center"
                        >
                          <Text className="font-ibm-bold text-slate-700 text-xs mr-1">0105567012345</Text>
                          <FontAwesome name="copy" size={11} color="#5b8c4d" />
                        </TouchableOpacity>
                      </View>
                      <View className="flex-row justify-between pt-2 border-t border-slate-200/70">
                        <Text className="font-ibm-bold text-slate-700 text-xs">ยอดชำระตรง</Text>
                        <Text className="font-ibm-bold text-[#5b8c4d] text-base">
                          ฿{effectiveTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </Text>
                      </View>
                    </View>

                    <View className="bg-emerald-50 rounded-xl px-3 py-2 mt-3 flex-row items-center w-full">
                      <FontAwesome name="info-circle" size={13} color="#059669" />
                      <Text className="font-ibm text-[11px] text-emerald-800 ml-2 flex-1">
                        สแกน QR ด้วยแอปธนาคารใดก็ได้ แล้วกดยืนยันการชำระเงินด้านล่างเพื่อบันทึกคำสั่งซื้อ
                      </Text>
                    </View>
                  </View>
                )}

                {/* ── Channel 2: Bank Transfer (Mobile Banking) ── */}
                {selectedChannel === 'bank' && (
                  <View className="bg-white border border-slate-200 rounded-3xl p-5 mb-4 shadow-sm">
                    <Text className="font-ibm-bold text-slate-700 text-xs mb-2.5">เลือกธนาคารที่ต้องการโอน:</Text>
                    <View className="flex-row flex-wrap mb-3" style={{ gap: 8 }}>
                      {BANK_OPTIONS.map((bank) => {
                        const isSelected = selectedBankKey === bank.key;
                        return (
                          <TouchableOpacity
                            key={bank.key}
                            onPress={() => setSelectedBankKey(bank.key)}
                            style={{
                              borderColor: isSelected ? bank.color : '#e2e8f0',
                              backgroundColor: isSelected ? `${bank.color}15` : '#fff',
                            }}
                            className="border rounded-2xl px-3.5 py-2 flex-row items-center"
                          >
                            <View
                              style={{ backgroundColor: bank.color }}
                              className="w-3.5 h-3.5 rounded-full mr-2"
                            />
                            <Text
                              style={{ color: isSelected ? bank.color : '#475569' }}
                              className="font-ibm-bold text-xs"
                            >
                              {bank.shortName}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {/* Selected Bank Account Details Card */}
                    <View
                      style={{ borderLeftColor: selectedBank.color, borderLeftWidth: 4 }}
                      className="bg-slate-50 rounded-2xl p-4 border border-slate-200/80"
                    >
                      <Text style={{ color: selectedBank.color }} className="font-ibm-bold text-sm">
                        {selectedBank.name}
                      </Text>

                      <View className="flex-row justify-between items-center mt-2.5 pt-2 border-t border-slate-200/60">
                        <View>
                          <Text className="font-ibm text-slate-400 text-[10px]">เลขที่บัญชี</Text>
                          <Text className="font-ibm-bold text-slate-800 text-base">{selectedBank.accountNo}</Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => handleCopy(selectedBank.accountNo, `เลขที่บัญชี ${selectedBank.shortName}`)}
                          className="bg-white border border-slate-300 rounded-xl px-3 py-1.5 flex-row items-center active:bg-slate-50"
                        >
                          <FontAwesome name="copy" size={11} color="#5b8c4d" />
                          <Text className="text-xs font-ibm-bold text-slate-700 ml-1.5">คัดลอก</Text>
                        </TouchableOpacity>
                      </View>

                      <View className="mt-2 pt-2 border-t border-slate-200/60 flex-row justify-between items-center">
                        <Text className="font-ibm text-slate-400 text-xs">ชื่อบัญชี</Text>
                        <Text className="font-ibm-bold text-slate-700 text-xs">{selectedBank.accountName}</Text>
                      </View>

                      <View className="mt-2 pt-2 border-t border-slate-200/60 flex-row justify-between items-center">
                        <Text className="font-ibm-bold text-slate-700 text-xs">ยอดเงินที่ต้องโอน</Text>
                        <Text className="font-ibm-bold text-[#5b8c4d] text-base">
                          ฿{effectiveTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </Text>
                      </View>
                    </View>
                  </View>
                )}

                {/* ── Channel 3: TrueMoney Wallet ── */}
                {selectedChannel === 'truemoney' && (
                  <View className="bg-white border border-slate-200 rounded-3xl p-5 mb-4 shadow-sm">
                    <View className="flex-row items-center mb-3">
                      <View className="w-10 h-10 rounded-2xl bg-orange-100 items-center justify-center mr-3">
                        <FontAwesome name="mobile" size={22} color="#ea580c" />
                      </View>
                      <View>
                        <Text className="font-ibm-bold text-slate-800 text-sm">TrueMoney Wallet</Text>
                        <Text className="font-ibm text-slate-400 text-xs">โอนตรงเข้ากระเป๋า TrueMoney</Text>
                      </View>
                    </View>

                    <View className="bg-orange-50/70 border border-orange-200/70 rounded-2xl p-4">
                      <View className="flex-row justify-between items-center mb-2">
                        <View>
                          <Text className="font-ibm text-slate-500 text-xs">เบอร์ TrueMoney</Text>
                          <Text className="font-ibm-bold text-slate-800 text-base">089-123-4567</Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => handleCopy('089-123-4567', 'เบอร์ TrueMoney')}
                          className="bg-white border border-orange-300 rounded-xl px-3 py-1.5 flex-row items-center"
                        >
                          <FontAwesome name="copy" size={11} color="#ea580c" />
                          <Text className="text-xs font-ibm-bold text-orange-700 ml-1.5">คัดลอก</Text>
                        </TouchableOpacity>
                      </View>
                      <View className="flex-row justify-between mb-1.5">
                        <Text className="font-ibm text-slate-500 text-xs">ชื่อบัญชีรับ</Text>
                        <Text className="font-ibm-bold text-slate-800 text-xs">บจก. ปลูกปิ่นโต</Text>
                      </View>
                      <View className="flex-row justify-between pt-2 border-t border-orange-200/60 items-center">
                        <Text className="font-ibm-bold text-slate-800 text-xs">ยอดชำระที่ล็อคไว้</Text>
                        <Text className="font-ibm-bold text-[#5b8c4d] text-base">
                          ฿{effectiveTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </Text>
                      </View>
                    </View>
                  </View>
                )}

                {/* ── Channel 4: MyWallet ── */}
                {selectedChannel === 'wallet' && (
                  <View className="bg-white border border-slate-200 rounded-3xl p-5 mb-4 shadow-sm">
                    <View className="flex-row items-center justify-between mb-3">
                      <View className="flex-row items-center">
                        <View className="w-8 h-8 rounded-xl bg-[#eaf4e2] items-center justify-center mr-2.5">
                          <FontAwesome name="credit-card" size={14} color="#5b8c4d" />
                        </View>
                        <View>
                          <Text className="font-ibm-bold text-slate-800 text-xs">ยอดเงินคงเหลือใน MyWallet</Text>
                        </View>
                      </View>
                      <Text className="font-ibm-bold text-slate-800 text-base">
                        ฿{walletBalance !== null ? walletBalance.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '...'}
                      </Text>
                    </View>

                    {walletBalance !== null && (
                      walletBalance >= effectiveTotal ? (
                        <View className="bg-emerald-50 rounded-2xl px-3.5 py-3 flex-row items-center">
                          <FontAwesome name="check-circle" size={14} color="#059669" />
                          <Text className="font-ibm-bold text-emerald-700 text-xs ml-2">
                            ยอดเงินในกระเป๋าเพียงพอ พร้อมชำระเงิน
                          </Text>
                        </View>
                      ) : (
                        <View className="bg-amber-50 rounded-2xl p-3.5 border border-amber-200/80">
                          <View className="flex-row items-center">
                            <FontAwesome name="info-circle" size={14} color="#d97706" />
                            <Text className="font-ibm-bold text-amber-800 text-xs ml-1.5">
                              ยอดเงินในกระเป๋าไม่พอ (ขาดอีก ฿{(effectiveTotal - walletBalance).toLocaleString()})
                            </Text>
                          </View>
                          <Text className="font-ibm text-slate-600 text-[11px] mt-1.5 leading-4">
                            คุณไม่จำเป็นต้องเติมเงินเข้ากระเป๋าอีกต่อไป สามารถสลับไปสแกน PromptPay QR เพื่อจ่ายตรงได้ทันที!
                          </Text>
                          <TouchableOpacity
                            onPress={() => setSelectedChannel('promptpay')}
                            className="mt-3 bg-[#5b8c4d] rounded-xl py-2.5 items-center flex-row justify-center"
                          >
                            <FontAwesome name="qrcode" size={13} color="white" />
                            <Text className="font-ibm-bold text-white text-xs ml-1.5">สลับไปสแกน PromptPay QR ทันที</Text>
                          </TouchableOpacity>
                        </View>
                      )
                    )}
                  </View>
                )}

                {/* Primary Payment Action Button */}
                <TouchableOpacity
                  onPress={() => handleConfirmPay()}
                  disabled={
                    isPaying ||
                    (selectedChannel === 'wallet' && walletBalance !== null && walletBalance < effectiveTotal)
                  }
                  className={`py-4 rounded-2xl items-center flex-row justify-center shadow-md ${
                    selectedChannel === 'wallet' && walletBalance !== null && walletBalance < effectiveTotal
                      ? 'bg-slate-300 opacity-60'
                      : 'bg-[#5b8c4d] active:bg-[#4a733e] shadow-emerald-700/20'
                  }`}
                >
                  {isPaying ? (
                    <>
                      <ActivityIndicator size="small" color="#fff" />
                      <Text className="font-ibm-bold text-white text-sm ml-2">กำลังยืนยันการชำระเงินและตัดสต็อก...</Text>
                    </>
                  ) : (
                    <>
                      <FontAwesome name="check-circle" size={17} color="white" />
                      <Text className="font-ibm-bold text-white text-base ml-2">
                        {selectedChannel === 'promptpay' && `ฉันได้สแกนจ่ายเงินแล้ว ฿${effectiveTotal.toLocaleString()}`}
                        {selectedChannel === 'bank' && `ยืนยันการโอนเงิน (${selectedBank.shortName}) ฿${effectiveTotal.toLocaleString()}`}
                        {selectedChannel === 'truemoney' && `ยืนยันจ่ายผ่าน TrueMoney ฿${effectiveTotal.toLocaleString()}`}
                        {selectedChannel === 'wallet' && `ชำระด้วย MyWallet ฿${effectiveTotal.toLocaleString()}`}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleCloseModal}
                  className="py-3 items-center mt-2"
                >
                  <Text className="font-ibm-bold text-slate-400 text-xs">
                    ไว้ชำระภายหลัง (ดูรายการได้ในประวัติการสั่งซื้อ)
                  </Text>
                </TouchableOpacity>
              </>
            )}

            {/* ─── STEP 3: SUCCESS & RECEIPT ─── */}
            {step === 'success' && (
              <View className="items-center py-4">
                <View className="w-20 h-20 rounded-full bg-emerald-100 items-center justify-center mb-4 border-2 border-emerald-300">
                  <FontAwesome name="check-circle" size={44} color="#059669" />
                </View>

                <Text className="font-ibm-bold text-slate-800 text-xl text-center">
                  ชำระเงินสำเร็จเรียบร้อย! 🎉
                </Text>
                <Text className="font-ibm text-slate-500 text-xs mt-1 text-center">
                  ระบบได้บันทึกการชำระเงินตรงและตัดสต็อกสินค้าในระบบเรียบร้อยแล้ว
                </Text>

                {/* Receipt Card */}
                <View className="w-full bg-[#f8faf8] border border-slate-200/90 rounded-3xl p-5 my-5 shadow-sm">
                  <View className="flex-row justify-between mb-2.5 pb-2.5 border-b border-slate-200/60">
                    <Text className="font-ibm text-slate-400 text-xs">เลขที่คำสั่งซื้อ</Text>
                    <Text className="font-ibm-bold text-slate-700 text-xs">{createdOrder?.order_no || '-'}</Text>
                  </View>

                  <View className="flex-row justify-between mb-2.5 pb-2.5 border-b border-slate-200/60">
                    <Text className="font-ibm text-slate-400 text-xs">ช่องทางชำระเงิน</Text>
                    <Text className="font-ibm-bold text-emerald-700 text-xs">
                      {METHOD_NAMES[createdOrder?.payment_method as PaymentMethodKey] ||
                        METHOD_NAMES[selectedChannel === 'bank' ? selectedBankKey : selectedChannel] ||
                        'พร้อมเพย์ QR Code (จ่ายตรง)'}
                    </Text>
                  </View>

                  <View className="flex-row justify-between mb-2.5 pb-2.5 border-b border-slate-200/60">
                    <Text className="font-ibm text-slate-400 text-xs">สินค้าที่ซื้อ</Text>
                    <Text className="font-ibm-bold text-slate-800 text-xs flex-1 text-right ml-2" numberOfLines={1}>
                      {product.name} (x{qty})
                    </Text>
                  </View>

                  <View className="flex-row justify-between mb-2.5 pb-2.5 border-b border-slate-200/60">
                    <Text className="font-ibm text-slate-400 text-xs">ที่อยู่จัดส่ง</Text>
                    <Text className="font-ibm text-slate-600 text-xs flex-1 text-right ml-2" numberOfLines={1}>
                      {userShippingAddress}
                    </Text>
                  </View>

                  <View className="flex-row justify-between items-center pt-1">
                    <Text className="font-ibm-bold text-slate-800 text-sm">ยอดเงินที่ชำระ</Text>
                    <Text className="font-ibm-bold text-[#5b8c4d] text-xl">
                      ฿{effectiveTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </Text>
                  </View>
                </View>

                {/* Primary Button: Go to History */}
                <TouchableOpacity
                  onPress={handleGoToViewGoods}
                  className="w-full bg-[#5b8c4d] py-4 rounded-2xl items-center flex-row justify-center active:bg-[#4a733e] shadow-md shadow-emerald-700/20 mb-2.5"
                >
                  <FontAwesome name="cube" size={16} color="white" />
                  <Text className="font-ibm-bold text-white text-base ml-2">
                    ดูรายการคำสั่งซื้อของฉัน →
                  </Text>
                </TouchableOpacity>

                {/* Secondary Button: Close */}
                <TouchableOpacity
                  onPress={onClose}
                  className="w-full bg-slate-100 py-3.5 rounded-2xl items-center active:bg-slate-200"
                >
                  <Text className="font-ibm-bold text-slate-600 text-xs">ปิดหน้าต่าง</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
