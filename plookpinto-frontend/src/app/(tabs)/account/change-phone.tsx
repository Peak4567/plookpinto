import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { isStepUpCancelled, useStepUp } from '../../../hooks/useStepUp';
import { callRpc } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { isValidThaiPhone } from '../../../lib/validate';

/**
 * Phone change. There is no SMS OTP, so ownership of the ACCOUNT is verified instead: `change_my_phone`
 * requires a fresh step-up (email OTP, same mechanism as bank account / email change). The phone is
 * not verified as reachable; it is only contact info for deliveries.
 */
export default function ChangePhoneScreen() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();
  const { refreshProfile } = useAuth();
  const stepUp = useStepUp();

  const [newPhone, setNewPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const phone = newPhone.replace(/[\s-]/g, '');
    if (!isValidThaiPhone(phone)) {
      setError('เบอร์โทรศัพท์ต้องเป็นตัวเลข 9-10 หลัก ขึ้นต้นด้วย 0');
      return;
    }
    if (profile?.phone && phone === profile.phone.replace(/[\s-]/g, '')) {
      setError('เบอร์โทรศัพท์ใหม่ต้องไม่ซ้ำกับเบอร์เดิม');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Server enforces the step-up ('email_change' grant, single use, 10 min); the hook asks for the OTP and retries once.
      await stepUp.runWithStepUp(() => callRpc('change_my_phone', { p_phone: phone }), 'change_email');
      await refreshProfile();
      Alert.alert('สำเร็จ', 'เปลี่ยนเบอร์โทรศัพท์เรียบร้อยแล้ว', [{ text: 'ตกลง', onPress: () => router.back() }]);
    } catch (err) {
      if (!isStepUpCancelled(err)) setError(toThaiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity
          onPress={() => router.back()}
          className="flex-row items-center"
          accessibilityRole="button"
          accessibilityLabel="กลับ"
        >
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="text-lg font-ibm-bold text-slate-800">เปลี่ยนเบอร์โทรศัพท์</Text>
        <View className="w-10" />
      </View>

      {!ready ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <View className="bg-white rounded-xl border border-slate-200 p-4">
            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">เบอร์โทรศัพท์ปัจจุบัน</Text>
            <Text className="text-sm font-ibm-bold text-slate-800 mb-4">{profile?.phone || 'ยังไม่ได้ระบุเบอร์โทรศัพท์'}</Text>

            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">เบอร์โทรศัพท์ใหม่</Text>
            <View className="bg-[#f5f6f4] border border-slate-200 rounded-xl px-3 flex-row items-center">
              <FontAwesome name="mobile" size={18} color="#94a3b8" />
              <TextInput
                value={newPhone}
                onChangeText={setNewPhone}
                placeholder="เช่น 0812345678"
                placeholderTextColor="#a0aec0"
                keyboardType="phone-pad"
                autoComplete="tel"
                maxLength={12}
                editable={!busy}
                returnKeyType="done"
                onSubmitEditing={submit}
                accessibilityLabel="เบอร์โทรศัพท์ใหม่"
                className="flex-1 ml-2.5 py-2.5 font-ibm text-sm text-slate-800"
              />
            </View>

            <View className="mt-3 flex-row items-start bg-[#eef5e8] border border-[#d5e6c9] rounded-xl p-3">
              <FontAwesome name="shield" size={14} color="#5b8c4d" style={{ marginTop: 2 }} />
              <Text className="flex-1 text-[11px] font-ibm text-slate-600 ml-2 leading-4">
                เพื่อความปลอดภัย ระบบจะส่งรหัส OTP ไปยังอีเมลของบัญชีคุณเพื่อยืนยันตัวตนก่อนเปลี่ยนเบอร์
                (ไม่มีการส่ง SMS)
              </Text>
            </View>

            <TouchableOpacity
              onPress={submit}
              disabled={busy || newPhone.trim() === ''}
              accessibilityRole="button"
              accessibilityLabel="ยืนยันการเปลี่ยนเบอร์โทรศัพท์"
              className={`mt-4 py-3 rounded-xl items-center ${busy || newPhone.trim() === '' ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text className="font-ibm-bold text-white text-sm">ยืนยันและเปลี่ยนเบอร์โทรศัพท์</Text>
              )}
            </TouchableOpacity>

            {error ? <Text className="font-ibm text-xs text-red-600 mt-3">{error}</Text> : null}
          </View>
        </ScrollView>
      )}

      {stepUp.modal}
    </View>
  );
}
