import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { isStepUpCancelled, useStepUp } from '../../../hooks/useStepUp';
import { authChangeEmailStart } from '../../../lib/api/auth';
import { runEmailChange } from '../../../lib/authFlow';
import { toThaiMessage } from '../../../lib/errors';
import { isValidEmail } from '../../../lib/validate';

/**
 * Email change (AUTH-MIGRATION-DESIGN K Q5). Requires a fresh step-up (Q6, purpose `change_email`).
 * Step 1: send an OTP to the NEW address. Step 2: verify it; the server notifies the OLD address.
 */
export default function ChangeEmailScreen() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();
  const { refreshProfile, setAuthBindPending } = useAuth();
  const stepUp = useStepUp();

  const [newEmail, setNewEmail] = useState('');
  const [challenge, setChallenge] = useState<{ challengeId: string; maskedEmail: string; email: string } | null>(null);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendCode = async () => {
    const email = newEmail.trim().toLowerCase();
    if (!isValidEmail(email)) {
      setError('รูปแบบอีเมลไม่ถูกต้อง');
      return;
    }
    if (profile?.email && email === profile.email.toLowerCase()) {
      setError('อีเมลใหม่ต้องไม่ซ้ำกับอีเมลเดิม');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const out = await stepUp.runWithStepUp(() => authChangeEmailStart({ new_email: email }), 'change_email');
      setChallenge({ challengeId: out.challenge_id, maskedEmail: out.masked_email, email });
      setOtp('');
    } catch (err) {
      if (!isStepUpCancelled(err)) setError(toThaiMessage(err));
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
    setAuthBindPending(true); // the verified OTP session is transient until change_email_complete settles
    let verified = false;
    try {
      await runEmailChange({ challengeId: challenge.challengeId, newEmail: challenge.email, otp: token, onOtpVerified: () => { verified = true; } });
      await refreshProfile();
      Alert.alert('สำเร็จ', 'เปลี่ยนอีเมลเรียบร้อยแล้ว ระบบได้แจ้งเตือนไปยังอีเมลเดิมแล้ว', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (err) {
      // OTP verified but completion failed: re-sync the session/profile before showing the error
      if (verified) await refreshProfile();
      setError(toThaiMessage(err));
    } finally {
      setAuthBindPending(false);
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
                  ระบบจะส่งรหัส OTP ไปยังอีเมลใหม่ และแจ้งเตือนไปยังอีเมลเดิม
                </Text>
                <TouchableOpacity
                  onPress={sendCode}
                  disabled={busy}
                  className={`mt-4 py-3 rounded-xl items-center ${busy ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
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

      {stepUp.modal}
    </View>
  );
}
