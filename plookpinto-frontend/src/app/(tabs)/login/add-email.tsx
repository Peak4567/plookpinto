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
/**
 * Legacy account without a real email (AUTH-MIGRATION-DESIGN §A.4). Reached from `login/index.tsx`
 * when `login_start` returns `{step:'add_email'}`. On success the OTP goes to the new address.
 */
export default function AddEmailScreen() {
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

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader tone="main" tail={240} title={'เพิ่มอีเมล'}/>

      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView className="flex-1 p-4 mt-4" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          <View className="bg-white rounded-card border border-line p-5 mb-6">
            <Text className="text-h2 font-kanit-medium text-brand mb-1">เพิ่มอีเมลเพื่อยืนยันตัวตน</Text>
            <Text className="text-small font-kanit text-ink-3 mb-5">
              บัญชีของคุณยังไม่มีอีเมลที่ยืนยันแล้วในระบบใหม่ กรุณากรอกอีเมลที่ใช้งานได้จริง
              เราจะส่งรหัส OTP ไปยืนยันความเป็นเจ้าของอีเมลนี้
            </Text>

            <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden px-3 mb-4">
              <Ionicons name="mail-outline" size={16} color={colors.brand} />
              <TextInput
                className="flex-1 text-ink font-kanit-medium text-body h-12 ml-2.5"
                placeholder="กรอกอีเมลของคุณ"
                placeholderTextColor={colors.ink4}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                autoComplete="email"
                textContentType="emailAddress"
                accessibilityLabel="อีเมล"
                editable={!isSubmitting}
              />
            </View>

            <TouchableOpacity
              onPress={handleSubmit}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
              className="bg-brand rounded-card py-3.5 items-center justify-center active:bg-brand"
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color={colors.card} />
              ) : (
                <Text className="text-title font-kanit-medium text-white">ส่งรหัส OTP</Text>
              )}
            </TouchableOpacity>
          </View>
          <DoodleFill />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
