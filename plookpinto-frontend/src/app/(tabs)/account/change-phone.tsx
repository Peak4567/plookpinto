import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { isStepUpCancelled, useStepUp } from '../../../hooks/useStepUp';
import { changeMyPhone } from '../../../lib/api/profile';
import { toThaiMessage } from '../../../lib/errors';
import { isValidThaiPhone } from '../../../lib/validate';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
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
      // Server enforces the step-up ('phone_change' grant, single use, 10 min); the hook asks for the OTP and retries once.
      await stepUp.runWithStepUp(() => changeMyPhone(phone), 'change_phone');
      await refreshProfile();
      Alert.alert('สำเร็จ', 'เปลี่ยนเบอร์โทรศัพท์เรียบร้อยแล้ว', [{ text: 'ตกลง', onPress: () => router.back() }]);
    } catch (err) {
      if (!isStepUpCancelled(err)) setError(toThaiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title={'เปลี่ยนเบอร์โทรศัพท์'}/>

      {!ready ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <View className="bg-white rounded-card border border-line p-4">
            <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">เบอร์โทรศัพท์ปัจจุบัน</Text>
            <Text className="text-body font-kanit-medium text-ink mb-4">{profile?.phone || 'ยังไม่ได้ระบุเบอร์โทรศัพท์'}</Text>

            <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">เบอร์โทรศัพท์ใหม่</Text>
            <View className="bg-page border border-line rounded-card px-3 flex-row items-center">
              <Ionicons name="phone-portrait-outline" size={18} color={colors.ink4} />
              <TextInput
                value={newPhone}
                onChangeText={setNewPhone}
                placeholder="เช่น 0812345678"
                placeholderTextColor={colors.ink4}
                keyboardType="phone-pad"
                autoComplete="tel"
                maxLength={12}
                editable={!busy}
                returnKeyType="done"
                onSubmitEditing={submit}
                accessibilityLabel="เบอร์โทรศัพท์ใหม่"
                className="flex-1 ml-2.5 py-2.5 font-kanit text-body text-ink"
              />
            </View>

            {/* [OTP DISABLED TEMPORARILY] ปิดข้อความแจ้งยืนยันรหัส OTP ชั่วคราว
            <View className="mt-3 flex-row items-start bg-brand-soft border border-brand-line rounded-card p-3">
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.brand} style={{ marginTop: 2 }} />
              <Text className="flex-1 text-caption font-kanit text-ink-2 ml-2 leading-4">
                เพื่อความปลอดภัย ระบบจะส่งรหัส OTP ไปยังอีเมลของบัญชีคุณเพื่อยืนยันตัวตนก่อนเปลี่ยนเบอร์
                (ไม่มีการส่ง SMS)
              </Text>
            </View>
            */}

            <TouchableOpacity
              onPress={submit}
              disabled={busy || newPhone.trim() === ''}
              accessibilityRole="button"
              accessibilityLabel="ยืนยันการเปลี่ยนเบอร์โทรศัพท์"
              className={`mt-4 py-3 rounded-card items-center ${busy || newPhone.trim() === '' ? 'bg-slate-300' : 'bg-brand'}`}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.card} />
              ) : (
                <Text className="font-kanit-medium text-white text-body">ยืนยันและเปลี่ยนเบอร์โทรศัพท์</Text>
              )}
            </TouchableOpacity>

            {error ? <Text className="font-kanit text-small text-sale mt-3">{error}</Text> : null}
          </View>
          <DoodleFill />
        </ScrollView>
      )}

      {stepUp.modal}
    </View>
  );
}
