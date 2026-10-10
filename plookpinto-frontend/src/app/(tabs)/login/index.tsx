import { FontAwesome } from '@expo/vector-icons';
import { Link, useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { authLoginStart } from '../../../lib/api/auth';
import { ApiError } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';

export default function LoginScreen() {
  const router = useRouter();
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

  const handleLogin = async () => {
    if (submittingRef.current) return;
    const identifier = account.trim();
    if (!identifier || !password.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อบัญชีและรหัสผ่านให้ครบถ้วนครับ');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    try {
      // B.4 Login: password verified server-side, then an email OTP step elevates the session
      // (login_complete via `login/verify-otp`). `auth-flow` never returns a session by itself.
      const result = await authLoginStart({ identifier, password });

      if (result.step === 'add_email') {
        router.push({ pathname: '/login/add-email', params: { challenge_id: result.challenge_id } });
        return;
      }

      setPassword('');
      router.push({
        pathname: '/login/verify-otp',
        params: {
          mode: 'login',
          challenge_id: result.challenge_id,
          email: result.email,
          masked_email: result.masked_email,
        },
      });
    } catch (error) {
      // MUST-FIX #2: `EMAIL_NOT_CONFIRMED` means the user never finished the signup OTP step —
      // auth-flow/index.ts attaches `{email, masked_email}` in `error.extra` so we can send them
      // straight to the signup verification screen (which can also resend) instead of a dead end.
      if (error instanceof ApiError && error.code === 'EMAIL_NOT_CONFIRMED' && error.extra?.email) {
        router.push({
          pathname: '/login/verify-otp',
          params: {
            mode: 'signup',
            email: String(error.extra.email),
            masked_email: String(error.extra.masked_email ?? error.extra.email),
            // `login_start` doesn't send a fresh OTP for this case (it only reports the pending
            // confirmation) — let the user resend immediately instead of waiting out the normal
            // 60s cooldown meant for "we just sent you a code".
            otp_sent: 'false',
          },
        });
        return;
      }
      Alert.alert('ล้มเหลว', toThaiMessage(error));
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity
          className="flex-row items-center"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/account'))}
        >
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับหน้าเดิม</Text>
        </TouchableOpacity>

        <View className="absolute left-0 right-0 top-14 items-center -z-10">
          <Text className="text-xl font-ibm-bold text-[#5b8c4d]">plook pinto</Text>
        </View>

        <TouchableOpacity
          className="p-1"
          onPress={() => Alert.alert('แจ้งเตือน', 'ยังไม่รองรับ เร็ว ๆ นี้')}
        >
          <FontAwesome name="bell" size={22} color="#5b8c4d" />
        </TouchableOpacity>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="items-center mt-6">
          <Text className="text-2xl font-ibm-bold text-[#5b8c4d]">ลงชื่อเข้าใช้</Text>
          <Text className="text-xs font-ibm-bold text-slate-500 mt-1">ยินดีต้อนรับกลับมา!</Text>
        </View>

        <View className="mx-4 mt-5 bg-white rounded-xl border border-slate-200 p-4 relative pt-10">
          <View className="absolute -top-7 left-0 right-0 items-center">
            <FontAwesome name="user" size={26} color="#5b8c4d" />
          </View>

          <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden mb-4 mt-2">
            <View className="w-12 h-12 items-center justify-center border-r border-slate-200/60">
              <FontAwesome name="user-o" size={18} color="#5b8c4d" />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-slate-800 font-ibm-bold text-sm h-6 p-0"
                placeholder="กรอกชื่อบัญชีหรืออีเมล"
                placeholderTextColor="#a0aec0"
                value={account}
                onChangeText={setAccount}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!loading}
              />
              <Text className="text-[10px] text-slate-400 font-ibm">ชื่อผู้ใช้งานหรืออีเมลในระบบ</Text>
            </View>
          </View>

          <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden mb-5">
            <View className="w-12 h-12 items-center justify-center border-r border-slate-200/60">
              <FontAwesome name="lock" size={20} color="#5b8c4d" />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-slate-800 font-ibm-bold text-sm h-6 p-0"
                placeholder="กรอกรหัสผ่าน"
                placeholderTextColor="#a0aec0"
                secureTextEntry={!isPasswordVisible}
                value={password}
                onChangeText={setPassword}
                autoCapitalize="none"
                editable={!loading}
              />
              <Text className="text-[10px] text-slate-400 font-ibm">รหัสผ่านของบัญชีคุณ</Text>
            </View>
            <TouchableOpacity
              className="w-12 h-12 items-center justify-center"
              onPress={() => setIsPasswordVisible(!isPasswordVisible)}
            >
              <FontAwesome name={isPasswordVisible ? "eye-slash" : "eye"} size={16} color="#5b8c4d" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            className="bg-[#6b9649] rounded-xl py-3 items-center justify-center active:bg-[#587d3c]"
            onPress={handleLogin}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text className="text-base font-ibm-bold text-white tracking-wide">ตกลง</Text>
            )}
          </TouchableOpacity>
        </View>

        <View className="mx-4 mt-6 bg-white rounded-xl border border-slate-200 p-4 items-center">
          <View className="flex-row items-center w-full mb-4">
            <View className="flex-1 h-[1px] bg-slate-200" />
            <Text className="text-xs font-ibm-bold text-slate-500 mx-3">หรือ</Text>
            <View className="flex-1 h-[1px] bg-slate-200" />
          </View>

          <TouchableOpacity
            className="w-full border border-slate-300 rounded-xl py-2.5 flex-row items-center justify-center mb-3 active:bg-slate-50"
            onPress={() => Alert.alert('แจ้งเตือน', 'ยังไม่รองรับ เร็ว ๆ นี้')}
          >
            <FontAwesome name="google" size={18} color="#ea4335" />
            <Text className="text-xs font-ibm-bold text-slate-700 ml-2">เข้าสู่ระบบด้วย Google</Text>
          </TouchableOpacity>

          <TouchableOpacity
            className="w-full border border-slate-300 rounded-xl py-2.5 flex-1 flex-row items-center justify-center active:bg-slate-50"
            onPress={() => Alert.alert('แจ้งเตือน', 'ยังไม่รองรับ เร็ว ๆ นี้')}
          >
            <FontAwesome name="facebook-official" size={18} color="#1877f2" />
            <Text className="text-xs font-ibm-bold text-slate-700 ml-2">เข้าสู่ระบบด้วย Facebook</Text>
          </TouchableOpacity>
        </View>

        <View className="items-center mt-6">
          <Link href="/login/forgot-password" asChild>
            <TouchableOpacity className="mb-4">
              <Text className="text-xs font-ibm-bold text-[#5b8c4d]">ลืมรหัสผ่าน?</Text>
            </TouchableOpacity>
          </Link>

          <View className="flex-row items-center">
            <Text className="text-xs font-ibm-bold text-slate-500">ยังไม่มีบัญชี? </Text>
            <Link href="/register" asChild>
              <TouchableOpacity>
                <Text className="text-xs font-ibm-bold text-[#5b8c4d]">สมัครสมาชิก</Text>
              </TouchableOpacity>
            </Link>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
