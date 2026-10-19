import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { isStepUpCancelled, useStepUp } from '../../../hooks/useStepUp';
import { callRpc } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { BANKS } from '../../../lib/shipping';

interface BankAccountRow {
  bank_code: string | null;
  account_no: string | null;
  account_name: string | null;
}

/**
 * Payout bank account of the signed-in user. Changing it is a step-up action (K Q6): when the RPC
 * answers STEP_UP_REQUIRED, `useStepUp` asks for the OTP and retries the save once.
 */
export default function BankAccountScreen() {
  const router = useRouter();
  const { ready } = useRequireAuth();
  const stepUp = useStepUp();

  const [bankCode, setBankCode] = useState('');
  const [accountNo, setAccountNo] = useState('');
  const [accountName, setAccountName] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await callRpc<BankAccountRow | BankAccountRow[] | null>('get_my_bank_account');
        const row = Array.isArray(data) ? data[0] : data;
        if (!cancelled && row) {
          setBankCode(row.bank_code ?? '');
          setAccountNo(row.account_no ?? '');
          setAccountName(row.account_name ?? '');
        }
      } catch (error) {
        if (!cancelled) Alert.alert('ผิดพลาด', toThaiMessage(error));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready]);

  const handleSave = async () => {
    if (!bankCode) {
      Alert.alert('ข้อมูลไม่ครบ', 'กรุณาเลือกธนาคาร');
      return;
    }
    if (!/^\d{10,15}$/.test(accountNo)) {
      Alert.alert('เลขบัญชีไม่ถูกต้อง', 'เลขบัญชีต้องเป็นตัวเลข 10–15 หลัก');
      return;
    }
    if (!accountName.trim()) {
      Alert.alert('ข้อมูลไม่ครบ', 'กรุณากรอกชื่อบัญชี');
      return;
    }

    setIsSaving(true);
    try {
      await stepUp.runWithStepUp(
        () =>
          callRpc('upsert_my_bank_account', {
            p_bank_code: bankCode,
            p_account_no: accountNo,
            p_account_name: accountName.trim(),
          }),
        'bank_account'
      );
      Alert.alert('บันทึกสำเร็จ', 'บันทึกบัญชีธนาคารเรียบร้อยแล้ว', [{ text: 'ตกลง', onPress: () => router.back() }]);
    } catch (error) {
      if (!isStepUpCancelled(error)) {
        Alert.alert('บันทึกไม่สำเร็จ', toThaiMessage(error));
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">บัญชีธนาคาร</Text>
      </View>

      {!ready || isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 50 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {/* Direct Payment Highlight Banner */}
          <View className="bg-emerald-50 border border-emerald-200/90 rounded-2xl p-4 mb-4 flex-row items-start shadow-sm">
            <View className="w-8 h-8 rounded-xl bg-emerald-500/15 items-center justify-center mr-3 mt-0.5">
              <FontAwesome name="bolt" size={14} color="#059669" />
            </View>
            <View className="flex-1">
              <Text className="font-ibm-bold text-xs text-emerald-900">
                ระบบชำระเงินใหม่: สแกน QR CODE จ่ายตรงได้ทันที
              </Text>
              <Text className="font-ibm text-[11px] text-emerald-800 mt-1 leading-5">
                เวลาซื้อสินค้า สามารถสแกน PromptPay QR หรือโมบายแบงก์กิ้งจ่ายเงินตรงได้ทันทีโดยไม่ต้องเติมเงินเข้ากระเป๋าอีกต่อไป{'\n'}
                บัญชีธนาคารที่คุณระบุด้านล่างนี้ จะใช้สำหรับรับเงินค่าขายสินค้า (สำหรับผู้ขาย) หรือรับเงินคืนกรณีขอยกเลิกคำสั่งซื้อ
              </Text>
            </View>
          </View>

          {/* Form Card */}
          <View className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-sm">
            <Text className="font-ibm-bold text-xs text-slate-700 mb-2.5">เลือกธนาคารรับเงิน</Text>
            <View className="flex-row flex-wrap mb-4">
              {BANKS.map((bank) => {
                const selected = bank.code === bankCode;
                return (
                  <TouchableOpacity
                    key={bank.code}
                    onPress={() => setBankCode(bank.code)}
                    className={`rounded-2xl border px-4 py-2.5 mr-2 mb-2 flex-row items-center ${
                      selected ? 'border-[#5b8c4d] bg-[#eef4ea]' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <View
                      className={`w-3 h-3 rounded-full mr-2 ${
                        selected ? 'bg-[#5b8c4d]' : 'bg-slate-300'
                      }`}
                    />
                    <Text className={`text-xs ${selected ? 'font-ibm-bold text-[#365c2c]' : 'font-ibm text-slate-700'}`}>
                      {bank.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View className="mb-4">
              <Text className="font-ibm-bold text-xs text-slate-700 mb-1.5">หมายเลขบัญชีธนาคาร</Text>
              <TextInput
                value={accountNo}
                onChangeText={(text) => setAccountNo(text.replace(/\D/g, '').slice(0, 15))}
                placeholder="กรอกตัวเลข 10–15 หลัก (ไม่มีขีด)"
                placeholderTextColor="#a0aec0"
                keyboardType="number-pad"
                maxLength={15}
                className="bg-[#f8faf8] border border-slate-200 rounded-2xl px-4 py-3 font-ibm-bold text-sm text-slate-800"
              />
            </View>

            <View className="mb-2">
              <Text className="font-ibm-bold text-xs text-slate-700 mb-1.5">ชื่อบัญชีธนาคาร</Text>
              <TextInput
                value={accountName}
                onChangeText={setAccountName}
                placeholder="ชื่อ-นามสกุล ภาษาไทยหรืออังกฤษตรงกับสมุดบัญชี"
                placeholderTextColor="#a0aec0"
                className="bg-[#f8faf8] border border-slate-200 rounded-2xl px-4 py-3 font-ibm-bold text-sm text-slate-800"
              />
            </View>

            <Text className="font-ibm text-[11px] text-slate-400 mt-2 leading-4">
              🛡️ การเปลี่ยนแปลงบัญชีธนาคารรับเงินจะมีการยืนยันความปลอดภัยเพื่อปกป้องยอดเงินของคุณ
            </Text>

            <TouchableOpacity
              onPress={handleSave}
              disabled={isSaving}
              className={`mt-6 py-4 rounded-2xl items-center shadow-md ${
                isSaving ? 'bg-slate-300' : 'bg-[#5b8c4d] active:bg-[#4a733e] shadow-emerald-700/20'
              }`}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text className="font-ibm-bold text-white text-base">บันทึกข้อมูลบัญชีธนาคาร</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}
      {stepUp.modal}
    </KeyboardAvoidingView>
  );
}
