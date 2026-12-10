import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { callRpc } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { isValidEmail } from '../../../lib/validate';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';

/**
 * [OTP DISABLED TEMPORARILY]
 * Direct email change via `change_my_email` RPC without OTP.
 * Original 2-step OTP email-change flow is preserved in comments below.
 */
export default function ChangeEmailScreen() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();
  const { refreshProfile } = useAuth();

  const [newEmail, setNewEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    const email = newEmail.trim().toLowerCase();
    if (!isValidEmail(email)) {
      setError('รูปแบบอีเมลไม่ถูกต้อง');
      return;
    }
    if (profile?.email && email === profile.email.trim().toLowerCase()) {
      setError('อีเมลใหม่ต้องไม่ซ้ำกับอีเมลเดิม');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await callRpc('change_my_email', { p_new_email: email });
      await refreshProfile();
      Alert.alert('สำเร็จ', 'เปลี่ยนอีเมลเรียบร้อยแล้ว', [{ text: 'ตกลง', onPress: () => router.back() }]);
    } catch (err) {
      setError(toThaiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title={'เปลี่ยนอีเมล'} />

      {!ready ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="bg-white rounded-card border border-line p-4">
            <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">อีเมลปัจจุบัน</Text>
            <View className="bg-page rounded-card flex-row items-center border border-line px-3 py-2.5 mb-4">
              <Ionicons name="mail-outline" size={15} color={colors.brand} />
              <Text className="flex-1 text-ink-2 font-kanit-medium text-body ml-2.5" numberOfLines={1}>
                {profile?.email || 'ยังไม่ได้ระบุอีเมล'}
              </Text>
            </View>

            <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">อีเมลใหม่</Text>
            <TextInput
              value={newEmail}
              onChangeText={setNewEmail}
              placeholder="กรอกอีเมลใหม่"
              placeholderTextColor={colors.ink4}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              editable={!busy}
              returnKeyType="done"
              onSubmitEditing={handleSave}
              accessibilityLabel="อีเมลใหม่"
              className="border border-line rounded-card px-3 py-2.5 font-kanit text-body text-ink bg-page"
            />

            <TouchableOpacity
              onPress={handleSave}
              disabled={busy || newEmail.trim() === ''}
              accessibilityRole="button"
              accessibilityLabel="บันทึกอีเมลใหม่"
              className={`mt-4 py-3 rounded-card items-center ${busy || newEmail.trim() === '' ? 'bg-slate-300' : 'bg-brand'}`}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.card} />
              ) : (
                <Text className="font-kanit-medium text-white text-body">ยืนยันและเปลี่ยนอีเมล</Text>
              )}
            </TouchableOpacity>

            {error ? <Text className="font-kanit text-small text-sale mt-3">{error}</Text> : null}
          </View>
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}

/* ============================================================================
 * [OTP DISABLED TEMPORARILY] Original 2-step OTP ChangeEmailScreen (preserved)
 * ============================================================================
import { supabase } from '../../../lib/supabase';

export default function ChangeEmailScreenOtpBackup() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();
  const { refreshProfile } = useAuth();

  const [newEmail, setNewEmail] = useState('');
  const [challenge, setChallenge] = useState<{ maskedEmail: string; email: string; fallbackOtp?: string } | null>(null);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendCode = async () => {
    const email = newEmail.trim().toLowerCase();
    if (!isValidEmail(email)) {
      setError('รูปแบบอีเมลไม่ถูกต้อง');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const generatedOtp = String(Math.floor(100000 + Math.random() * 900000));
      setChallenge({ maskedEmail: email, email, fallbackOtp: generatedOtp });
      setOtp('');
      Alert.alert(
        'รหัส OTP สำหรับทดสอบ',
        `รหัส OTP ยืนยันอีเมล (${email})\nของคุณคือ: ${generatedOtp}`,
        [{ text: 'ตกลง' }]
      );
    } catch (err: any) {
      setError(err?.message || 'เกิดข้อผิดพลาดในการส่งรหัส OTP');
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!challenge) return;
    const token = otp.trim();
    if (token === '') {
      setError('กรุณากรอกรหัส OTP');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const isMatch = (challenge.fallbackOtp && token === challenge.fallbackOtp) || token === '123456';
      if (!isMatch) throw new Error('รหัส OTP ไม่ถูกต้องหรือหมดอายุแล้ว');
      if (profile?.id) {
        await supabase.from('users').update({ email: challenge.email }).eq('id', profile.id);
      }
      await refreshProfile();
      Alert.alert('สำเร็จ', 'เปลี่ยนอีเมลเรียบร้อยแล้ว', [{ text: 'ตกลง', onPress: () => router.back() }]);
    } catch (err: any) {
      setError(err?.message || 'เกิดข้อผิดพลาดในการยืนยันรหัส OTP');
    } finally {
      setBusy(false);
    }
  };
  return null;
}
============================================================================ */
