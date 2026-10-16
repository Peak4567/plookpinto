import { FontAwesome } from '@expo/vector-icons';
import * as Device from 'expo-device';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  BackHandler,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { loginComplete } from '../../../lib/authFlow';
import { authResendOtp, authSignupComplete } from '../../../lib/api/auth';
import { ApiError } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { supabase } from '../../../lib/supabase';
import { firstParam } from '../../../lib/validate';

const RESEND_COOLDOWN_SECONDS = 60;
const OTP_LENGTH = 6;

/** Positive integer consent version from route params, or null when missing/invalid. */
function toVersion(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

/**
 * Shared OTP screen (AUTH-MIGRATION-DESIGN §A.4, §K Q2):
 * - `mode: 'login'`: password already checked by `login_start`; needs `challenge_id` + `email`.
 *   Verify the code, then `login_complete` (with a device label), then adopt the profile.
 * - `mode: 'signup'`: confirms the registration email; needs `email`. Verify the code, then
 *   `signup_complete`, then adopt the profile.
 * Stays on screen until the server bind succeeds. On a failed bind the transient session is dropped.
 */
export default function VerifyOtpScreen() {
  const router = useRouter();
  const { setSessionFromFlow, setAuthBindPending } = useAuth();
  const rawParams = useLocalSearchParams<{
    mode?: string | string[];
    challenge_id?: string | string[];
    email?: string | string[];
    masked_email?: string | string[];
    accepted_terms_version?: string | string[];
    accepted_privacy_version?: string | string[];
  }>();

  const mode: 'login' | 'signup' = firstParam(rawParams.mode) === 'signup' ? 'signup' : 'login';
  const challengeId = firstParam(rawParams.challenge_id);
  const email = firstParam(rawParams.email);
  const maskedEmail = firstParam(rawParams.masked_email) || email;
  // Consent versions chosen on the register screen; sent to signup_complete (server requires them).
  const acceptedTermsVersion = toVersion(firstParam(rawParams.accepted_terms_version));
  const acceptedPrivacyVersion = toVersion(firstParam(rawParams.accepted_privacy_version));

  const [code, setCode] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);
  const verifyingRef = useRef(false);
  const resendingRef = useRef(false);
  // True between a successful verifyOtp and a successful bind (login_complete / signup_complete).
  const sessionPendingBindRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  // Guards setState/session adoption after unmount (a local signOut may already have run).
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // No leaving the screen while a verification/bind is in flight (hardware back too).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => verifyingRef.current);
    return () => sub.remove();
  }, []);

  // Leaving before the bind completes: drop the transient, non-elevated Supabase session.
  useEffect(() => {
    return () => {
      if (sessionPendingBindRef.current) {
        sessionPendingBindRef.current = false;
        setAuthBindPending(false);
        supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      }
    };
  }, [setAuthBindPending]);

  const dropPendingSession = async () => {
    sessionPendingBindRef.current = false;
    setAuthBindPending(false);
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  };

  const handleVerify = async () => {
    if (verifyingRef.current) return;
    const trimmed = code.trim();
    if (trimmed.length !== OTP_LENGTH) {
      Alert.alert('แจ้งเตือน', `กรุณากรอกรหัส OTP ให้ครบ ${OTP_LENGTH} หลัก`);
      return;
    }
    if (!email || (mode === 'login' && !challengeId)) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลการยืนยันตัวตน กรุณาเริ่มต้นใหม่');
      return;
    }
    if (mode === 'signup' && (acceptedTermsVersion === null || acceptedPrivacyVersion === null)) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลการยอมรับเอกสาร กรุณาลงทะเบียนใหม่');
      return;
    }

    verifyingRef.current = true;
    setIsVerifying(true);
    // verifyOtp stores a session that fires SIGNED_IN before the server has elevated it (see
    // AuthContext.setAuthBindPending). Hold the profile load until the bind settles.
    setAuthBindPending(true);
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({ email, token: trimmed, type: 'email' });
      if (verifyError) {
        setAuthBindPending(false);
        Alert.alert('ผิดพลาด', 'รหัสไม่ถูกต้องหรือหมดอายุ');
        return;
      }
      sessionPendingBindRef.current = true;

      try {
        if (mode === 'signup') {
          const { profile } = await authSignupComplete({
            accepted_terms_version: acceptedTermsVersion ?? 0,
            accepted_privacy_version: acceptedPrivacyVersion ?? 0,
          });
          sessionPendingBindRef.current = false;
          setAuthBindPending(false);
          if (!mountedRef.current) return;
          setSessionFromFlow(profile);
        } else {
          const profile = await loginComplete(challengeId, Device.modelName ?? 'อุปกรณ์นี้');
          sessionPendingBindRef.current = false;
          setAuthBindPending(false);
          if (!mountedRef.current) return;
          setSessionFromFlow(profile);
        }
        router.replace('/home');
      } catch (bindErr) {
        await dropPendingSession();
        if (bindErr instanceof ApiError && bindErr.code === 'CONSENT_OUTDATED') {
          // The account exists but no consent was recorded. After login the app asks the user
          // to accept the new versions (ConsentGate), so send them to login instead of register.
          Alert.alert('เอกสารมีการอัปเดต', 'เอกสารกฎหมายมีการปรับปรุง กรุณาเข้าสู่ระบบแล้วยอมรับเอกสารฉบับใหม่', [
            { text: 'ตกลง', onPress: () => router.replace('/login') },
          ]);
        } else {
          Alert.alert('ผิดพลาด', toThaiMessage(bindErr));
        }
      }
    } finally {
      setAuthBindPending(false);
      verifyingRef.current = false;
      setIsVerifying(false);
    }
  };

  const handleResend = async () => {
    if (resendingRef.current || cooldown > 0 || !email) return;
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

  const handleBack = () => {
    if (verifyingRef.current) return;
    router.back();
  };

  const busy = isVerifying || isResending;

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={handleBack} disabled={isVerifying} className="flex-row items-center p-1" accessibilityRole="button">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="text-lg font-ibm-bold text-slate-800">ยืนยันรหัส OTP</Text>
        <View className="w-10" />
      </View>

      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView className="flex-1 p-4 mt-4" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
            <View className="items-center">
              <FontAwesome name="envelope-o" size={32} color="#5b8c4d" />
              <Text className="text-lg font-ibm-bold text-slate-800 mt-3 text-center">กรอกรหัสยืนยัน</Text>
              <Text className="text-xs font-ibm text-slate-500 mt-1.5 text-center">
                เราได้ส่งรหัส OTP {OTP_LENGTH} หลักไปที่ {maskedEmail || 'อีเมลของคุณ'}
              </Text>
            </View>

            <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 overflow-hidden px-3 mt-5">
              <TextInput
                className="text-slate-800 font-ibm-bold text-xl h-12 text-center tracking-[8px]"
                placeholder="------"
                placeholderTextColor="#a0aec0"
                keyboardType="number-pad"
                maxLength={OTP_LENGTH}
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
                editable={!busy}
                autoComplete="sms-otp"
                textContentType="oneTimeCode"
                accessibilityLabel="รหัส OTP"
              />
            </View>

            <TouchableOpacity
              onPress={handleVerify}
              disabled={busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy, busy: isVerifying }}
              className="bg-[#6b9649] rounded-xl py-3.5 items-center justify-center active:bg-[#587d3c] mt-5"
            >
              {isVerifying ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text className="text-base font-ibm-bold text-white">ยืนยัน</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleResend}
              disabled={busy || cooldown > 0}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || cooldown > 0 }}
              className="items-center mt-4 py-2"
            >
              <Text className={`text-xs font-ibm-bold ${cooldown > 0 ? 'text-slate-400' : 'text-[#5b8c4d]'}`}>
                {isResending
                  ? 'กำลังส่งรหัส...'
                  : cooldown > 0
                    ? `ส่งรหัสใหม่ได้อีกใน ${cooldown} วินาที`
                    : 'ไม่ได้รับรหัส? ส่งรหัสใหม่'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
