import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useState } from 'react';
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
import { useCart } from '../../../context/CartContext';
import { API_BASE_URL } from '../../../lib/api';
import { supabase } from '../../../lib/supabase';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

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

export default function CartScreen() {
  const router = useRouter();
  const { items, setQty, removeItem, subtotal, clearCart } = useCart();

  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discount: number } | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  // Payment Modal State
  const [paymentModalVisible, setPaymentModalVisible] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<any>(null);
  const [selectedChannel, setSelectedChannel] = useState<'promptpay' | 'bank' | 'truemoney' | 'wallet'>('promptpay');
  const [selectedBankKey, setSelectedBankKey] = useState<PaymentMethodKey>('kbank');
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [isPaying, setIsPaying] = useState(false);
  const [paySuccessModalVisible, setPaySuccessModalVisible] = useState(false);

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
      Alert.alert('กรุณาเข้าสู่ระบบ', 'กรุณาเข้าสู่ระบบก่อนสั่งซื้อสินค้าครับ', [
        { text: 'ยกเลิก', style: 'cancel' },
        { text: 'เข้าสู่ระบบ', onPress: () => router.push('/login') },
      ]);
      return;
    }

    setIsCheckingOut(true);
    try {
      // 1. Create order in pending status
      const res = await fetch(`${API_BASE_URL}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: Number(userId),
          items: items.map((i) => ({ product_id: i.product_id, qty: i.qty })),
          promo_code: appliedPromo?.code || null,
          status: 'pending',
          payment_method: 'promptpay',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'สร้างคำสั่งซื้อไม่สำเร็จ');
      }

      setCreatedOrder(data.order);

      // Fetch wallet balance
      try {
        const wRes = await fetch(`${API_BASE_URL}/wallet/${userId}`);
        const wData = await wRes.json();
        if (wData.success && typeof wData.balance === 'number') {
          setWalletBalance(wData.balance);
        }
      } catch {}

      // Open Simulated Payment Modal
      setPaymentModalVisible(true);
    } catch (error) {
      Alert.alert('สั่งซื้อไม่สำเร็จ', error instanceof Error ? error.message : 'เกิดข้อผิดพลาด');
    } finally {
      setIsCheckingOut(false);
    }
  };

  const handleConfirmPay = async () => {
    if (!createdOrder?.id) return;
    const userId = await SecureStore.getItemAsync('userId');
    if (!userId) return;

    let finalMethod: PaymentMethodKey;
    if (selectedChannel === 'bank') {
      finalMethod = selectedBankKey;
    } else {
      finalMethod = selectedChannel;
    }

    if (finalMethod === 'wallet') {
      const effectiveTotal = Number(createdOrder.total_amount || total);
      if (walletBalance !== null && walletBalance < effectiveTotal) {
        Alert.alert(
          'ยอดเงินใน MyWallet ไม่พอ',
          `ยอดเงินคงเหลือ ฿${walletBalance.toLocaleString()} ไม่พอสำหรับชำระยอด ฿${effectiveTotal.toLocaleString()}\nกรุณาเลือกชำระผ่าน PromptPay QR หรือ Mobile Banking เพื่อจ่ายได้ทันทีโดยไม่ต้องเติมเงิน`,
          [{ text: 'ตกลง', style: 'default' }]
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
          user_id: Number(userId),
          payment_method: finalMethod,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'การชำระเงินไม่สำเร็จ');
      }

      // Clear cart
      clearCart();
      setAppliedPromo(null);
      setPromoCode('');
      setPaymentModalVisible(false);
      setPaySuccessModalVisible(true);
    } catch (error) {
      Alert.alert('การชำระเงินล้มเหลว', error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการตัดยอดเงิน');
    } finally {
      setIsPaying(false);
    }
  };

  const effectiveTotal = Number(createdOrder?.total_amount ?? total);
  const promptPayQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&margin=10&data=${encodeURIComponent(
    `PLOOKPINTO|PROMPTPAY|${createdOrder?.order_no || 'ORD'}|${effectiveTotal.toFixed(2)}|0105567012345`
  )}`;
  const selectedBank = BANK_OPTIONS.find((b) => b.key === selectedBankKey) || BANK_OPTIONS[0];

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

            {/* Direct Pay Information Card */}
            <View className="bg-emerald-50/70 border border-emerald-200/60 rounded-xl p-3.5 mt-3 flex-row items-center">
              <FontAwesome name="bolt" size={16} color="#059669" />
              <View className="ml-2.5 flex-1">
                <Text className="font-ibm-bold text-emerald-800 text-xs">ชำระเงินตรงทันที · ตัดระบบขนส่ง</Text>
                <Text className="font-ibm text-emerald-700 text-[11px] mt-0.5">
                  สแกนจ่าย QR หรือโอนผ่านธนาคารได้ทันที ยอดเงินล็อคตามคำสั่งซื้อ ไม่ต้องเติมเงินเข้ากระเป๋า
                </Text>
              </View>
            </View>
          </ScrollView>

          <View className="bg-white border-t border-slate-100 px-4 pt-3 pb-8">
            <View className="flex-row justify-between mb-1">
              <Text className="font-ibm text-slate-500 text-xs">ยอดรวมสินค้า ({items.reduce((s, i) => s + i.qty, 0)} ชิ้น)</Text>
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
              <Text className="font-ibm-bold text-slate-800 text-sm">ยอดชำระทั้งสิ้น</Text>
              <Text className="font-ibm-bold text-[#5b8c4d] text-lg">฿{total.toLocaleString()}</Text>
            </View>
            <TouchableOpacity
              onPress={handleCheckout}
              disabled={isCheckingOut}
              className="bg-[#5b8c4d] py-3.5 rounded-xl items-center flex-row justify-center active:bg-[#4a733e]"
            >
              {isCheckingOut ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <FontAwesome name="check-circle" size={16} color="white" />
                  <Text className="font-ibm-bold text-white text-sm ml-2">
                    สั่งซื้อและจ่ายเงินทันที (฿{total.toLocaleString()})
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </>
      )}

      {/* ─── SIMULATED DIRECT PAYMENT MODAL ─── */}
      <Modal
        visible={paymentModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setPaymentModalVisible(false)}
      >
        <View className="flex-1 justify-end bg-black/60">
          <View
            style={{ maxHeight: SCREEN_HEIGHT * 0.92 }}
            className="bg-white rounded-t-3xl overflow-hidden shadow-2xl"
          >
            <View className="flex-row items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100">
              <View className="flex-row items-center">
                <View className="w-8 h-8 rounded-full bg-[#eaf4e2] items-center justify-center mr-2.5">
                  <FontAwesome name="credit-card" size={14} color="#5b8c4d" />
                </View>
                <Text className="font-ibm-bold text-slate-800 text-base">ชำระเงินค่าสินค้าทันที</Text>
              </View>

              <TouchableOpacity
                onPress={() => setPaymentModalVisible(false)}
                className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center"
              >
                <FontAwesome name="times" size={14} color="#64748b" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20 }}>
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
                  คำสั่งซื้อ: {createdOrder?.order_no || '-'} · รวม {items.length} รายการ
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
                  <FontAwesome name="qrcode" size={14} color={selectedChannel === 'promptpay' ? '#5b8c4d' : '#64748b'} />
                  <Text className={`text-xs ml-1.5 ${selectedChannel === 'promptpay' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'}`}>
                    พร้อมเพย์
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setSelectedChannel('bank')}
                  className={`flex-1 py-2.5 rounded-xl items-center flex-row justify-center ${
                    selectedChannel === 'bank' ? 'bg-white shadow-sm' : ''
                  }`}
                >
                  <FontAwesome name="university" size={13} color={selectedChannel === 'bank' ? '#5b8c4d' : '#64748b'} />
                  <Text className={`text-xs ml-1.5 ${selectedChannel === 'bank' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'}`}>
                    โอนธนาคาร
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setSelectedChannel('truemoney')}
                  className={`flex-1 py-2.5 rounded-xl items-center flex-row justify-center ${
                    selectedChannel === 'truemoney' ? 'bg-white shadow-sm' : ''
                  }`}
                >
                  <FontAwesome name="mobile" size={15} color={selectedChannel === 'truemoney' ? '#5b8c4d' : '#64748b'} />
                  <Text className={`text-xs ml-1.5 ${selectedChannel === 'truemoney' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'}`}>
                    TrueMoney
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setSelectedChannel('wallet')}
                  className={`flex-1 py-2.5 rounded-xl items-center flex-row justify-center ${
                    selectedChannel === 'wallet' ? 'bg-white shadow-sm' : ''
                  }`}
                >
                  <FontAwesome name="credit-card" size={12} color={selectedChannel === 'wallet' ? '#5b8c4d' : '#64748b'} />
                  <Text className={`text-xs ml-1.5 ${selectedChannel === 'wallet' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'}`}>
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
                    <Image source={{ uri: promptPayQrUrl }} style={{ width: 210, height: 210 }} resizeMode="contain" />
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
                          <View style={{ backgroundColor: bank.color }} className="w-3.5 h-3.5 rounded-full mr-1.5" />
                          <Text style={{ color: isSelected ? bank.color : '#475569' }} className="font-ibm-bold text-xs">
                            {bank.shortName}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <View
                    style={{ borderLeftColor: selectedBank.color, borderLeftWidth: 4 }}
                    className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/80"
                  >
                    <Text style={{ color: selectedBank.color }} className="font-ibm-bold text-xs">{selectedBank.name}</Text>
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

              {/* ── Channel 4: MyWallet ── */}
              {selectedChannel === 'wallet' && (
                <View className="bg-white border border-slate-200 rounded-2xl p-4 mb-4">
                  <View className="flex-row items-center justify-between mb-3">
                    <Text className="font-ibm-bold text-slate-800 text-xs">ยอดเงินคงเหลือในกระเป๋า</Text>
                    <Text className="font-ibm-bold text-slate-800 text-base">
                      ฿{walletBalance !== null ? walletBalance.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '...'}
                    </Text>
                  </View>
                  {walletBalance !== null && (
                    walletBalance >= effectiveTotal ? (
                      <View className="bg-emerald-50 rounded-xl px-3 py-2 flex-row items-center">
                        <FontAwesome name="check-circle" size={13} color="#059669" />
                        <Text className="font-ibm-bold text-emerald-700 text-xs ml-1.5">ยอดเงินเพียงพอ พร้อมชำระ</Text>
                      </View>
                    ) : (
                      <View className="bg-amber-50 rounded-xl p-3 border border-amber-200">
                        <Text className="font-ibm-bold text-amber-800 text-xs">
                          ยอดเงินในกระเป๋าไม่พอ (ขาด ฿{(effectiveTotal - walletBalance).toLocaleString()})
                        </Text>
                        <Text className="font-ibm text-slate-600 text-[11px] mt-1">
                          คุณสามารถสลับไปจ่ายผ่าน PromptPay QR หรือโอนผ่านธนาคารเพื่อจ่ายเงินได้ทันที
                        </Text>
                      </View>
                    )
                  )}
                </View>
              )}

              {/* Pay Button */}
              <TouchableOpacity
                onPress={handleConfirmPay}
                disabled={isPaying || (selectedChannel === 'wallet' && walletBalance !== null && walletBalance < effectiveTotal)}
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
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ─── SUCCESS MODAL ─── */}
      <Modal visible={paySuccessModalVisible} transparent animationType="fade">
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,17,0.65)', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <View className="bg-white rounded-3xl p-6 items-center w-full max-w-sm shadow-2xl">
            <View className="w-20 h-20 rounded-full bg-emerald-100 items-center justify-center mb-4">
              <FontAwesome name="check-circle" size={44} color="#059669" />
            </View>
            <Text className="font-ibm-bold text-slate-800 text-xl text-center mb-1">
              ชำระเงินสำเร็จเรียบร้อย! 🎉
            </Text>
            <Text className="font-ibm text-slate-500 text-xs text-center mb-5">
              ระบบได้บันทึกการชำระเงินและตัดสต็อกสินค้าในระบบเรียบร้อยแล้ว
            </Text>

            <TouchableOpacity
              onPress={() => {
                setPaySuccessModalVisible(false);
                router.push('/history');
              }}
              className="w-full bg-[#5b8c4d] py-3.5 rounded-2xl items-center flex-row justify-center shadow-md mb-2.5"
            >
              <FontAwesome name="cube" size={16} color="white" />
              <Text className="font-ibm-bold text-white text-sm ml-2">
                ไปหน้าดูของที่ซื้อได้เลย →
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setPaySuccessModalVisible(false);
                router.push('/(tabs)/home');
              }}
              className="w-full bg-slate-100 py-3 rounded-2xl items-center"
            >
              <Text className="font-ibm-bold text-slate-600 text-xs">กลับหน้าหลัก</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
