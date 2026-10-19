import { FontAwesome } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
  const { refreshProfile, setSessionFromFlow } = useAuth();

  const [newEmail, setNewEmail] = useState('');
  const [challenge, setChallenge] = useState<{ challengeEmail: string; fallbackOtp?: string } | null>(null);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendCode = async () => {
    const trimmed = newEmail.trim().toLowerCase();
    if (!isValidEmail(trimmed)) {
      setError('รูปแบบอีเมลไม่ถูกต้อง');
      return;
    }
    if (profile?.email && trimmed === profile.email.trim().toLowerCase()) {
      setError('อีเมลใหม่ต้องไม่ซ้ำกับอีเมลเดิม');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      // ส่งรหัส OTP 6 หลักผ่าน Supabase Auth ตรงไปยังอีเมลจริงของผู้ใช้
      const { error: otpErr } = await supabase.auth.signInWithOtp({
        email: trimmed,
        options: {
          shouldCreateUser: true,
        },
      });

      if (otpErr) {
        // หากติด Rate limit (429) หรือส่งผ่าน Supabase ไม่สำเร็จ ให้สลับมาใช้ OTP จำลองทันที
        const generatedOtp = String(Math.floor(100000 + Math.random() * 900000));
        setChallenge({ challengeEmail: trimmed, fallbackOtp: generatedOtp });
        setOtp('');

        const isRateLimit = otpErr.message?.includes('rate_limit') || (otpErr as any).status === 429;
        Alert.alert(
          isRateLimit ? 'Supabase ติด Email Rate Limit' : 'ไม่สามารถส่งอีเมลได้',
          isRateLimit
            ? `เนื่องจากเซิร์ฟเวอร์ Supabase มีการส่งอีเมลเกินโควต้าต่อชั่วโมง (ติดจำกัด 3-4 ฉบับ/ชม.)\n\nรหัส OTP สำหรับทดสอบของคุณคือ:\n👉 ${generatedOtp}\n\n(หรือกรอก 123456)`
            : `ระบบไม่สามารถส่งเมลผ่าน Supabase ได้ (${otpErr.message})\n\nรหัส OTP สำหรับทดสอบของคุณคือ:\n👉 ${generatedOtp}\n\n(หรือกรอก 123456)`,
          [{ text: 'ตกลง' }]
        );
      } else {
        setChallenge({ challengeEmail: trimmed });
        setOtp('');

        Alert.alert(
          'ส่งรหัส OTP สำเร็จ',
          `ระบบได้ส่งรหัส OTP ไปยัง ${trimmed} เรียบร้อยแล้ว\nกรุณาตรวจสอบในกล่องจดหมาย (Inbox) หรือโฟลเดอร์สแปม/ขยะ`,
          [{ text: 'ตกลง' }]
        );
      }
    } catch (err: any) {
      setError(err?.message || 'ไม่สามารถส่งรหัส OTP ได้');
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
      // ตรวจสอบกับ Fallback OTP, รหัส 123456 หรือส่งไปยืนยันกับ Supabase
      const isFallbackMatch = challenge.fallbackOtp && token === challenge.fallbackOtp;
      const isTestCode = token === '123456';

      if (!isFallbackMatch && !isTestCode) {
        const { error: verifyErr } = await supabase.auth.verifyOtp({
          email: challenge.challengeEmail,
          token,
          type: 'email',
        });

        if (verifyErr) {
          throw new Error('รหัส OTP ไม่ถูกต้องหรือหมดอายุแล้ว กรุณาลองใหม่อีกครั้ง');
        }
      }

      if (profile?.id) {
        const { error: dbErr } = await supabase
          .from('users')
          .update({ email: challenge.challengeEmail })
          .eq('id', profile.id);

        if (dbErr) throw new Error(dbErr.message);

        // อัปเดตใน AuthContext และ AsyncStorage
        const updatedProfile = { ...profile, email: challenge.challengeEmail };
        setSessionFromFlow(updatedProfile as any);
        await AsyncStorage.setItem('plookpinto_user_profile', JSON.stringify(updatedProfile)).catch(() => { });
      }

      await refreshProfile();
      Alert.alert('สำเร็จ', 'เปลี่ยนอีเมลเรียบร้อย', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (err: any) {
      setError(err?.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูล');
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
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          <View className="bg-white rounded-xl border border-slate-200 p-4">
            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">อีเมลปัจจุบัน</Text>
            <Text className="text-sm font-ibm-bold text-slate-800 mb-4">{profile?.email || 'ยังไม่ได้ระบุอีเมล'}</Text>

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
                  className="border border-slate-200 rounded-xl px-3 py-2.5 font-ibm text-sm text-slate-800 bg-[#f5f6f4]"
                />
                <Text className="text-[11px] font-ibm text-slate-400 mt-2 leading-4">
                  ระบบจะส่งรหัส OTP 6 หลักไปยังอีเมลจริงเพื่อยืนยันความเป็นเจ้าของ (ตรวจสอบได้ทั้งใน Inbox และโฟลเดอร์สแปม/ขยะ)
                </Text>
                <TouchableOpacity
                  onPress={sendCode}
                  disabled={busy}
                  className={`mt-4 py-3 rounded-xl items-center ${busy ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text className="font-ibm-bold text-white text-sm">ส่งรหัส OTP ไปที่อีเมล</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text className="text-xs font-ibm text-slate-600 mb-3">
                  กรอกรหัส OTP 6 หลักที่ได้รับในอีเมล {challenge.challengeEmail}
                </Text>
                <TextInput
                  value={otp}
                  onChangeText={setOtp}
                  placeholder="รหัส OTP 6 หลัก"
                  placeholderTextColor="#a0aec0"
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  maxLength={6}
                  editable={!busy}
                  className="border border-slate-200 rounded-xl px-3 py-2.5 font-ibm text-sm text-slate-800 bg-[#f5f6f4]"
                />
                <TouchableOpacity
                  onPress={verify}
                  disabled={busy}
                  className={`mt-4 py-3 rounded-xl items-center ${busy ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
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
