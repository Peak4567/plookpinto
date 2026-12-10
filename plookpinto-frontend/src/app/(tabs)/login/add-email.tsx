import { useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { DoodleFill, ScreenHeader } from '../../../components/ui';

/**
 * [OTP DISABLED TEMPORARILY]
 * Legacy add-email OTP screen is disabled. Original implementation is preserved in comments below.
 */
export default function AddEmailScreen() {
  const router = useRouter();

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader tone="main" tail={240} title={'เพิ่มอีเมล'} onBackPress={() => router.replace('/login')} />
      <View className="p-4 mt-4">
        <View className="bg-white rounded-card border border-line p-5 items-center">
          <Text className="text-body font-kanit-medium text-ink text-center">
            ระบบยืนยันอีเมลด้วย OTP ถูกปิดใช้งานชั่วคราว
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
 * [OTP DISABLED TEMPORARILY] Original AddEmailScreen implementation (preserved)
 * ============================================================================
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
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
import { authAddEmail } from '../../../lib/api/auth';
import { toThaiMessage } from '../../../lib/errors';
import { firstParam, isValidEmail } from '../../../lib/validate';
import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';

export default function AddEmailScreenOriginal() {
  const router = useRouter();
  const rawParams = useLocalSearchParams<{ challenge_id?: string | string[] }>();
  const challengeId = firstParam(rawParams.challenge_id);

  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    const trimmed = email.trim();
    if (!trimmed || !isValidEmail(trimmed)) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกอีเมลที่ถูกต้อง');
      return;
    }
    if (!challengeId) {
      Alert.alert('ผิดพลาด', 'ไม่พบคำขอยืนยันตัวตน กรุณาเข้าสู่ระบบใหม่');
      router.replace('/login');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const result = await authAddEmail({ challenge_id: challengeId, email: trimmed });
      router.replace({
        pathname: '/login/verify-otp',
        params: {
          mode: 'login',
          challenge_id: result.challenge_id,
          email: result.email,
          masked_email: result.masked_email,
        },
      });
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };
  return null;
}
============================================================================ */
