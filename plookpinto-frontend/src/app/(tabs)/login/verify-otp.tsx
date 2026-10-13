import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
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
import { ApiError } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { supabase } from '../../../lib/supabase';
import { firstParam } from '../../../lib/validate';

const RESEND_COOLDOWN_SECONDS = 60;

/** Consent versions the user ticked on the register screen (DESIGN-V3 C.1). */
interface ConsentVersions {
  terms: number;
  privacy: number;
}

function parseVersion(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Reads `error.extra.current` from a `CONSENT_OUTDATED` response (`extra:{current:{terms,privacy}}`). */
function readCurrentVersions(err: unknown): ConsentVersions | null {
  if (!(err instanceof ApiError) || !err.extra) return null;
  const current = err.extra.current as { terms?: unknown; privacy?: unknown } | undefined;
  if (!current || typeof current.terms !== 'number' || typeof current.privacy !== 'number') return null;
  return { terms: current.terms, privacy: current.privacy };
}

/**
 * Shared OTP screen for both flows (F.2 `login/verify-otp.tsx`):
 * - `mode: 'login'` — password already verified server-side (B.4 login step 5); needs
 *   `challenge_id` + `email`/`masked_email`. Verifying the code elevates the session via
 *   `auth-flow {action:'login_complete'}`.
 * - `mode: 'signup'` — registration email confirmation; needs `email`/`masked_email` and the
 *   consent versions (`accepted_terms_version`, `accepted_privacy_version`) from the register
 *   screen. Verifying the code elevates the session via `auth-flow {action:'signup_complete'}`.
 *   If the documents were republished in the meantime (`CONSENT_OUTDATED`), the session is kept
 *   and the user must tick the newest versions before the signup is completed.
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
    accepted_terms_version?: string | string[];
    accepted_privacy_version?: string | string[];
  }>();

  const mode = firstParam(rawParams.mode) === 'signup' ? 'signup' : 'login';
  const challengeId = firstParam(rawParams.challenge_id);
  const email = firstParam(rawParams.email);
  const maskedEmail = firstParam(rawParams.masked_email) || email;
  // MUST-FIX #2: `login/index.tsx` routes an `EMAIL_NOT_CONFIRMED` login attempt here without
  // having just sent a fresh OTP (unlike every other entry point) — skip the "we just sent it"
  // cooldown in that case so the user can tap resend right away.
  const otpAlreadySent = firstParam(rawParams.otp_sent) !== 'false';

  const initialVersions: ConsentVersions | null = (() => {
    const terms = parseVersion(firstParam(rawParams.accepted_terms_version));
    const privacy = parseVersion(firstParam(rawParams.accepted_privacy_version));
    return terms !== null && privacy !== null ? { terms, privacy } : null;
  })();

  const [code, setCode] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(otpAlreadySent ? RESEND_COOLDOWN_SECONDS : 0);
  const verifyingRef = useRef(false);
  const resendingRef = useRef(false);

  // Signup-only: set when `signup_complete` answered CONSENT_OUTDATED. The Supabase session from
  // `verifyOtp` is kept (bind stays pending) so the user can accept the new versions and retry.
  const [outdated, setOutdated] = useState<ConsentVersions | null>(null);
  const [outdatedTicked, setOutdatedTicked] = useState(false);
  const [consentVersions, setConsentVersions] = useState<ConsentVersions | null>(initialVersions);
  const awaitingConsentRef = useRef(false);
  const [isRetryingConsent, setIsRetryingConsent] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  // Leaving the screen while waiting for consent: drop the transient session (never bound).
  useEffect(() => {
    return () => {
      if (awaitingConsentRef.current) {
        awaitingConsentRef.current = false;
        setAuthBindPending(false);
        supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      }
    };
  }, [setAuthBindPending]);

  /** Completes signup with the given versions. Throws the raw ApiError to the caller. */
  const completeSignup = async (versions: ConsentVersions) => {
    const { profile } = await authSignupComplete({
      accepted_terms_version: versions.terms,
      accepted_privacy_version: versions.privacy,
    });
    awaitingConsentRef.current = false;
    setAuthBindPending(false);
    setSessionFromFlow(profile);
    router.replace('/account');
  };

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
    if (mode === 'signup' && !consentVersions) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลการยอมรับเอกสาร กรุณาลงทะเบียนใหม่');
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
          await completeSignup(consentVersions as ConsentVersions);
        } else {
          if (!challengeId) throw new Error('ไม่พบคำขอยืนยันตัวตน กรุณาเริ่มต้นใหม่');
          const { profile } = await authLoginComplete({ challenge_id: challengeId });
          setSessionFromFlow(profile);
          router.replace('/account');
        }
      } catch (bindErr) {
        const current = readCurrentVersions(bindErr);
        if (mode === 'signup' && current && bindErr instanceof ApiError && bindErr.code === 'CONSENT_OUTDATED') {
          // Keep the session and bind pending; the user re-accepts the newest versions below.
          awaitingConsentRef.current = true;
          setOutdated(current);
          setOutdatedTicked(false);
          setConsentVersions(current);
          return;
        }
        awaitingConsentRef.current = false;
        await supabase.auth.signOut({ scope: 'local' });
        Alert.alert('ผิดพลาด', toThaiMessage(bindErr));
      }
    } finally {
      if (!awaitingConsentRef.current) setAuthBindPending(false);
      verifyingRef.current = false;
      setIsVerifying(false);
    }
  };

  /** Retry signup_complete with the newest versions after the user ticked them. */
  const handleRetryConsent = async () => {
    if (isRetryingConsent || !outdated || !outdatedTicked) return;
    setIsRetryingConsent(true);
    try {
      await completeSignup(outdated);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONSENT_OUTDATED') {
        const current = readCurrentVersions(err);
        if (current) {
          setOutdated(current);
          setConsentVersions(current);
        }
        setOutdatedTicked(false);
        Alert.alert('เอกสารมีการอัปเดต', 'มีการแก้ไขเอกสารอีกครั้ง กรุณาอ่านและยอมรับเวอร์ชันล่าสุด');
      } else {
        awaitingConsentRef.current = false;
        setAuthBindPending(false);
        await supabase.auth.signOut({ scope: 'local' });
        Alert.alert('ผิดพลาด', toThaiMessage(err));
      }
    } finally {
      setIsRetryingConsent(false);
    }
  };

  const handleBack = () => {
    if (awaitingConsentRef.current) {
      awaitingConsentRef.current = false;
      setAuthBindPending(false);
      supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    }
    router.back();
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

  // Outdated-consent step replaces the OTP form (signup only).
  if (outdated) {
    return (
      <View className="flex-1 bg-[#f8f9fa]">
        <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
          <TouchableOpacity onPress={handleBack} className="flex-row items-center">
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
            <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
          </TouchableOpacity>
          <Text className="text-lg font-ibm-bold text-slate-800">ยอมรับเอกสาร</Text>
          <View className="w-10" />
        </View>

        <ScrollView className="flex-1 p-4 mt-4" showsVerticalScrollIndicator={false}>
          <View className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
            <View className="items-center">
              <FontAwesome name="file-text-o" size={32} color="#5b8c4d" />
              <Text className="text-lg font-ibm-bold text-slate-800 mt-3 text-center">เอกสารมีการอัปเดต</Text>
              <Text className="text-xs font-ibm text-slate-500 mt-1.5 text-center">
                ยืนยันอีเมลสำเร็จแล้ว กรุณาอ่านเอกสารฉบับล่าสุดก่อนเริ่มใช้งาน
              </Text>
            </View>

            <View className="flex-row justify-center mt-5" style={{ gap: 16 }}>
              <TouchableOpacity onPress={() => router.push('/legal/terms' as Href)} className="py-1">
                <Text className="text-xs font-ibm-bold text-[#5b8c4d] underline">ข้อกำหนดการใช้งาน</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => router.push('/legal/privacy' as Href)} className="py-1">
                <Text className="text-xs font-ibm-bold text-[#5b8c4d] underline">นโยบายความเป็นส่วนตัว</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={() => setOutdatedTicked((v) => !v)}
              disabled={isRetryingConsent}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: outdatedTicked }}
              className="flex-row items-start mt-5 bg-[#f5f6f4] rounded-xl border border-slate-200 p-3"
            >
              <FontAwesome
                name={outdatedTicked ? 'check-square' : 'square-o'}
                size={20}
                color={outdatedTicked ? '#5b8c4d' : '#94a3b8'}
                style={{ marginTop: 1 }}
              />
              <Text className="flex-1 text-xs font-ibm-bold text-slate-700 ml-2.5 leading-5">
                ฉันได้อ่านและยอมรับข้อกำหนดการใช้งาน และนโยบายความเป็นส่วนตัวฉบับล่าสุด
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleRetryConsent}
              disabled={!outdatedTicked || isRetryingConsent}
              className={`w-full rounded-xl py-3.5 items-center justify-center mt-5 ${
                !outdatedTicked || isRetryingConsent ? 'bg-slate-300' : 'bg-[#6b9649] active:bg-[#587d3c]'
              }`}
            >
              {isRetryingConsent ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text className="text-base font-ibm-bold text-white">ยอมรับเวอร์ชันล่าสุด</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={handleBack} className="flex-row items-center">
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
