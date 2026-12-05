import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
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
import { authRecoverComplete, authRecoverStart } from '../../../lib/api/auth';
import { toThaiMessage } from '../../../lib/errors';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
const RESEND_COOLDOWN_SECONDS = 60;
const OTP_LENGTH = 6;
const MIN_PASSWORD_LENGTH = 8;
/** Same answer whether or not the account exists (server always replies `sent: true`). */
const SENT_MESSAGE = 'ถ้ามีบัญชีนี้ในระบบ เราได้ส่งรหัสไปที่อีเมลของบัญชีแล้ว';

/**
 * Forgot password, 2 steps on one screen (AUTH-MIGRATION-DESIGN §F.1):
 *  1. `recover_start` with the identifier. Always shows the same "sent" text.
 *  2. OTP + new password -> `recover_complete` (server verifies the OTP and revokes every session
 *     and trusted device). Then back to login.
 */
export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [step, setStep] = useState<'identifier' | 'reset'>('identifier');
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const busyRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  /** Runs one guarded request. Resolves true on success. Shows the Thai message on failure. */
  const guarded = async (task: () => Promise<void>): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try {
      await task();
      return true;
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleRequest = () => {
    const trimmed = identifier.trim();
    if (trimmed.length < 3) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อผู้ใช้หรืออีเมลของบัญชีคุณ');
      return;
    }
    guarded(async () => {
      await authRecoverStart({ identifier: trimmed });
      setIdentifier(trimmed);
      setStep('reset');
      setCooldown(RESEND_COOLDOWN_SECONDS);
      Alert.alert('ส่งคำขอแล้ว', SENT_MESSAGE);
    });
  };

  const handleResend = () => {
    if (cooldown > 0) return;
    guarded(async () => {
      await authRecoverStart({ identifier: identifier.trim() });
      setCooldown(RESEND_COOLDOWN_SECONDS);
      Alert.alert('ส่งคำขอแล้ว', SENT_MESSAGE);
    });
  };

  const handleReset = () => {
    if (code.trim().length !== OTP_LENGTH) {
      Alert.alert('แจ้งเตือน', `กรุณากรอกรหัส OTP ให้ครบ ${OTP_LENGTH} หลัก`);
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH || /\s/.test(newPassword)) {
      Alert.alert('แจ้งเตือน', `รหัสผ่านต้องมีอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร และไม่มีเว้นวรรค`);
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('แจ้งเตือน', 'รหัสผ่านทั้งสองช่องไม่ตรงกัน');
      return;
    }
    guarded(async () => {
      await authRecoverComplete({ identifier, code: code.trim(), new_password: newPassword });
      setNewPassword('');
      setConfirmPassword('');
      Alert.alert('สำเร็จ', 'ตั้งรหัสผ่านใหม่เรียบร้อยแล้ว กรุณาเข้าสู่ระบบอีกครั้ง', [
        { text: 'ตกลง', onPress: () => router.replace('/login') },
      ]);
    });
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader tone="main" tail={240} title={'กู้คืนรหัสผ่าน'}/>

      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView className="flex-1 p-4 mt-4" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          {step === 'identifier' ? (
            <View className="bg-white rounded-card border border-line p-5 mb-6">
              <Text className="text-h2 font-kanit-medium text-brand mb-1">พบปัญหาในการเข้าสู่ระบบ?</Text>
              <Text className="text-small font-kanit-medium text-ink-3 mb-5">
                กรอกชื่อผู้ใช้หรืออีเมลของบัญชี เราจะส่งรหัส OTP ไปที่อีเมลของบัญชีนั้น
              </Text>

              <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden px-3 mb-4">
                <Ionicons name="person-outline" size={16} color={colors.brand} />
                <TextInput
                  className="flex-1 text-ink font-kanit-medium text-body h-12 ml-2.5"
                  placeholder="ชื่อผู้ใช้หรืออีเมล"
                  placeholderTextColor={colors.ink4}
                  value={identifier}
                  onChangeText={setIdentifier}
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="ชื่อผู้ใช้หรืออีเมล"
                  editable={!busy}
                />
              </View>

              <TouchableOpacity
                onPress={handleRequest}
                disabled={busy}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy, busy }}
                className="bg-brand rounded-card py-3.5 items-center justify-center active:bg-brand"
              >
                {busy ? (
                  <ActivityIndicator size="small" color={colors.card} />
                ) : (
                  <Text className="text-title font-kanit-medium text-white">ขอรหัส OTP</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : (
            <View className="bg-white rounded-card border border-line p-5 mb-6">
              <Text className="text-h2 font-kanit-medium text-brand mb-1">ตั้งรหัสผ่านใหม่</Text>
              <Text className="text-small font-kanit-medium text-ink-3 mb-5">
                กรอกรหัส OTP ที่ส่งไปยังอีเมลของบัญชี และตั้งรหัสผ่านใหม่
              </Text>

              <View className="bg-page rounded-card border border-line overflow-hidden px-3 mb-4">
                <TextInput
                  className="text-ink font-kanit-medium text-h2 h-12 text-center tracking-[8px]"
                  placeholder="------"
                  placeholderTextColor={colors.ink4}
                  keyboardType="number-pad"
                  maxLength={OTP_LENGTH}
                  value={code}
                  onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
                  editable={!busy}
                  textContentType="oneTimeCode"
                  accessibilityLabel="รหัส OTP"
                />
              </View>

              <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden px-3 mb-4">
                <Ionicons name="lock-closed-outline" size={16} color={colors.brand} />
                <TextInput
                  className="flex-1 text-ink font-kanit-medium text-body h-12 ml-2.5"
                  placeholder="รหัสผ่านใหม่"
                  placeholderTextColor={colors.ink4}
                  secureTextEntry
                  value={newPassword}
                  onChangeText={setNewPassword}
                  autoCapitalize="none"
                  textContentType="newPassword"
                  accessibilityLabel="รหัสผ่านใหม่"
                  editable={!busy}
                />
              </View>

              <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden px-3 mb-5">
                <Ionicons name="checkbox-outline" size={16} color={colors.brand} />
                <TextInput
                  className="flex-1 text-ink font-kanit-medium text-body h-12 ml-2.5"
                  placeholder="ยืนยันรหัสผ่านใหม่"
                  placeholderTextColor={colors.ink4}
                  secureTextEntry
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  autoCapitalize="none"
                  textContentType="newPassword"
                  accessibilityLabel="ยืนยันรหัสผ่านใหม่"
                  editable={!busy}
                />
              </View>

              <TouchableOpacity
                onPress={handleReset}
                disabled={busy}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy, busy }}
                className="bg-brand rounded-card py-3.5 items-center justify-center active:bg-brand"
              >
                {busy ? (
                  <ActivityIndicator size="small" color={colors.card} />
                ) : (
                  <Text className="text-title font-kanit-medium text-white">ตั้งรหัสผ่านใหม่</Text>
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
                  {cooldown > 0 ? `ส่งรหัสใหม่ได้อีกใน ${cooldown} วินาที` : 'ไม่ได้รับรหัส? ส่งรหัสใหม่'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
          <DoodleFill />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
