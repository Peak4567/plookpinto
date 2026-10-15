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

const API_BASE_URL = 'http://10.0.2.2:8001/api';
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

export default function PurchaseModal({ visible, product, onClose, onSuccess }: PurchaseModalProps) {
  const router = useRouter();

  const [step, setStep] = useState<PurchaseStep>('confirm');
  const [qty, setQty] = useState(1);
  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discount: number } | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);

  // Payment states
  const [selectedChannel, setSelectedChannel] = useState<'promptpay' | 'bank' | 'truemoney' | 'wallet'>('promptpay');
  const [selectedBankKey, setSelectedBankKey] = useState<PaymentMethodKey>('kbank');

  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [createdOrder, setCreatedOrder] = useState<any>(null);

  const [isLoadingOrder, setIsLoadingOrder] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);

  // Reset modal state when product changes or modal opens
  useEffect(() => {
    if (visible && product) {
      setStep('confirm');
      setQty(1);
      setPromoCode('');
      setAppliedPromo(null);
      setCreatedOrder(null);
      setSelectedChannel('promptpay');
      setSelectedBankKey('kbank');
      fetchUserAndWallet();
    }
  }, [visible, product]);

  const fetchUserAndWallet = async () => {
    try {
      const storedId = await SecureStore.getItemAsync('userId');
      setUserId(storedId);
      if (storedId) {
        const res = await fetch(`${API_BASE_URL}/wallet/${storedId}`);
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
      Alert.alert('สำเร็จ', `ใช้โค้ด ${data.promo.code} แล้ว ได้ส่วนลด ฿${data.discount.toLocaleString()}`);
    } catch (error) {
      setAppliedPromo(null);
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถใช้โค้ดได้');
    } finally {
      setIsApplyingPromo(false);
    }
  };

  // Step 1 -> Step 2: Create Order in 'pending' status
  const handleProceedToPayment = async () => {
    if (!userId) {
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
          user_id: userId,
          items: [{ product_id: product.id, qty }],
          promo_code: appliedPromo?.code,
          status: 'pending',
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
      Alert.alert('เกิดข้อผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถสร้างคำสั่งซื้อได้');
    } finally {
      setIsLoadingOrder(false);
    }
  };

  // Step 2 -> Step 3: Direct Payment (จำลองการจ่ายเงินทันที ไม่ต้องเติมเงินเข้ากระเป๋า)
  const handleConfirmPay = async (overrideMethod?: PaymentMethodKey) => {
    if (!createdOrder?.id || !userId) return;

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
          `ยอดเงินคงเหลือ ฿${walletBalance.toLocaleString()} ไม่พอสำหรับชำระยอด ฿${currentOrderAmount.toLocaleString()}\n\nคุณสามารถเลือกชำระผ่าน PromptPay QR หรือ Mobile Banking เพื่อจ่ายเงินได้ทันทีโดยไม่ต้องเติมเงิน`,
          [{ text: 'เลือกช่องทางอื่น', style: 'default' }]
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
          user_id: userId,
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
    } catch (error) {
      Alert.alert('การชำระเงินล้มเหลว', error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการตัดยอดเงิน/ตัดสต็อก');
    } finally {
      setIsPaying(false);
    }
  };

  const handleGoToViewGoods = () => {
    onClose();
    router.push('/history');
  };

  const handleCloseModal = () => {
    if (step === 'pending') {
      Alert.alert(
        'คำสั่งซื้อรอชำระเงิน',
        'คำสั่งซื้อของคุณถูกบันทึกไว้ในระบบ คุณสามารถกลับมาชำระเงินได้ทุกเมื่อที่เมนู "ประวัติการสั่งซื้อ" ครับ',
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
  const promptPayQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&margin=10&data=${encodeURIComponent(
    `PLOOKPINTO|PROMPTPAY|${createdOrder?.order_no || 'ORD'}|${effectiveTotal.toFixed(2)}|0105567012345`
  )}`;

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
          <View className="flex-row items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100">
            <View className="flex-row items-center">
              <View className="w-8 h-8 rounded-full bg-[#eaf4e2] items-center justify-center mr-2.5">
                <FontAwesome
                  name={step === 'confirm' ? 'shopping-bag' : step === 'pending' ? 'credit-card' : 'check'}
                  size={14}
                  color="#5b8c4d"
                />
              </View>
              <Text className="font-ibm-bold text-slate-800 text-base">
                {step === 'confirm' && 'สั่งซื้อสินค้า'}
                {step === 'pending' && 'ชำระเงินค่าสินค้าทันที'}
                {step === 'success' && 'ชำระเงินสำเร็จ'}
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
            {/* ─── STEP 1: CONFIRM PURCHASE ─── */}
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
                        ร้าน: {product.shop_name || 'ร้านค้า PlookPinto'}
                      </Text>
                    </View>
                    <View className="flex-row items-baseline justify-between mt-1">
                      <Text className="font-ibm-bold text-[#5b8c4d] text-base">
                        ฿{itemPrice.toLocaleString()}
                      </Text>
                      {typeof product.stock === 'number' && (
                        <Text className="font-ibm text-slate-400 text-[10px]">
                          คงเหลือ {product.stock} ชิ้น
                        </Text>
                      )}
                    </View>
                  </View>
                </View>

                {/* NO SHIPPING BADGE (ตัดระบบขนส่งออก) */}
                <View className="bg-emerald-50/80 border border-emerald-200/80 rounded-2xl p-3.5 mb-4 flex-row items-center">
                  <View className="w-9 h-9 rounded-xl bg-emerald-500/15 items-center justify-center mr-3">
                    <FontAwesome name="bolt" size={16} color="#059669" />
                  </View>
                  <View className="flex-1">
                    <View className="flex-row items-center">
                      <Text className="font-ibm-bold text-emerald-800 text-xs">
                        ส่งมอบทันที · ไม่มีค่าจัดส่ง
                      </Text>
                      <View className="bg-emerald-500 rounded px-1.5 py-0.5 ml-2">
                        <Text className="font-ibm-bold text-white text-[9px]">ตัดระบบขนส่ง</Text>
                      </View>
                    </View>
                    <Text className="font-ibm text-emerald-700 text-[11px] mt-0.5">
                      ตัดระบบขนส่งออก ชำระเงินตรงแล้วดูของที่ซื้อได้เลยทันที
                    </Text>
                  </View>
                </View>

                {/* Quantity Control */}
                <View className="bg-white border border-slate-200 rounded-2xl p-3.5 mb-4">
                  <View className="flex-row items-center justify-between">
                    <View>
                      <Text className="font-ibm-bold text-slate-800 text-xs">จำนวนที่ต้องการซื้อ</Text>
                      <Text className="font-ibm text-slate-400 text-[10px] mt-0.5">
                        สูงสุด {maxStock} ชิ้นตามสต็อกคงเหลือ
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

                {/* Promo Code Input */}
                <View className="bg-white border border-slate-200 rounded-2xl p-3 flex-row items-center mb-4">
                  <FontAwesome name="tag" size={14} color="#d97706" />
                  <TextInput
                    value={promoCode}
                    onChangeText={setPromoCode}
                    placeholder="กรอกโค้ดส่วนลด (ถ้ามี)"
                    placeholderTextColor="#a0aec0"
                    autoCapitalize="characters"
                    className="flex-1 ml-2.5 font-ibm-bold text-xs text-slate-800"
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
                <View className="bg-slate-50/80 rounded-2xl p-4 mb-4 border border-slate-200/60">
                  <View className="flex-row justify-between mb-1.5">
                    <Text className="font-ibm text-slate-500 text-xs">ยอดรวม ({qty} ชิ้น)</Text>
                    <Text className="font-ibm-bold text-slate-700 text-xs">฿{subtotal.toLocaleString()}</Text>
                  </View>

                  <View className="flex-row justify-between mb-1.5">
                    <Text className="font-ibm text-slate-500 text-xs">ค่าจัดส่ง</Text>
                    <Text className="font-ibm-bold text-emerald-600 text-xs">฿0 (ไม่มีค่าจัดส่ง)</Text>
                  </View>

                  {appliedPromo && (
                    <View className="flex-row justify-between mb-1.5">
                      <Text className="font-ibm text-slate-500 text-xs">ส่วนลด ({appliedPromo.code})</Text>
                      <Text className="font-ibm-bold text-rose-500 text-xs">-฿{discount.toLocaleString()}</Text>
                    </View>
                  )}

                  <View className="flex-row justify-between items-center pt-2.5 mt-1 border-t border-slate-200">
                    <Text className="font-ibm-bold text-slate-800 text-sm">ยอดชำระทั้งสิ้น</Text>
                    <Text className="font-ibm-bold text-[#5b8c4d] text-xl">฿{totalAmount.toLocaleString()}</Text>
                  </View>
                </View>

                {/* Direct Payment Highlight */}
                <View className="bg-[#f0f9eb] border border-[#d3ebd0] rounded-2xl p-3 mb-4 flex-row items-center">
                  <FontAwesome name="check-circle" size={14} color="#5b8c4d" />
                  <Text className="font-ibm text-slate-700 text-[11px] ml-2 flex-1">
                    ระบบชำระเงินใหม่: สั่งซื้อแล้วจ่ายเงินตรงได้ทันทีผ่าน QR หรือโอนธนาคาร ไม่ต้องเติมเงินเข้ากระเป๋าก่อน
                  </Text>
                </View>

                {/* Action Button: Proceed to Direct Payment */}
                <TouchableOpacity
                  onPress={handleProceedToPayment}
                  disabled={isLoadingOrder}
                  className="bg-[#5b8c4d] py-4 rounded-2xl items-center flex-row justify-center active:bg-[#4a733e] shadow-md shadow-emerald-700/20"
                >
                  {isLoadingOrder ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <FontAwesome name="arrow-right" size={16} color="white" />
                      <Text className="font-ibm-bold text-white text-sm ml-2">
                        ไปหน้าชำระเงินทันที (฿{totalAmount.toLocaleString()})
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            )}

            {/* ─── STEP 2: SIMULATED DIRECT PAYMENT (จ่ายเงินทันที ไม่ต้องเติมเงิน) ─── */}
            {step === 'pending' && (
              <>
                {/* Locked Price Banner */}
                <View className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 mb-4 items-center">
                  <View className="flex-row items-center mb-1">
                    <FontAwesome name="lock" size={14} color="#059669" />
                    <Text className="font-ibm-bold text-emerald-800 text-xs ml-1.5">
                      ยอดเงินล็อคตามคำสั่งซื้อ (ไม่ต้องกรอกจำนวนเงิน)
                    </Text>
                  </View>
                  <Text className="font-ibm-bold text-emerald-800 text-3xl my-1">
                    ฿{effectiveTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </Text>
                  <Text className="font-ibm text-emerald-700 text-[11px]">
                    คำสั่งซื้อ: {createdOrder?.order_no || '-'} · สินค้า: {product.name} (x{qty})
                  </Text>
                </View>

                {/* Channel Selector Tabs */}
                <Text className="font-ibm-bold text-slate-800 text-xs mb-2">เลือกช่องทางชำระเงิน (ระบบจำลอง):</Text>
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

                {/* ── Channel 1: PromptPay QR ── */}
                {selectedChannel === 'promptpay' && (
                  <View className="bg-white border border-slate-200 rounded-2xl p-4 mb-4 items-center">
                    <View className="bg-[#003b64] px-4 py-1.5 rounded-full mb-3 flex-row items-center">
                      <FontAwesome name="qrcode" size={13} color="#fff" />
                      <Text className="font-ibm-bold text-white text-xs ml-1.5">Thai QR Payment · พร้อมเพย์</Text>
                    </View>

                    <View className="bg-white p-3 rounded-2xl border border-slate-200 shadow-sm my-1">
                      <Image
                        source={{ uri: promptPayQrUrl }}
                        style={{ width: 210, height: 210 }}
                        resizeMode="contain"
                      />
                    </View>

                    <View className="w-full bg-slate-50 rounded-xl p-3 mt-3 border border-slate-200/60">
                      <View className="flex-row justify-between mb-1">
                        <Text className="font-ibm text-slate-400 text-[11px]">ชื่อบัญชีรับเงิน</Text>
                        <Text className="font-ibm-bold text-slate-700 text-[11px]">บจก. ปลูกปิ่นโต (PlookPinto Co., Ltd.)</Text>
                      </View>
                      <View className="flex-row justify-between mb-1">
                        <Text className="font-ibm text-slate-400 text-[11px]">เลขอ้างอิงพร้อมเพย์</Text>
                        <Text className="font-ibm-bold text-slate-700 text-[11px]">0105567012345 (นิติบุคคล)</Text>
                      </View>
                      <View className="flex-row justify-between pt-1 border-t border-slate-200/60">
                        <Text className="font-ibm-bold text-slate-700 text-xs">ยอดชำระที่ล็อคไว้</Text>
                        <Text className="font-ibm-bold text-[#5b8c4d] text-sm">
                          ฿{effectiveTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </Text>
                      </View>
                    </View>

                    <View className="bg-amber-50 rounded-xl px-3 py-2 mt-3 flex-row items-center w-full">
                      <FontAwesome name="info-circle" size={12} color="#d97706" />
                      <Text className="font-ibm text-[11px] text-amber-800 ml-1.5 flex-1">
                        ระบบจำลอง: สแกนด้วยแอปธนาคารใดก็ได้ แล้วกดปุ่มจำลองจ่ายเงินด้านล่างได้ทันที
                      </Text>
                    </View>
                  </View>
                )}

                {/* ── Channel 2: Bank Transfer (Mobile Banking) ── */}
                {selectedChannel === 'bank' && (
                  <View className="bg-white border border-slate-200 rounded-2xl p-4 mb-4">
                    <Text className="font-ibm-bold text-slate-700 text-xs mb-2">เลือกธนาคารที่ต้องการโอน:</Text>
                    <View className="flex-row flex-wrap mb-3" style={{ gap: 8 }}>
                      {BANK_OPTIONS.map((bank) => {
                        const isSelected = selectedBankKey === bank.key;
                        return (
                          <TouchableOpacity
                            key={bank.key}
                            onPress={() => setSelectedBankKey(bank.key)}
                            style={{
                              borderColor: isSelected ? bank.color : '#e2e8f0',
                              backgroundColor: isSelected ? `${bank.color}10` : '#fff',
                            }}
                            className="border rounded-xl px-3 py-2 flex-row items-center"
                          >
                            <View
                              style={{ backgroundColor: bank.color }}
                              className="w-3.5 h-3.5 rounded-full mr-1.5"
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
                      className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/80"
                    >
                      <Text style={{ color: selectedBank.color }} className="font-ibm-bold text-xs">
                        {selectedBank.name}
                      </Text>

                      <View className="flex-row justify-between items-center mt-2 pt-2 border-t border-slate-200/60">
                        <View>
                          <Text className="font-ibm text-slate-400 text-[10px]">เลขที่บัญชี</Text>
                          <Text className="font-ibm-bold text-slate-800 text-base">{selectedBank.accountNo}</Text>
                        </View>
                        <View className="items-end">
                          <Text className="font-ibm text-slate-400 text-[10px]">ชื่อบัญชี</Text>
                          <Text className="font-ibm-bold text-slate-700 text-xs">{selectedBank.accountName}</Text>
                        </View>
                      </View>

                      <View className="mt-2.5 pt-2 border-t border-slate-200/60 flex-row justify-between items-center">
                        <Text className="font-ibm-bold text-slate-700 text-xs">ยอดเงินที่ต้องโอน (ล็อคตามออเดอร์)</Text>
                        <Text className="font-ibm-bold text-[#5b8c4d] text-base">
                          ฿{effectiveTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </Text>
                      </View>
                    </View>
                  </View>
                )}

                {/* ── Channel 3: TrueMoney Wallet ── */}
                {selectedChannel === 'truemoney' && (
                  <View className="bg-white border border-slate-200 rounded-2xl p-4 mb-4">
                    <View className="flex-row items-center mb-3">
                      <View className="w-10 h-10 rounded-xl bg-orange-100 items-center justify-center mr-3">
                        <FontAwesome name="mobile" size={22} color="#ea580c" />
                      </View>
                      <View>
                        <Text className="font-ibm-bold text-slate-800 text-sm">TrueMoney Wallet</Text>
                        <Text className="font-ibm text-slate-400 text-xs">โอนตรงเข้ากระเป๋า TrueMoney</Text>
                      </View>
                    </View>

                    <View className="bg-orange-50/70 border border-orange-200/70 rounded-xl p-3.5">
                      <View className="flex-row justify-between mb-1.5">
                        <Text className="font-ibm text-slate-500 text-xs">เบอร์ TrueMoney</Text>
                        <Text className="font-ibm-bold text-slate-800 text-sm">089-123-4567</Text>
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

                {/* ── Channel 4: MyWallet (กรณีมีเงินคงเหลือเดิม) ── */}
                {selectedChannel === 'wallet' && (
                  <View className="bg-white border border-slate-200 rounded-2xl p-4 mb-4">
                    <View className="flex-row items-center justify-between mb-3">
                      <View className="flex-row items-center">
                        <View className="w-8 h-8 rounded-xl bg-[#eaf4e2] items-center justify-center mr-2.5">
                          <FontAwesome name="credit-card" size={14} color="#5b8c4d" />
                        </View>
                        <View>
                          <Text className="font-ibm-bold text-slate-800 text-xs">ยอดเงินคงเหลือในกระเป๋า</Text>
                          <Text className="font-ibm text-slate-400 text-[10px]">เพิ่มเงินได้จากระบบหลังบ้านแอดมินเท่านั้น</Text>
                        </View>
                      </View>
                      <Text className="font-ibm-bold text-slate-800 text-base">
                        ฿{walletBalance !== null ? walletBalance.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '...'}
                      </Text>
                    </View>

                    {walletBalance !== null && (
                      walletBalance >= effectiveTotal ? (
                        <View className="bg-emerald-50 rounded-xl px-3 py-2.5 flex-row items-center">
                          <FontAwesome name="check-circle" size={13} color="#059669" />
                          <Text className="font-ibm-bold text-emerald-700 text-xs ml-1.5">
                            ยอดเงินในกระเป๋าเพียงพอ พร้อมชำระเงิน
                          </Text>
                        </View>
                      ) : (
                        <View className="bg-amber-50 rounded-xl p-3 border border-amber-200/80">
                          <View className="flex-row items-center">
                            <FontAwesome name="info-circle" size={13} color="#d97706" />
                            <Text className="font-ibm-bold text-amber-800 text-xs ml-1.5">
                              ยอดเงินในกระเป๋าไม่พอ (ขาดอีก ฿{(effectiveTotal - walletBalance).toLocaleString()})
                            </Text>
                          </View>
                          <Text className="font-ibm text-slate-600 text-[11px] mt-1.5 leading-4">
                            การเพิ่มเงินกระเป๋าจัดการโดยแอดมินเท่านั้น กรุณาเลือกชำระผ่าน PromptPay QR หรือ Mobile Banking เพื่อจ่ายได้ทันทีโดยไม่ต้องเติมเงิน
                          </Text>
                          <TouchableOpacity
                            onPress={() => setSelectedChannel('promptpay')}
                            className="mt-2.5 bg-[#5b8c4d] rounded-xl py-2 items-center"
                          >
                            <Text className="font-ibm-bold text-white text-xs">สลับไปจ่ายผ่าน PromptPay QR ทันที</Text>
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
                      <FontAwesome name="check" size={16} color="white" />
                      <Text className="font-ibm-bold text-white text-sm ml-2">
                        {selectedChannel === 'promptpay' && `จำลองการสแกนจ่ายสำเร็จ ฿${effectiveTotal.toLocaleString()}`}
                        {selectedChannel === 'bank' && `จำลองการโอนสำเร็จ (${selectedBank.shortName}) ฿${effectiveTotal.toLocaleString()}`}
                        {selectedChannel === 'truemoney' && `จำลองจ่ายผ่าน TrueMoney สำเร็จ ฿${effectiveTotal.toLocaleString()}`}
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

            {/* ─── STEP 3: SUCCESS & GO TO VIEW GOODS ─── */}
            {step === 'success' && (
              <View className="items-center py-4">
                <View className="w-20 h-20 rounded-full bg-emerald-100 items-center justify-center mb-4">
                  <FontAwesome name="check-circle" size={44} color="#059669" />
                </View>

                <Text className="font-ibm-bold text-slate-800 text-xl text-center">
                  ชำระเงินสำเร็จเรียบร้อย! 🎉
                </Text>
                <Text className="font-ibm text-slate-500 text-xs mt-1 text-center">
                  ระบบได้บันทึกการชำระเงินตรงและตัดสต็อกสินค้าในระบบเรียบร้อยแล้ว
                </Text>

                {/* Receipt Card */}
                <View className="w-full bg-[#f8faf8] border border-slate-200/90 rounded-2xl p-4 my-5">
                  <View className="flex-row justify-between mb-2 pb-2 border-b border-slate-200/60">
                    <Text className="font-ibm text-slate-400 text-xs">เลขที่คำสั่งซื้อ</Text>
                    <Text className="font-ibm-bold text-slate-700 text-xs">{createdOrder?.order_no || '-'}</Text>
                  </View>

                  <View className="flex-row justify-between mb-2 pb-2 border-b border-slate-200/60">
                    <Text className="font-ibm text-slate-400 text-xs">ช่องทางชำระเงิน</Text>
                    <Text className="font-ibm-bold text-emerald-700 text-xs">
                      {METHOD_NAMES[createdOrder?.payment_method as PaymentMethodKey] ||
                        METHOD_NAMES[selectedChannel === 'bank' ? selectedBankKey : selectedChannel] ||
                        'พร้อมเพย์ QR Code'}
                    </Text>
                  </View>

                  <View className="flex-row justify-between mb-2 pb-2 border-b border-slate-200/60">
                    <Text className="font-ibm text-slate-400 text-xs">สินค้าที่ซื้อ</Text>
                    <Text className="font-ibm-bold text-slate-800 text-xs flex-1 text-right ml-2" numberOfLines={1}>
                      {product.name} (x{qty})
                    </Text>
                  </View>

                  <View className="flex-row justify-between mb-2 pb-2 border-b border-slate-200/60">
                    <Text className="font-ibm text-slate-400 text-xs">การจัดส่ง</Text>
                    <Text className="font-ibm-bold text-emerald-600 text-xs">ไม่มีค่าจัดส่ง (ตัดระบบขนส่ง)</Text>
                  </View>

                  <View className="flex-row justify-between items-center pt-1">
                    <Text className="font-ibm-bold text-slate-800 text-sm">ยอดเงินที่ชำระ</Text>
                    <Text className="font-ibm-bold text-[#5b8c4d] text-lg">
                      ฿{effectiveTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </Text>
                  </View>
                </View>

                {/* Primary Button: Go to View Goods */}
                <TouchableOpacity
                  onPress={handleGoToViewGoods}
                  className="w-full bg-[#5b8c4d] py-4 rounded-2xl items-center flex-row justify-center active:bg-[#4a733e] shadow-md shadow-emerald-700/20 mb-2.5"
                >
                  <FontAwesome name="cube" size={16} color="white" />
                  <Text className="font-ibm-bold text-white text-base ml-2">
                    ไปหน้าดูของที่ซื้อได้เลย →
                  </Text>
                </TouchableOpacity>

                {/* Secondary Button: Close */}
                <TouchableOpacity
                  onPress={onClose}
                  className="w-full bg-slate-100 py-3 rounded-2xl items-center active:bg-slate-200"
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
