import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { getSession } from '../../../../lib/session';
import { supabase } from '../../../../lib/supabase';
import { firstParam, parseMoney } from '../../../../lib/validate';

const MIN_TOPUP = 20;
const MAX_TOPUP = 50000;

const CHANNEL_LABELS: Record<string, string> = {
  truemoney: 'TrueMoney Wallet',
  promptpay: 'พร้อมเพย์ (PromptPay)',
  kbank: 'ธนาคารกสิกรไทย',
  scb: 'ธนาคารไทยพาณิชย์',
  ktb: 'ธนาคารกรุงไทย',
  bbl: 'ธนาคารกรุงเทพ',
};

const QUICK_AMOUNTS = [100, 300, 500, 1000, 2000];

export default function TopUpAmountScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ channel: string | string[] }>();
  const channel = firstParam(params.channel);
  const channelLabel = CHANNEL_LABELS[channel] || 'ช่องทางเติมเงิน';

  const [step, setStep] = useState<'amount' | 'qr'>('amount');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmedAmount, setConfirmedAmount] = useState(0);
  const isSubmittingRef = useRef(false);

  const numAmount = Number(amount) || 0;

  const handleGenerateQr = () => {
    const parsed = parseMoney(amount, { min: MIN_TOPUP, max: MAX_TOPUP });
    if (parsed === null) {
      Alert.alert(
        'แจ้งเตือน',
        `กรุณากรอกจำนวนเงินให้ถูกต้อง (ขั้นต่ำ ฿${MIN_TOPUP.toLocaleString()} สูงสุด ฿${MAX_TOPUP.toLocaleString()})`
      );
      return;
    }
    setConfirmedAmount(parsed);
    const ref = `PP${Date.now().toString().slice(-8)}`;
    setReference(ref);
    setStep('qr');
  };

  const handleConfirmPaid = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const session = await getSession();
      if (!session) {
        Alert.alert('ผิดพลาด', 'ไม่พบบัญชีผู้ใช้งาน กรุณาเข้าสู่ระบบใหม่');
        return;
      }
      const { data: newBalance, error } = await supabase.rpc('adjust_wallet_balance', {
        p_user_id: Number(session.userId),
        p_amount: confirmedAmount,
        p_type: 'credit',
        p_reason: `เติมเงินผ่าน ${channelLabel} (โหมดสาธิต)`,
        p_created_by: 'user-topup',
      });
      if (!error) {
        const balanceText =
          typeof newBalance === 'number'
            ? `ยอดคงเหลือล่าสุด ฿${newBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
            : 'เติมเงินเข้ากระเป๋าเรียบร้อยแล้ว';
        router.replace('/wallet');
        Alert.alert('เติมเงินสำเร็จ', balanceText);
      } else {
        Alert.alert('ผิดพลาด', error.message || 'ไม่สามารถเติมเงินได้');
      }
    } catch {
      Alert.alert('ผิดพลาด', 'เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const qrPayload = encodeURIComponent(`PLOOKPINTO-TOPUP|${channelLabel}|${confirmedAmount.toFixed(2)}|${reference}`);
  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&margin=10&data=${qrPayload}`;

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => (step === 'qr' ? setStep('amount') : router.back())} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">{channelLabel}</Text>
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {step === 'amount' ? (
          <>
            <Text className="font-ibm-bold text-sm text-slate-600 mb-2">จำนวนเงินที่ต้องการเติม</Text>
            <View className="bg-white rounded-xl border border-slate-200 flex-row items-center px-4 mb-4">
              <Text className="font-ibm-bold text-2xl text-[#5b8c4d] mr-2">฿</Text>
              <TextInput
                className="flex-1 font-ibm-bold text-2xl text-slate-800 py-4"
                placeholder="0.00"
                placeholderTextColor="#cbd5e1"
                keyboardType="decimal-pad"
                value={amount}
                onChangeText={setAmount}
              />
            </View>

            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {QUICK_AMOUNTS.map((a) => (
                <TouchableOpacity
                  key={a}
                  onPress={() => setAmount(String(a))}
                  className="bg-white border border-slate-200 rounded-xl px-4 py-2"
                >
                  <Text className="font-ibm-bold text-xs text-slate-600">+{a.toLocaleString()}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              onPress={handleGenerateQr}
              disabled={numAmount <= 0}
              className={`mt-8 rounded-xl py-3.5 items-center ${numAmount > 0 ? 'bg-[#5b8c4d]' : 'bg-slate-200'}`}
            >
              <Text className={`font-ibm-bold text-sm ${numAmount > 0 ? 'text-white' : 'text-slate-400'}`}>สร้าง QR สำหรับชำระเงิน</Text>
            </TouchableOpacity>
          </>
        ) : (
          <View className="items-center">
            <Text className="font-ibm-bold text-xs text-slate-400 mb-1">ยอดเงินที่ต้องชำระ</Text>
            <Text className="font-ibm-bold text-3xl text-slate-800 mb-5">
              ฿{confirmedAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </Text>

            <View className="bg-white rounded-xl border border-slate-200 p-4 items-center">
              <Image source={{ uri: qrImageUrl }} style={{ width: 220, height: 220 }} resizeMode="contain" />
            </View>
            <Text className="font-ibm text-[11px] text-slate-400 mt-3">อ้างอิง: {reference}</Text>
            <Text className="font-ibm-bold text-xs text-slate-600 mt-1">สแกนด้วยแอป {channelLabel}</Text>

            <View className="bg-amber-50 rounded-xl px-4 py-3 mt-6 flex-row items-start">
              <FontAwesome name="info-circle" size={14} color="#d97706" style={{ marginTop: 1 }} />
              <Text className="font-ibm text-[11px] text-amber-700 ml-2 flex-1 leading-4">
                โหมดสาธิต — ยังไม่เชื่อมต่อธนาคารจริง กดยืนยันด้านล่างเพื่อจำลองว่าชำระเงินสำเร็จแล้ว
              </Text>
            </View>

            <TouchableOpacity
              onPress={handleConfirmPaid}
              disabled={isSubmitting}
              className="mt-6 w-full bg-[#5b8c4d] rounded-xl py-3.5 items-center"
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text className="font-ibm-bold text-sm text-white">ยืนยันว่าชำระเงินแล้ว</Text>
              )}
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </View>
  );
}
