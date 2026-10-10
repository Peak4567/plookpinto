import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { authLoginComplete, authResendOtp, authSignupComplete } from '../../../lib/api/auth';
import { toThaiMessage } from '../../../lib/errors';
import { supabase } from '../../../lib/supabase';
import { firstParam } from '../../../lib/validate';

const RESEND_COOLDOWN_SECONDS = 60;

/**
 * Shared OTP screen for both flows (F.2 `login/verify-otp.tsx`):
 * - `mode: 'login'` — password already verified server-side (B.4 login step 5); needs
 *   `challenge_id` + `email`/`masked_email`. Verifying the code elevates the session via
 *   `auth-flow {action:'login_complete'}`.
 * - `mode: 'signup'` — registration email confirmation; needs `email`/`masked_email` only.
 *   Verifying the code elevates the session via `auth-flow {action:'signup_complete'}`.
 */
export default function VerifyOtpScreen() {
  const router = useRouter();
  const { setSessionFromFlow, setAuthBindPending } = useAuth();
  const rawParams = useLocalSearchParams<{
    mode: string | string[];
    challenge_id?: string | string[];
    email: string | string[];
    masked_email: string | string[];
    otp_sent?: string | string[];
  }>();

  const mode = firstParam(rawParams.mode) === 'signup' ? 'signup' : 'login';
  const challengeId = firstParam(rawParams.challenge_id);
  const email = firstParam(rawParams.email);
  const maskedEmail = firstParam(rawParams.masked_email) || email;
  // MUST-FIX #2: `login/index.tsx` routes an `EMAIL_NOT_CONFIRMED` login attempt here without
  // having just sent a fresh OTP (unlike every other entry point) — skip the "we just sent it"
  // cooldown in that case so the user can tap resend right away.
  const otpAlreadySent = firstParam(rawParams.otp_sent) !== 'false';

  const [code, setCode] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(otpAlreadySent ? RESEND_COOLDOWN_SECONDS : 0);
  const verifyingRef = useRef(false);
  const resendingRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleVerify = async () => {
    if (verifyingRef.current) return;
    const trimmed = code.trim();
    if (trimmed.length !== 6) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกรหัส OTP ให้ครบ 6 หลัก');
      return;
    }
    if (!email) {
      Alert.alert('ผิดพลาด', 'ไม่พบอีเมลสำหรับยืนยัน กรุณาเริ่มต้นใหม่');
      return;
    }

    verifyingRef.current = true;
    setIsVerifying(true);
    // MUST-FIX #1: `verifyOtp` below stores a session and fires `SIGNED_IN` on `AuthContext`
    // before `login_complete`/`signup_complete` has actually elevated it server-side. Tell
    // `AuthContext` to hold off calling `get_my_profile()` for that transient session until this
    // bind attempt settles (success or failure), so the user never flashes signed-out.
    setAuthBindPending(true);
    try {
      // Per auth-flow/index.ts (BE-1): the "Confirm signup" OTP is verified with `type:'email'`
      // (server checks `email_confirmed_at`, not the `amr` claim, for signup_complete) — the same
      // type GoTrue expects for the Magic Link-template login OTP. No need to try `type:'signup'`
      // as a fallback; that would just burn an extra OTP attempt on every signup verification.
      const { error: verifyError } = await supabase.auth.verifyOtp({ email, token: trimmed, type: 'email' });
      if (verifyError) {
        Alert.alert('ผิดพลาด', 'รหัสไม่ถูกต้องหรือหมดอายุ');
        return;
      }

      try {
        if (mode === 'signup') {
          const { profile } = await authSignupComplete();
          setSessionFromFlow(profile);
        } else {
          if (!challengeId) throw new Error('ไม่พบคำขอยืนยันตัวตน กรุณาเริ่มต้นใหม่');
          const { profile } = await authLoginComplete({ challenge_id: challengeId });
          setSessionFromFlow(profile);
        }
        router.replace('/account');
      } catch (bindErr) {
        await supabase.auth.signOut({ scope: 'local' });
        Alert.alert('ผิดพลาด', toThaiMessage(bindErr));
      }
    } finally {
      setAuthBindPending(false);
      verifyingRef.current = false;
      setIsVerifying(false);
    }
  };

  const handleResend = async () => {
    if (resendingRef.current || cooldown > 0) return;
    resendingRef.current = true;
    setIsResending(true);
    try {
      const result =
        mode === 'signup'
          ? await authResendOtp({ email, purpose: 'signup' })
          : await authResendOtp({ challenge_id: challengeId });
      const nextAllowed = Date.parse(result.next_allowed_at);
      const seconds = Number.isFinite(nextAllowed)
        ? Math.max(1, Math.round((nextAllowed - Date.now()) / 1000))
        : RESEND_COOLDOWN_SECONDS;
      setCooldown(seconds);
      Alert.alert('ส่งแล้ว', 'ส่งรหัส OTP ไปที่อีเมลของคุณอีกครั้งแล้ว');
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      resendingRef.current = false;
      setIsResending(false);
    }
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="text-lg font-ibm-bold text-slate-800">ยืนยันตัวตน</Text>
        <View className="w-10" />
      </View>

      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView className="flex-1 p-4 mt-4" showsVerticalScrollIndicator={false}>
          <View className="bg-white rounded-xl border border-slate-200 p-5 mb-6 items-center">
            <FontAwesome name="envelope-open-o" size={32} color="#5b8c4d" />
            <Text className="text-lg font-ibm-bold text-slate-800 mt-3 text-center">กรอกรหัสยืนยัน OTP</Text>
            <Text className="text-xs font-ibm text-slate-500 mt-1.5 text-center">
              เราได้ส่งรหัส 6 หลักไปที่{'\n'}
              <Text className="font-ibm-bold text-[#5b8c4d]">{maskedEmail || 'อีเมลของคุณ'}</Text>
            </Text>

            <TextInput
              className="w-full bg-[#f5f6f4] rounded-xl border border-slate-200 text-center text-2xl font-ibm-bold text-slate-800 mt-5 py-3"
              placeholder="000000"
              placeholderTextColor="#cbd5e1"
              keyboardType="number-pad"
              maxLength={6}
              value={code}
              onChangeText={(t) => setCode(t.replace(/[^0-9]/g, ''))}
              editable={!isVerifying}
              style={{ letterSpacing: 8 }}
            />

            <TouchableOpacity
              onPress={handleVerify}
              disabled={isVerifying || code.trim().length !== 6}
              className={`w-full rounded-xl py-3.5 items-center justify-center mt-5 ${
                isVerifying || code.trim().length !== 6 ? 'bg-slate-300' : 'bg-[#6b9649] active:bg-[#587d3c]'
              }`}
            >
              {isVerifying ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text className="text-base font-ibm-bold text-white">ยืนยัน</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleResend}
              disabled={isResending || cooldown > 0}
              className="mt-4 py-1"
            >
              {isResending ? (
                <ActivityIndicator size="small" color="#5b8c4d" />
              ) : (
                <Text className={`text-xs font-ibm-bold ${cooldown > 0 ? 'text-slate-400' : 'text-[#5b8c4d]'}`}>
                  {cooldown > 0 ? `ส่งรหัสอีกครั้งได้ในอีก ${cooldown} วินาที` : 'ส่งรหัส OTP อีกครั้ง'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
