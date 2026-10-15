import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { BANKS } from '../../../lib/shipping';
import { supabase } from '../../../lib/supabase';

export default function BankAccountScreen() {
  const router = useRouter();
  const [bankCode, setBankCode] = useState('');
  const [accountNo, setAccountNo] = useState('');
  const [accountName, setAccountName] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const load = async () => {
        try {
          const userId = await SecureStore.getItemAsync('userId');
          if (!userId) return;
          const { data, error } = await supabase.rpc('get_my_bank_account', { p_user_id: Number(userId) });
          if (error) throw new Error(error.message);
          const row = Array.isArray(data) ? data[0] : data;
          if (row) {
            setBankCode(row.bank_code ?? '');
            setAccountNo(row.account_no ?? '');
            setAccountName(row.account_name ?? '');
          }
        } catch (error) {
          Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'โหลดข้อมูลบัญชีไม่สำเร็จ');
        } finally {
          setIsLoading(false);
        }
      };
      load();
    }, [])
  );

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
      const userId = await SecureStore.getItemAsync('userId');
      if (!userId) throw new Error('กรุณาเข้าสู่ระบบก่อนครับ');
      const { error } = await supabase.rpc('upsert_my_bank_account', {
        p_user_id: Number(userId),
        p_bank_code: bankCode,
        p_account_no: accountNo,
        p_account_name: accountName.trim(),
      });
      if (error) throw new Error(error.message);
      Alert.alert('บันทึกสำเร็จ', 'บันทึกบัญชีธนาคารเรียบร้อยแล้ว', [{ text: 'ตกลง', onPress: () => router.back() }]);
    } catch (error) {
      Alert.alert('บันทึกไม่สำเร็จ', error instanceof Error ? error.message : 'เกิดข้อผิดพลาด');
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

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <View className="bg-[#f1f5f2] rounded-xl p-3.5 flex-row items-start">
            <FontAwesome name="info-circle" size={14} color="#5b8c4d" style={{ marginTop: 2 }} />
            <Text className="font-ibm text-[11px] text-slate-600 ml-2 flex-1 leading-5">
              ผู้ขาย: เงินขายสินค้าจะโอนเข้าบัญชีนี้{'\n'}ผู้ซื้อ: หากคำสั่งซื้อถูกยกเลิกหรือได้รับอนุมัติคืนเงิน เงินจะโอนคืนเข้าบัญชีนี้
            </Text>
          </View>

          <Text className="font-ibm-bold text-sm text-slate-800 mt-5 mb-2">ธนาคาร</Text>
          <View className="flex-row flex-wrap">
            {BANKS.map((bank) => {
              const selected = bank.code === bankCode;
              return (
                <TouchableOpacity
                  key={bank.code}
                  onPress={() => setBankCode(bank.code)}
                  className={`rounded-full border px-3.5 py-2 mr-2 mb-2 ${selected ? 'border-[#5b8c4d] bg-[#eef4ea]' : 'border-slate-200 bg-white'}`}
                >
                  <Text className={`text-xs ${selected ? 'font-ibm-bold text-[#365c2c]' : 'font-ibm text-slate-600'}`}>
                    {bank.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text className="font-ibm-bold text-sm text-slate-800 mt-4 mb-2">เลขบัญชี</Text>
          <TextInput
            value={accountNo}
            onChangeText={(text) => setAccountNo(text.replace(/\D/g, '').slice(0, 15))}
            placeholder="ตัวเลข 10–15 หลัก"
            placeholderTextColor="#a0aec0"
            keyboardType="number-pad"
            maxLength={15}
            className="bg-white border border-slate-200 rounded-xl px-3.5 py-3 font-ibm-bold text-sm text-slate-800"
          />

          <Text className="font-ibm-bold text-sm text-slate-800 mt-4 mb-2">ชื่อบัญชี</Text>
          <TextInput
            value={accountName}
            onChangeText={setAccountName}
            placeholder="ชื่อ-นามสกุล ตรงกับสมุดบัญชี"
            placeholderTextColor="#a0aec0"
            className="bg-white border border-slate-200 rounded-xl px-3.5 py-3 font-ibm-bold text-sm text-slate-800"
          />

          <TouchableOpacity
            onPress={handleSave}
            disabled={isSaving}
            className={`mt-6 py-3.5 rounded-xl items-center ${isSaving ? 'bg-slate-300' : 'bg-[#5b8c4d]'}`}
          >
            {isSaving ? <ActivityIndicator size="small" color="#fff" /> : (
              <Text className="font-ibm-bold text-white text-sm">บันทึกบัญชี</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}
