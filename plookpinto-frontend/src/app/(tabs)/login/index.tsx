import { Ionicons } from '@expo/vector-icons';
import { Link, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
// [OTP DISABLED TEMPORARILY] import { loginStart } from '../../../lib/authFlow';
import { loginDirect } from '../../../lib/authFlow';
import { toThaiMessage } from '../../../lib/errors';
import { purgeLegacySessionKeys } from '../../../lib/secureStorage';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
export default function LoginScreen() {
  const router = useRouter();
  const { setSessionFromFlow } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const loadingRef = useRef(false);

  // All screens now run on Supabase Auth; drop the plaintext SecureStore keys of the old model once.
  useEffect(() => {
    purgeLegacySessionKeys();
  }, []);

  const handleLogin = async () => {
    if (loadingRef.current) return;
    if (!identifier.trim() || !password) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อบัญชีและรหัสผ่านให้ครบถ้วนครับ');
      return;
    }

    loadingRef.current = true;
    setLoading(true);
    try {
      const profile = await loginDirect({ identifier: identifier.trim(), password });
      setPassword('');
      setSessionFromFlow(profile);
      router.replace('/home');

      /* [OTP DISABLED TEMPORARILY] Original OTP login flow:
      const result = await loginStart({ identifier: identifier.trim(), password });
      setPassword('');

      if (result.step === 'trusted') {
        // Trusted device: session already installed by loginStart, no OTP needed.
        setSessionFromFlow(result.profile);
        router.replace('/home');
        return;
      }

      if (result.step === 'add_email') {
        router.replace({ pathname: '/login/add-email', params: { challenge_id: result.challenge_id } });
        return;
      }

      router.replace({
        pathname: '/login/verify-otp',
        params: {
          mode: 'login',
          challenge_id: result.challenge_id,
          email: result.email,
          masked_email: result.masked_email,
        },
      });
      */
    } catch (error) {
      Alert.alert('ล้มเหลว', toThaiMessage(error));
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title="เข้าสู่ระบบ" tone="main" doodles doodleWords tail={300} onBackPress={() => router.navigate('/account')} />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Welcome block on the tall gradient (type C) */}
        <View className="items-center mt-2">
          <View
            className="w-20 h-20 rounded-section bg-card items-center justify-center"
            style={{ elevation: 2, shadowColor: colors.ink, shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } }}
          >
            <Ionicons name="leaf-outline" size={40} color={colors.brand} />
          </View>
          <Text className="text-h1 font-kanit-bold text-brand mt-3">plook pinto</Text>
          <Text className="text-small font-kanit text-ink-2 mt-0.5">ตลาดผักสดของโรงเรียน ยินดีต้อนรับกลับมา</Text>
        </View>

        <View
          className="mx-4 mt-5 bg-white rounded-section p-4"
          style={{ elevation: 2, shadowColor: colors.ink, shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 2 } }}
        >
          <Text className="text-h2 font-kanit-bold text-ink mb-3">ลงชื่อเข้าใช้</Text>

          <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden mb-4 mt-2">
            <View className="w-12 h-12 items-center justify-center border-r border-line/60">
              <Ionicons name="person-outline" size={18} color={colors.brand} />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-ink font-kanit-medium text-body h-6 p-0"
                placeholder="ชื่อผู้ใช้หรืออีเมล"
                placeholderTextColor={colors.ink4}
                value={identifier}
                onChangeText={setIdentifier}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                accessibilityLabel="ชื่อผู้ใช้หรืออีเมล"
                editable={!loading}
              />
              <Text className="text-caption text-ink-3 font-kanit">ชื่อผู้ใช้หรืออีเมลของบัญชีคุณ</Text>
            </View>
          </View>

          <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden mb-5">
            <View className="w-12 h-12 items-center justify-center border-r border-line/60">
              <Ionicons name="lock-closed-outline" size={20} color={colors.brand} />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-ink font-kanit-medium text-body h-6 p-0"
                placeholder="กรอกรหัสผ่าน"
                placeholderTextColor={colors.ink4}
                secureTextEntry={!isPasswordVisible}
                value={password}
                onChangeText={setPassword}
                autoCapitalize="none"
                autoComplete="password"
                textContentType="password"
                accessibilityLabel="รหัสผ่าน"
                editable={!loading}
              />
              <Text className="text-caption text-ink-3 font-kanit">รหัสผ่านของบัญชีคุณ</Text>
            </View>
            <TouchableOpacity
              className="w-12 h-12 items-center justify-center"
              onPress={() => setIsPasswordVisible(!isPasswordVisible)}
              accessibilityRole="button"
              accessibilityLabel={isPasswordVisible ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
            >
              <Ionicons name={isPasswordVisible ? 'eye-off-outline' : 'eye-outline'} size={16} color={colors.brand} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            className="bg-brand rounded-card py-3 items-center justify-center active:bg-brand"
            onPress={handleLogin}
            disabled={loading}
            accessibilityRole="button"
            accessibilityState={{ disabled: loading, busy: loading }}
          >
            {loading ? (
              <ActivityIndicator size="small" color={colors.card} />
            ) : (
              <Text className="text-title font-kanit-medium text-white tracking-wide">ตกลง</Text>
            )}
          </TouchableOpacity>
        </View>

        <View className="items-center mt-6">
          {/* [OTP DISABLED TEMPORARILY] กู้คืนรหัสผ่านต้องใช้รหัส OTP ทางอีเมล
          <Link href="/login/forgot-password" asChild>
            <TouchableOpacity className="mb-4" accessibilityRole="link">
              <Text className="text-small font-kanit-medium text-brand">ลืมรหัสผ่าน?</Text>
            </TouchableOpacity>
          </Link>
          */}

          <View className="flex-row items-center">
            <Text className="text-small font-kanit-medium text-ink-3">ยังไม่มีบัญชี? </Text>
            <Link href="/register" asChild>
              <TouchableOpacity accessibilityRole="link">
                <Text className="text-small font-kanit-medium text-brand">สมัครสมาชิก</Text>
              </TouchableOpacity>
            </Link>
          </View>
        </View>
        <DoodleFill />
      </ScrollView>
    </View>
  );
}
