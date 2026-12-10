import { useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { DoodleFill, ScreenHeader } from '../../../components/ui';

/**
 * [OTP DISABLED TEMPORARILY]
 * OTP verification screen is disabled. Original implementation is preserved in comments below.
 */
export default function VerifyOtpScreen() {
  const router = useRouter();

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader tone="main" tail={240} title="ยืนยันตัวตน" onBackPress={() => router.replace('/login')} />
      <View className="p-4 mt-4">
        <View className="bg-white rounded-card border border-line p-5 items-center">
          <Text className="text-body font-kanit-medium text-ink text-center">
            ระบบยืนยันรหัส OTP ถูกปิดใช้งานชั่วคราว
          </Text>
          <Text className="text-small font-kanit text-ink-3 text-center mt-1.5">
            สามารถสมัครสมาชิกและเข้าสู่ระบบได้ทันทีโดยไม่ต้องยืนยัน OTP
          </Text>
          <TouchableOpacity
            onPress={() => router.replace('/login')}
            className="bg-brand rounded-card py-3 px-6 mt-5"
            accessibilityRole="button"
          >
            <Text className="text-body font-kanit-medium text-white">กลับหน้าเข้าสู่ระบบ</Text>
          </TouchableOpacity>
        </View>
      </View>
      <DoodleFill />
    </View>
  );
}

/* ============================================================================
 * [OTP DISABLED TEMPORARILY] Original VerifyOtpScreen implementation (preserved)
 * ============================================================================
import { Ionicons } from '@expo/vector-icons';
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
import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';

const RESEND_COOLDOWN_SECONDS = 60;
const OTP_LENGTH = 6;

function toVersion(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

export default function VerifyOtpScreenOriginal() {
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
  const acceptedTermsVersion = toVersion(firstParam(rawParams.accepted_terms_version));
  const acceptedPrivacyVersion = toVersion(firstParam(rawParams.accepted_privacy_version));

  const [code, setCode] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);
  const verifyingRef = useRef(false);
  const resendingRef = useRef(false);
  const sessionPendingBindRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => verifyingRef.current);
    return () => sub.remove();
  }, []);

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
    <View className="flex-1 bg-page">
      <ScreenHeader tone="main" tail={240}
        title="ยืนยันรหัส OTP"
        onBackPress={() => {
          if (!isVerifying) handleBack();
        }}
      />

      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView className="flex-1 p-4 mt-4" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          <View className="bg-white rounded-card border border-line p-5 mb-6">
            <View className="items-center">
              <Ionicons name="mail-outline" size={32} color={colors.brand} />
              <Text className="text-lg font-kanit-medium text-ink mt-3 text-center">กรอกรหัสยืนยัน</Text>
              <Text className="text-small font-kanit text-ink-3 mt-1.5 text-center">
                เราได้ส่งรหัส OTP {OTP_LENGTH} หลักไปที่ {maskedEmail || 'อีเมลของคุณ'}
              </Text>
            </View>

            <View className="bg-page rounded-card border border-line overflow-hidden px-3 mt-5">
              <TextInput
                className="text-ink font-kanit-medium text-h2 h-12 text-center tracking-[8px]"
                placeholder="------"
                placeholderTextColor={colors.ink4}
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
              className="bg-brand rounded-card py-3.5 items-center justify-center active:bg-brand mt-5"
            >
              {isVerifying ? (
                <ActivityIndicator size="small" color={colors.card} />
              ) : (
                <Text className="text-title font-kanit-medium text-white">ยืนยัน</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleResend}
              disabled={busy || cooldown > 0}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || cooldown > 0 }}
              className="items-center mt-4 py-2"
            >
              <Text className={`text-small font-kanit-medium ${cooldown > 0 ? 'text-ink-3' : 'text-brand'}`}>
                {isResending
                  ? 'กำลังส่งรหัส...'
                  : cooldown > 0
                    ? `ส่งรหัสใหม่ได้อีกใน ${cooldown} วินาที`
                    : 'ไม่ได้รับรหัส? ส่งรหัสใหม่'}
              </Text>
            </TouchableOpacity>
          </View>
          <DoodleFill />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
============================================================================ */
