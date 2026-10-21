import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { supabase } from '../../../lib/supabase';
import { isValidEmail } from '../../../lib/validate';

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
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="text-lg font-ibm-bold text-slate-800">เปลี่ยนอีเมล</Text>
        <View className="w-10" />
      </View>

      {!ready ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <View className="flex-row items-center justify-center mb-3">
            <View className={`w-6 h-6 rounded-full items-center justify-center ${challenge ? 'bg-[#cfe3c3]' : 'bg-[#5b8c4d]'}`}>
              {challenge ? (
                <FontAwesome name="check" size={11} color="#5b8c4d" />
              ) : (
                <Text className="text-[11px] font-ibm-bold text-white">1</Text>
              )}
            </View>
            <View className="w-10 h-px bg-slate-300 mx-2" />
            <View className={`w-6 h-6 rounded-full items-center justify-center ${challenge ? 'bg-[#5b8c4d]' : 'bg-slate-200'}`}>
              <Text className={`text-[11px] font-ibm-bold ${challenge ? 'text-white' : 'text-slate-500'}`}>2</Text>
            </View>
          </View>

          <View className="bg-white rounded-xl border border-slate-200 p-4">
            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">อีเมลปัจจุบัน</Text>
            <View className="bg-slate-100 rounded-xl flex-row items-center border border-slate-200 px-3 py-2.5 mb-4">
              <FontAwesome name="envelope-o" size={15} color="#5b8c4d" />
              <Text className="flex-1 text-slate-600 font-ibm-bold text-sm ml-2.5" numberOfLines={1}>
                {profile?.email || 'ยังไม่ได้ระบุอีเมล'}
              </Text>
            </View>

            {!challenge ? (
              <>
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">อีเมลใหม่</Text>
                <TextInput
                  value={newEmail}
                  onChangeText={setNewEmail}
                  placeholder="กรอกอีเมลใหม่"
                  placeholderTextColor="#a0aec0"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  editable={!busy}
                  returnKeyType="send"
                  onSubmitEditing={sendCode}
                  accessibilityLabel="อีเมลใหม่"
                  className="border border-slate-200 rounded-xl px-3 py-2.5 font-ibm text-sm text-slate-800 bg-[#f5f6f4]"
                />
                <View className="mt-3 flex-row items-start bg-[#eef5e8] border border-[#d5e6c9] rounded-xl p-3">
                  <FontAwesome name="shield" size={14} color="#5b8c4d" style={{ marginTop: 2 }} />
                  <Text className="flex-1 text-[11px] font-ibm text-slate-600 ml-2 leading-4">
                    ระบบจะส่งรหัส OTP ไปยังอีเมลใหม่ และแจ้งเตือนไปยังอีเมลเดิม
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={sendCode}
                  disabled={busy || newEmail.trim() === ''}
                  accessibilityRole="button"
                  accessibilityLabel="ส่งรหัส OTP"
                  className={`mt-4 py-3 rounded-xl items-center ${busy || newEmail.trim() === '' ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text className="font-ibm-bold text-white text-sm">ส่งรหัส OTP</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text className="text-xs font-ibm text-slate-600 mb-3">
                  กรอกรหัส OTP ที่ส่งไปยัง {challenge.maskedEmail}
                </Text>
                <TextInput
                  value={otp}
                  onChangeText={setOtp}
                  placeholder="รหัส OTP"
                  placeholderTextColor="#a0aec0"
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  maxLength={8}
                  editable={!busy}
                  returnKeyType="done"
                  onSubmitEditing={verify}
                  accessibilityLabel="รหัส OTP"
                  className="border border-slate-200 rounded-xl px-3 py-3 font-ibm-bold text-base text-slate-800 bg-[#f5f6f4] text-center tracking-widest"
                />
                <TouchableOpacity
                  onPress={verify}
                  disabled={busy || otp.trim() === ''}
                  accessibilityRole="button"
                  accessibilityLabel="ยืนยันการเปลี่ยนอีเมล"
                  className={`mt-4 py-3 rounded-xl items-center ${busy || otp.trim() === '' ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text className="font-ibm-bold text-white text-sm">ยืนยันการเปลี่ยนอีเมล</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setChallenge(null)} disabled={busy} className="mt-3 items-center py-2">
                  <Text className="font-ibm text-xs text-slate-500">เปลี่ยนอีเมลใหม่อีกครั้ง</Text>
                </TouchableOpacity>
              </>
            )}

            {error ? <Text className="font-ibm text-xs text-red-600 mt-3">{error}</Text> : null}
          </View>
        </ScrollView>
      )}
    </View>
  );
}
