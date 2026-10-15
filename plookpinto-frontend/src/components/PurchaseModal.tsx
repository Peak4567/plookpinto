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

export default function PurchaseModal({ visible, product, onClose, onSuccess }: PurchaseModalProps) {
  const router = useRouter();

  const [step, setStep] = useState<PurchaseStep>('confirm');
  const [qty, setQty] = useState(1);
  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discount: number } | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);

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

  // Step 1 -> Step 2: Create Order in 'pending' status (รอชำระเงิน)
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
          status: 'pending', // Pending payment stage
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'สร้างคำสั่งซื้อไม่สำเร็จ');
      }

      setCreatedOrder(data.order);
      // Re-fetch latest wallet balance to be sure
      await fetchUserAndWallet();
      setStep('pending');
    } catch (error) {
      Alert.alert('เกิดข้อผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถสั่งซื้อได้');
    } finally {
      setIsLoadingOrder(false);
    }
  };

  // Step 2 -> Step 3: Pay Order (ตัดเงินจาก MyWallet และตัดสต็อกสินค้า)
  const handleConfirmPay = async () => {
    if (!createdOrder?.id || !userId) return;

    if (walletBalance !== null && walletBalance < Number(createdOrder.total_amount)) {
      Alert.alert(
        'ยอดเงินใน MyWallet ไม่พอ',
        `ยอดเงินคงเหลือ ฿${walletBalance.toLocaleString()} ไม่พอสำหรับชำระยอด ฿${Number(createdOrder.total_amount).toLocaleString()}\nคุณต้องการไปเติมเงินหรือไม่?`,
        [
          { text: 'ยกเลิก', style: 'cancel' },
          {
            text: 'ไปที่ MyWallet',
            onPress: () => {
              onClose();
              router.push('/wallet');
            },
          },
        ]
      );
      return;
    }

    setIsPaying(true);
    try {
      const res = await fetch(`${API_BASE_URL}/orders/${createdOrder.id}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'การชำระเงินไม่สำเร็จ');
      }

      setCreatedOrder(data.order);
      setStep('success');
      if (onSuccess) onSuccess(data.order);
    } catch (error) {
      Alert.alert('การชำระเงินล้มเหลว', error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการตัดเงิน/ตัดสต็อก');
    } finally {
      setIsPaying(false);
    }
  };

  // Navigate directly to View Goods / Order History
  const handleGoToViewGoods = () => {
    onClose();
    router.push('/history');
  };

  const handleCloseModal = () => {
    if (step === 'pending') {
      Alert.alert(
        'คำสั่งซื้อรอชำระเงิน',
        'คำสั่งซื้อของคุณถูกบันทึกไว้ในสถานะ "รอชำระเงิน" คุณสามารถกลับมาชำระได้ทุกเมื่อที่หน้าประวัติการสั่งซื้อครับ',
        [
          { text: 'อยู่หน้านี้ต่อ', style: 'cancel' },
          { text: 'ปิดหน้าต่าง', onPress: onClose },
        ]
      );
    } else {
      onClose();
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleCloseModal}
    >
      <View className="flex-1 justify-end bg-black/60">
        <View
          style={{ maxHeight: SCREEN_HEIGHT * 0.9 }}
          className="bg-white rounded-t-3xl overflow-hidden shadow-2xl"
        >
          {/* Header Bar */}
          <View className="flex-row items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100">
            <View className="flex-row items-center">
              <View className="w-8 h-8 rounded-full bg-[#eaf4e2] items-center justify-center mr-2.5">
                <FontAwesome
                  name={step === 'confirm' ? 'shopping-bag' : step === 'pending' ? 'hourglass-half' : 'check'}
                  size={14}
                  color="#5b8c4d"
                />
              </View>
              <Text className="font-ibm-bold text-slate-800 text-base">
                {step === 'confirm' && 'สั่งซื้อสินค้า'}
                {step === 'pending' && 'รอชำระเงิน'}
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
            {/* ─── STEP 1: CONFIRM PURCHASE & NO SHIPPING SYSTEM ─── */}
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
                      ตัดระบบขนส่งออก สามารถรับสิทธิ์หรือดูของได้ทันทีหลังชำระเงิน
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
                    <Text className="font-ibm-bold text-slate-800 text-sm">ยอดรวมที่ต้องชำระ</Text>
                    <Text className="font-ibm-bold text-[#5b8c4d] text-xl">฿{totalAmount.toLocaleString()}</Text>
                  </View>
                </View>

                {/* Action Button: Proceed to Pending Payment */}
                <TouchableOpacity
                  onPress={handleProceedToPayment}
                  disabled={isLoadingOrder}
                  className="bg-[#5b8c4d] py-4 rounded-2xl items-center flex-row justify-center active:bg-[#4a733e] shadow-md shadow-emerald-700/20"
                >
                  {isLoadingOrder ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <FontAwesome name="check-circle" size={16} color="white" />
                      <Text className="font-ibm-bold text-white text-sm ml-2">
                        ยืนยันการสั่งซื้อ (ไปหน้ารอชำระเงิน)
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            )}

            {/* ─── STEP 2: PENDING PAYMENT (รอชำระเงิน) ─── */}
            {step === 'pending' && (
              <>
                {/* Pending Status Alert Banner */}
                <View className="bg-amber-50 border border-amber-200 rounded-2xl p-4 mb-4 items-center">
                  <View className="w-12 h-12 rounded-full bg-amber-100 items-center justify-center mb-2">
                    <FontAwesome name="hourglass-half" size={20} color="#d97706" />
                  </View>
                  <Text className="font-ibm-bold text-amber-900 text-sm">
                    สถานะ: คำสั่งซื้อรอชำระเงิน
                  </Text>
                  <Text className="font-ibm text-amber-700 text-xs mt-0.5 text-center">
                    เลขที่คำสั่งซื้อ: {createdOrder?.order_no || '-'}
                  </Text>
                  <Text className="font-ibm text-slate-500 text-[11px] mt-1 text-center">
                    กรุณากดชำระเงินด้านล่างเพื่อตัดเงินจาก MyWallet และตัดสต็อกสินค้า
                  </Text>
                </View>

                {/* Order Item Summary */}
                <View className="bg-[#f8faf8] border border-slate-200/80 rounded-2xl p-3.5 mb-4">
                  <Text className="font-ibm-bold text-slate-700 text-xs mb-2">รายการที่รอชำระ</Text>
                  <View className="flex-row items-center justify-between">
                    <View className="flex-row items-center flex-1 mr-2">
                      <View className="w-12 h-12 rounded-xl bg-slate-100 overflow-hidden mr-2.5">
                        {product.image_url ? (
                          <Image source={{ uri: product.image_url }} className="w-full h-full" resizeMode="cover" />
                        ) : (
                          <View className="w-full h-full items-center justify-center">
                            <FontAwesome name="image" size={16} color="#94a3b8" />
                          </View>
                        )}
                      </View>
                      <View className="flex-1">
                        <Text className="font-ibm-bold text-slate-800 text-xs" numberOfLines={1}>{product.name}</Text>
                        <Text className="font-ibm text-slate-400 text-[10px] mt-0.5">จำนวน {qty} ชิ้น · ไม่มีค่าขนส่ง</Text>
                      </View>
                    </View>
                    <Text className="font-ibm-bold text-[#5b8c4d] text-sm">
                      ฿{Number(createdOrder?.total_amount || totalAmount).toLocaleString()}
                    </Text>
                  </View>
                </View>

                {/* MyWallet Card */}
                <View className="bg-white border border-slate-200 rounded-2xl p-4 mb-5">
                  <View className="flex-row items-center justify-between mb-3">
                    <View className="flex-row items-center">
                      <View className="w-8 h-8 rounded-xl bg-[#eaf4e2] items-center justify-center mr-2.5">
                        <FontAwesome name="credit-card" size={14} color="#5b8c4d" />
                      </View>
                      <View>
                        <Text className="font-ibm-bold text-slate-800 text-xs">MyWallet ของคุณ</Text>
                        <Text className="font-ibm text-slate-400 text-[10px]">ระบบจะตัดเงินจากกระเป๋านี้</Text>
                      </View>
                    </View>
                    <View className="items-end">
                      <Text className="font-ibm-bold text-slate-800 text-sm">
                        ฿{walletBalance !== null ? walletBalance.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '...'}
                      </Text>
                      <Text className="font-ibm text-slate-400 text-[9px]">ยอดคงเหลือ</Text>
                    </View>
                  </View>

                  {/* Balance Check Indicator */}
                  {walletBalance !== null && (
                    walletBalance >= Number(createdOrder?.total_amount || totalAmount) ? (
                      <View className="bg-emerald-50 rounded-xl px-3 py-2 flex-row items-center">
                        <FontAwesome name="check-circle" size={12} color="#059669" />
                        <Text className="font-ibm-bold text-emerald-700 text-xs ml-1.5">
                          ยอดเงินในกระเป๋าเพียงพอ พร้อมชำระเงิน
                        </Text>
                      </View>
                    ) : (
                      <View className="bg-rose-50 rounded-xl p-3">
                        <View className="flex-row items-center">
                          <FontAwesome name="exclamation-circle" size={12} color="#e11d48" />
                          <Text className="font-ibm-bold text-rose-700 text-xs ml-1.5">
                            ยอดเงินไม่เพียงพอ (ขาดอีก ฿{(Number(createdOrder?.total_amount || totalAmount) - walletBalance).toLocaleString()})
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => { onClose(); router.push('/wallet'); }}
                          className="mt-2 bg-rose-600 rounded-xl py-1.5 items-center"
                        >
                          <Text className="font-ibm-bold text-white text-xs">ไปหน้า MyWallet เพื่อเติมเงิน</Text>
                        </TouchableOpacity>
                      </View>
                    )
                  )}
                </View>

                {/* Primary Action Button: Pay Now (ตัดเงิน + ตัดสต็อก) */}
                <TouchableOpacity
                  onPress={handleConfirmPay}
                  disabled={isPaying || (walletBalance !== null && walletBalance < Number(createdOrder?.total_amount || totalAmount))}
                  className={`py-4 rounded-2xl items-center flex-row justify-center shadow-md ${
                    walletBalance !== null && walletBalance < Number(createdOrder?.total_amount || totalAmount)
                      ? 'bg-slate-300 opacity-60'
                      : 'bg-[#5b8c4d] active:bg-[#4a733e] shadow-emerald-700/20'
                  }`}
                >
                  {isPaying ? (
                    <>
                      <ActivityIndicator size="small" color="#fff" />
                      <Text className="font-ibm-bold text-white text-sm ml-2">กำลังตัดเงินและตัดสต็อก...</Text>
                    </>
                  ) : (
                    <>
                      <FontAwesome name="money" size={16} color="white" />
                      <Text className="font-ibm-bold text-white text-sm ml-2">
                        ชำระเงินทันที ฿{Number(createdOrder?.total_amount || totalAmount).toLocaleString()}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleCloseModal}
                  className="py-3 items-center mt-2"
                >
                  <Text className="font-ibm-bold text-slate-400 text-xs">
                    ไว้ชำระภายหลัง (เก็บไว้ในรายการที่ต้องชำระ)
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
                  ระบบได้ตัดเงินจาก MyWallet และตัดสต็อกสินค้าในระบบเรียบร้อยแล้ว
                </Text>

                {/* Receipt Card */}
                <View className="w-full bg-[#f8faf8] border border-slate-200/90 rounded-2xl p-4 my-5">
                  <View className="flex-row justify-between mb-2 pb-2 border-b border-slate-200/60">
                    <Text className="font-ibm text-slate-400 text-xs">เลขที่คำสั่งซื้อ</Text>
                    <Text className="font-ibm-bold text-slate-700 text-xs">{createdOrder?.order_no || '-'}</Text>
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
                    <Text className="font-ibm-bold text-slate-800 text-sm">ยอดเงินที่ตัดไป</Text>
                    <Text className="font-ibm-bold text-[#5b8c4d] text-lg">
                      ฿{Number(createdOrder?.total_amount || totalAmount).toLocaleString()}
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
