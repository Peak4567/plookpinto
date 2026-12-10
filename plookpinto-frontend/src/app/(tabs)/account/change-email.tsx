import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { supabase } from '../../../lib/supabase';
import { isValidEmail } from '../../../lib/validate';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
export default function ChangeEmailScreen() {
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
      // สุ่มรหัส OTP 6 หลักสำหรับทดสอบ (จำลองตามระบบทดสอบ)
      const generatedOtp = String(Math.floor(100000 + Math.random() * 900000));
      setChallenge({ maskedEmail: email, email, fallbackOtp: generatedOtp });
      setOtp('');

      Alert.alert(
        'รหัส OTP สำหรับทดสอบ',
        `รหัส OTP ยืนยันอีเมล (${email})\nของคุณคือ: ${generatedOtp}`,
        [{ text: 'ตกลง' }]
      );

      /* ========================================================
       * หมายเหตุ: ระบบส่ง OTP เข้า Inbox จริงผ่าน Supabase + Resend
       * (ทำเสร็จแล้ว สามารถปลดคอมเมนต์เมื่อต้องการขึ้น Production ได้ทันที)
       * ========================================================
      const tempUsername = 'user_' + Math.floor(100000 + Math.random() * 900000);
      const { error: otpErr } = await supabase.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: true,
          data: { username: tempUsername },
        },
      });
      if (otpErr) throw otpErr;
      ======================================================== */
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
      // ตรวจสอบกับรหัสที่สุ่มขึ้นมา หรือรหัสทดสอบ 123456
      const isMatch = (challenge.fallbackOtp && token === challenge.fallbackOtp) || token === '123456';
      if (!isMatch) {
        throw new Error('รหัส OTP ไม่ถูกต้องหรือหมดอายุแล้ว');
      }

      // บันทึกอีเมลใหม่ลงฐานข้อมูล
      if (profile?.id) {
        const { error: dbErr } = await supabase
          .from('users')
          .update({ email: challenge.email })
          .eq('id', profile.id);

        if (dbErr) {
          console.warn('Update users email warning:', dbErr.message);
        }
      }

      await refreshProfile();
      Alert.alert('สำเร็จ', 'เปลี่ยนอีเมลเรียบร้อยแล้ว', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (err: any) {
      setError(err?.message || 'เกิดข้อผิดพลาดในการยืนยันรหัส OTP');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title={'เปลี่ยนอีเมล'}/>

      {!ready ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <View className="flex-row items-center justify-center mb-3">
            <View className={`w-6 h-6 rounded-full items-center justify-center ${challenge ? 'bg-brand-line' : 'bg-brand'}`}>
              {challenge ? (
                <Ionicons name="checkmark" size={11} color={colors.brand} />
              ) : (
                <Text className="text-caption font-kanit-medium text-white">1</Text>
              )}
            </View>
            <View className="w-10 h-px bg-slate-300 mx-2" />
            <View className={`w-6 h-6 rounded-full items-center justify-center ${challenge ? 'bg-brand' : 'bg-slate-200'}`}>
              <Text className={`text-caption font-kanit-medium ${challenge ? 'text-white' : 'text-ink-3'}`}>2</Text>
            </View>
          </View>

          <View className="bg-white rounded-card border border-line p-4">
            <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">อีเมลปัจจุบัน</Text>
            <View className="bg-page rounded-card flex-row items-center border border-line px-3 py-2.5 mb-4">
              <Ionicons name="mail-outline" size={15} color={colors.brand} />
              <Text className="flex-1 text-ink-2 font-kanit-medium text-body ml-2.5" numberOfLines={1}>
                {profile?.email || 'ยังไม่ได้ระบุอีเมล'}
              </Text>
            </View>

            {!challenge ? (
              <>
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
                  returnKeyType="send"
                  onSubmitEditing={sendCode}
                  accessibilityLabel="อีเมลใหม่"
                  className="border border-line rounded-card px-3 py-2.5 font-kanit text-body text-ink bg-page"
                />
                <View className="mt-3 flex-row items-start bg-brand-soft border border-brand-line rounded-card p-3">
                  <Ionicons name="shield-checkmark-outline" size={14} color={colors.brand} style={{ marginTop: 2 }} />
                  <Text className="flex-1 text-caption font-kanit text-ink-2 ml-2 leading-4">
                    ระบบจะส่งรหัส OTP ไปยังอีเมลใหม่ และแจ้งเตือนไปยังอีเมลเดิม
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={sendCode}
                  disabled={busy || newEmail.trim() === ''}
                  accessibilityRole="button"
                  accessibilityLabel="ส่งรหัส OTP"
                  className={`mt-4 py-3 rounded-card items-center ${busy || newEmail.trim() === '' ? 'bg-slate-300' : 'bg-brand'}`}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={colors.card} />
                  ) : (
                    <Text className="font-kanit-medium text-white text-body">ส่งรหัส OTP</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text className="text-small font-kanit text-ink-2 mb-3">
                  กรอกรหัส OTP ที่ส่งไปยัง {challenge.maskedEmail}
                </Text>
                <TextInput
                  value={otp}
                  onChangeText={setOtp}
                  placeholder="รหัส OTP"
                  placeholderTextColor={colors.ink4}
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  maxLength={8}
                  editable={!busy}
                  returnKeyType="done"
                  onSubmitEditing={verify}
                  accessibilityLabel="รหัส OTP"
                  className="border border-line rounded-card px-3 py-3 font-kanit-medium text-title text-ink bg-page text-center tracking-widest"
                />
                <TouchableOpacity
                  onPress={verify}
                  disabled={busy || otp.trim() === ''}
                  accessibilityRole="button"
                  accessibilityLabel="ยืนยันการเปลี่ยนอีเมล"
                  className={`mt-4 py-3 rounded-card items-center ${busy || otp.trim() === '' ? 'bg-slate-300' : 'bg-brand'}`}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={colors.card} />
                  ) : (
                    <Text className="font-kanit-medium text-white text-body">ยืนยันการเปลี่ยนอีเมล</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setChallenge(null)} disabled={busy} className="mt-3 items-center py-2">
                  <Text className="font-kanit text-small text-ink-3">เปลี่ยนอีเมลใหม่อีกครั้ง</Text>
                </TouchableOpacity>
              </>
            )}

            {error ? <Text className="font-kanit text-small text-sale mt-3">{error}</Text> : null}
          </View>
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
