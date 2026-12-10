import { useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { DoodleFill, ScreenHeader } from '../../../components/ui';

/**
 * [OTP DISABLED TEMPORARILY]
 * Password recovery via email OTP is temporarily disabled.
 * Original implementation is preserved in comments below.
 */
export default function ForgotPasswordScreen() {
  const router = useRouter();

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader tone="main" tail={240} title={'กู้คืนรหัสผ่าน'} onBackPress={() => router.replace('/login')} />
      <View className="p-4 mt-4">
        <View className="bg-white rounded-card border border-line p-5 items-center">
          <Text className="text-body font-kanit-medium text-ink text-center">
            ระบบกู้คืนรหัสผ่านผ่าน OTP ถูกปิดใช้งานชั่วคราว
          </Text>
          <Text className="text-small font-kanit text-ink-3 text-center mt-1.5">
            หากลืมรหัสผ่าน กรุณาติดต่อผู้ดูแลระบบเพื่อช่วยรีเซ็ตรหัสผ่าน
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
 * [OTP DISABLED TEMPORARILY] Original ForgotPasswordScreen (preserved)
 * ============================================================================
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
const SENT_MESSAGE = 'ถ้ามีบัญชีนี้ในระบบ เราได้ส่งรหัสไปที่อีเมลของบัญชีแล้ว';

export default function ForgotPasswordScreenOriginal() {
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

  return null;
}
============================================================================ */
