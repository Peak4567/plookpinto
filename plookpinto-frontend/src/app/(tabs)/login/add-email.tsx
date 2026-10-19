import { FontAwesome } from '@expo/vector-icons';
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
        pathname: '/login/verify-otp' as any,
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
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center p-1" accessibilityRole="button">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="text-lg font-ibm-bold text-slate-800">เพิ่มอีเมล</Text>
        <View className="w-10" />
      </View>

      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView className="flex-1 p-4 mt-4" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
            <Text className="text-xl font-ibm-bold text-[#5b8c4d] mb-1">เพิ่มอีเมลเพื่อยืนยันตัวตน</Text>
            <Text className="text-xs font-ibm text-slate-500 mb-5">
              บัญชีของคุณยังไม่มีอีเมลที่ยืนยันแล้วในระบบใหม่ กรุณากรอกอีเมลที่ใช้งานได้จริง
              เราจะส่งรหัส OTP ไปยืนยันความเป็นเจ้าของอีเมลนี้
            </Text>

            <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 mb-4">
              <FontAwesome name="envelope-o" size={16} color="#5b8c4d" />
              <TextInput
                className="flex-1 text-slate-800 font-ibm-bold text-sm h-12 ml-2.5"
                placeholder="กรอกอีเมลของคุณ"
                placeholderTextColor="#a0aec0"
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
              className="bg-[#6b9649] rounded-xl py-3.5 items-center justify-center active:bg-[#587d3c]"
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text className="text-base font-ibm-bold text-white">ส่งรหัส OTP</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
