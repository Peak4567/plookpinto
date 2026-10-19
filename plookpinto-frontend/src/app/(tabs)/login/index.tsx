import { FontAwesome } from '@expo/vector-icons';
import { Link, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { loginUser } from '../../../lib/auth';
import type { Profile } from '../../../types/api';

export default function LoginScreen() {
  const router = useRouter();
  const { setSessionFromFlow } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const loadingRef = useRef(false);

  const handleLogin = async () => {
    if (loadingRef.current) return;
    if (!identifier.trim() || !password) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อบัญชีและรหัสผ่านให้ครบถ้วนครับ');
      return;
    }

    loadingRef.current = true;
    setLoading(true);
    try {
      const result = await loginUser(identifier.trim(), password);
      const user = result.user;

      const profile: Profile = {
        id: user.id,
        username: user.username,
        level: (user.level as any) || 'user',
        status: 'active',
        first_name: user.first_name ?? null,
        last_name: user.last_name ?? null,
        email: user.email ?? null,
        phone: (user as any).phone ?? null,
        avatar_url: user.avatar_url ?? null,
        address: {
          house_number: null,
          village: null,
          soi: null,
          road: null,
          sub_district: null,
          district: null,
          province: null,
          postal_code: null,
        },
        legacy_needs_email: false,
        email_verified_at: null,
        has_bank_account: false,
        shop: null,
      };

      setSessionFromFlow(profile);
      setPassword('');

      Alert.alert('สำเร็จ', 'เข้าสู่ระบบเรียบร้อยแล้วครับ!', [
        {
          text: 'ตกลง',
          onPress: () => {
            if (profile.level === 'admin') {
              router.replace('/admin');
            } else {
              router.replace('/account');
            }
          },
        },
      ]);
    } catch (error: any) {
      Alert.alert('ล้มเหลว', error.message || 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <Link href="/account" asChild>
          <TouchableOpacity className="flex-row items-center">
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
            <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับหน้าเดิม</Text>
          </TouchableOpacity>
        </Link>

        <View className="absolute left-0 right-0 top-14 items-center -z-10">
          <Text className="text-xl font-ibm-bold text-[#5b8c4d]">plook pinto</Text>
        </View>

        <TouchableOpacity className="p-1" accessibilityLabel="การแจ้งเตือน">
          <FontAwesome name="bell" size={22} color="#5b8c4d" />
        </TouchableOpacity>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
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
                placeholder="ชื่อผู้ใช้หรืออีเมล"
                placeholderTextColor="#a0aec0"
                value={identifier}
                onChangeText={setIdentifier}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                accessibilityLabel="ชื่อผู้ใช้หรืออีเมล"
                editable={!loading}
              />
              <Text className="text-[10px] text-slate-400 font-ibm">ชื่อผู้ใช้หรืออีเมลของบัญชีคุณ</Text>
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
                autoComplete="password"
                textContentType="password"
                accessibilityLabel="รหัสผ่าน"
                editable={!loading}
              />
              <Text className="text-[10px] text-slate-400 font-ibm">รหัสผ่านของบัญชีคุณ</Text>
            </View>
            <TouchableOpacity
              className="w-12 h-12 items-center justify-center"
              onPress={() => setIsPasswordVisible(!isPasswordVisible)}
              accessibilityRole="button"
              accessibilityLabel={isPasswordVisible ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
            >
              <FontAwesome name={isPasswordVisible ? 'eye-slash' : 'eye'} size={16} color="#5b8c4d" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            className="bg-[#6b9649] rounded-xl py-3 items-center justify-center active:bg-[#587d3c]"
            onPress={handleLogin}
            disabled={loading}
            accessibilityRole="button"
            accessibilityState={{ disabled: loading, busy: loading }}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text className="text-base font-ibm-bold text-white tracking-wide">ตกลง</Text>
            )}
          </TouchableOpacity>
        </View>

        <View className="items-center mt-6">
          <Link href="/login/forgot-password" asChild>
            <TouchableOpacity className="mb-4" accessibilityRole="link">
              <Text className="text-xs font-ibm-bold text-[#5b8c4d]">ลืมรหัสผ่าน?</Text>
            </TouchableOpacity>
          </Link>

          <View className="flex-row items-center">
            <Text className="text-xs font-ibm-bold text-slate-500">ยังไม่มีบัญชี? </Text>
            <Link href="/register" asChild>
              <TouchableOpacity accessibilityRole="link">
                <Text className="text-xs font-ibm-bold text-[#5b8c4d]">สมัครสมาชิก</Text>
              </TouchableOpacity>
            </Link>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
