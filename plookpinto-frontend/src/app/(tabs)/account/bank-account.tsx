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
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <View className="bg-plook-soft border border-plook-mint rounded-2xl p-3.5 flex-row items-start">
            <FontAwesome name="info-circle" size={14} color="#2E7D32" style={{ marginTop: 2 }} />
            <Text className="font-ibm text-[11px] text-slate-600 ml-2 flex-1 leading-5">
              ผู้ขาย: เงินขายสินค้าจะโอนเข้าบัญชีนี้{'\n'}ผู้ซื้อ: หากคำสั่งซื้อถูกยกเลิกหรือได้รับอนุมัติคืนเงิน เงินจะโอนคืนเข้าบัญชีนี้
            </Text>
          </View>

          <View className="bg-white rounded-3xl border border-slate-200 p-5 mt-4 shadow-sm">
            <Text className="font-ibm-bold text-sm text-slate-800 mb-2">ธนาคาร</Text>
            <View className="flex-row flex-wrap mb-4">
              {BANKS.map((bank) => {
                const selected = bank.code === bankCode;
                return (
                  <TouchableOpacity
                    key={bank.code}
                    onPress={() => setBankCode(bank.code)}
                    className={`flex-row items-center rounded-full border px-3.5 py-2 mr-2 mb-2 ${selected ? 'border-plook-primary bg-plook-soft' : 'border-slate-200 bg-white'}`}
                  >
                    <View className={`w-2.5 h-2.5 rounded-full mr-2 ${selected ? 'bg-plook-primary' : 'bg-slate-300'}`} />
                    <Text className={`text-xs ${selected ? 'font-ibm-bold text-plook-dark' : 'font-ibm text-slate-600'}`}>
                      {bank.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text className="font-ibm-bold text-sm text-slate-800 mb-2">เลขบัญชี</Text>
            <TextInput
              value={accountNo}
              onChangeText={(text) => setAccountNo(text.replace(/\D/g, '').slice(0, 15))}
              placeholder="ตัวเลข 10–15 หลัก"
              placeholderTextColor="#a0aec0"
              keyboardType="number-pad"
              maxLength={15}
              className="bg-[#f8faf8] border border-slate-200 rounded-xl px-3.5 py-3 font-ibm-bold text-sm text-slate-800"
            />

            <Text className="font-ibm-bold text-sm text-slate-800 mt-4 mb-2">ชื่อบัญชี</Text>
            <TextInput
              value={accountName}
              onChangeText={setAccountName}
              placeholder="ชื่อ-นามสกุล ตรงกับสมุดบัญชี"
              placeholderTextColor="#a0aec0"
              className="bg-[#f8faf8] border border-slate-200 rounded-xl px-3.5 py-3 font-ibm-bold text-sm text-slate-800"
            />

            <Text className="font-ibm text-[11px] text-slate-400 mt-3 leading-4">
              การเปลี่ยนบัญชีธนาคารต้องยืนยันตัวตนด้วยรหัส OTP ทางอีเมล
            </Text>
          </View>

          <TouchableOpacity
            onPress={handleSave}
            disabled={isSaving}
            className={`mt-6 py-3.5 rounded-2xl items-center shadow-sm ${isSaving ? 'bg-slate-300' : 'bg-plook-primary active:bg-plook-dark'}`}
          >
            {isSaving ? <ActivityIndicator size="small" color="#fff" /> : (
              <Text className="font-ibm-bold text-white text-sm">บันทึกบัญชี</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
      {stepUp.modal}
    </KeyboardAvoidingView>
  );
}
