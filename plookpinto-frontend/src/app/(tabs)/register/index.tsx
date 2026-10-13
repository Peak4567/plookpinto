import { FontAwesome } from '@expo/vector-icons';
import { Link, useRouter, type Href } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { authRegister } from '../../../lib/api/auth';
import { ApiError } from '../../../lib/api/core';
import { getCurrentLegalDocuments, type LegalDocument } from '../../../lib/api/legal';
import { toThaiMessage } from '../../../lib/errors';
import { isValidEmail } from '../../../lib/validate';

const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,30}$/;

/** Current versions of terms + privacy, required by `auth-flow register` (DESIGN-V3 C.1). */
interface CurrentVersions {
  terms: number;
  privacy: number;
}

export default function RegisterScreen() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

  const [versions, setVersions] = useState<CurrentVersions | null>(null);
  const [legalLoading, setLegalLoading] = useState(true);
  const [legalError, setLegalError] = useState(false);
  const [accepted, setAccepted] = useState(false);

  const loadLegalVersions = async () => {
    setLegalLoading(true);
    setLegalError(false);
    try {
      const docs: LegalDocument[] = await getCurrentLegalDocuments({ p_doc_types: ['terms', 'privacy'] });
      const terms = docs.find((d) => d.doc_type === 'terms');
      const privacy = docs.find((d) => d.doc_type === 'privacy');
      if (!terms || !privacy) throw new Error('missing legal documents');
      setVersions({ terms: terms.version, privacy: privacy.version });
    } catch {
      setVersions(null);
      setLegalError(true);
    } finally {
      setLegalLoading(false);
    }
  };

  useEffect(() => {
    loadLegalVersions();
  }, []);

  const handleRegister = async () => {
    if (submittingRef.current) return;
    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();

    if (!trimmedUsername || !trimmedEmail || !password.trim() || !confirmPassword.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อบัญชี อีเมล และรหัสผ่านให้ครบถ้วนครับ');
      return;
    }

    if (!versions || !accepted) {
      Alert.alert('แจ้งเตือน', 'กรุณายอมรับข้อกำหนดการใช้งานและนโยบายความเป็นส่วนตัวก่อนลงทะเบียน');
      return;
    }

    if (!USERNAME_PATTERN.test(trimmedUsername)) {
      Alert.alert('แจ้งเตือน', 'ชื่อบัญชีต้องมี 3-30 ตัวอักษร ใช้ได้เฉพาะตัวอักษร ตัวเลข . _ -');
      return;
    }

    if (!isValidEmail(trimmedEmail)) {
      Alert.alert('แจ้งเตือน', 'รูปแบบอีเมลไม่ถูกต้อง');
      return;
    }

    if (password.length < 8 || /\s/.test(password)) {
      Alert.alert('แจ้งเตือน', 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษรและห้ามมีเว้นวรรค');
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert('แจ้งเตือน', 'รหัสผ่านทั้งสองช่องไม่ตรงกันครับ');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    try {
      const result = await authRegister({
        username: trimmedUsername,
        email: trimmedEmail,
        password,
        first_name: firstName.trim() || undefined,
        last_name: lastName.trim() || undefined,
        accepted_terms_version: versions.terms,
        accepted_privacy_version: versions.privacy,
      });

      setPassword('');
      setConfirmPassword('');

      router.push({
        pathname: '/login/verify-otp',
        params: {
          mode: 'signup',
          email: result.email,
          masked_email: result.masked_email,
          accepted_terms_version: String(versions.terms),
          accepted_privacy_version: String(versions.privacy),
        },
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CONSENT_OUTDATED') {
        // Documents were republished while the form was open: force a fresh read + tick.
        setAccepted(false);
        loadLegalVersions();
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
          <Text className="text-2xl font-ibm-bold text-[#5b8c4d]">ลงทะเบียน</Text>
          <Text className="text-xs font-ibm-bold text-slate-500 mt-1">สร้างบัญชีใหม่เพื่อใช้งานแอปพลิเคชัน</Text>
        </View>

        <View className="mx-4 mt-5 bg-white rounded-xl border border-slate-200 p-4">
          <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden mb-4">
            <View className="w-12 h-12 items-center justify-center border-r border-slate-200/60">
              <FontAwesome name="user" size={18} color="#5b8c4d" />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-slate-800 font-ibm-bold text-sm h-6 p-0"
                placeholder="ตั้งชื่อบัญชี"
                placeholderTextColor="#a0aec0"
                value={username}
                onChangeText={setUsername}
                editable={!loading}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Text className="text-[10px] text-slate-400 font-ibm">3-30 ตัวอักษร (A-Z, 0-9, . _ -)</Text>
            </View>
          </View>

          <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden mb-4">
            <View className="w-12 h-12 items-center justify-center border-r border-slate-200/60">
              <FontAwesome name="envelope-o" size={18} color="#5b8c4d" />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-slate-800 font-ibm-bold text-sm h-6 p-0"
                placeholder="กรอกอีเมลของคุณ"
                placeholderTextColor="#a0aec0"
                value={email}
                onChangeText={setEmail}
                editable={!loading}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
              />
              <Text className="text-[10px] text-slate-400 font-ibm">ใช้สำหรับยืนยันตัวตนด้วย OTP</Text>
            </View>
          </View>

          <View className="flex-row mb-4" style={{ gap: 10 }}>
            <View className="flex-1 bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3">
              <TextInput
                className="flex-1 text-slate-800 font-ibm-bold text-sm h-11 p-0"
                placeholder="ชื่อจริง"
                placeholderTextColor="#a0aec0"
                value={firstName}
                onChangeText={setFirstName}
                editable={!loading}
              />
            </View>
            <View className="flex-1 bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3">
              <TextInput
                className="flex-1 text-slate-800 font-ibm-bold text-sm h-11 p-0"
                placeholder="นามสกุล"
                placeholderTextColor="#a0aec0"
                value={lastName}
                onChangeText={setLastName}
                editable={!loading}
              />
            </View>
          </View>

          <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden mb-4">
            <View className="w-12 h-12 items-center justify-center border-r border-slate-200/60">
              <FontAwesome name="lock" size={20} color="#5b8c4d" />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-slate-800 font-ibm-bold text-sm h-6 p-0"
                placeholder="ตั้งรหัสผ่าน"
                placeholderTextColor="#a0aec0"
                secureTextEntry
                value={password}
                onChangeText={setPassword}
                editable={!loading}
                autoCapitalize="none"
              />
              <Text className="text-[10px] text-slate-400 font-ibm">รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร ไม่มีเว้นวรรค</Text>
            </View>
          </View>

          <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden mb-5">
            <View className="w-12 h-12 items-center justify-center border-r border-slate-200/60">
              <FontAwesome name="check-square-o" size={18} color="#5b8c4d" />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-slate-800 font-ibm-bold text-sm h-6 p-0"
                placeholder="ยืนยันรหัสผ่าน"
                placeholderTextColor="#a0aec0"
                secureTextEntry
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                editable={!loading}
                autoCapitalize="none"
              />
              <Text className="text-[10px] text-slate-400 font-ibm">กรอกรหัสผ่านอีกครั้ง</Text>
            </View>
          </View>

          <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 p-3 mb-5">
            {legalLoading ? (
              <View className="flex-row items-center">
                <ActivityIndicator size="small" color="#5b8c4d" />
                <Text className="text-xs font-ibm-bold text-slate-500 ml-2">กำลังโหลดเอกสาร...</Text>
              </View>
            ) : legalError ? (
              <View>
                <Text className="text-xs font-ibm-bold text-red-500">โหลดเอกสารไม่สำเร็จ กรุณาลองใหม่</Text>
                <TouchableOpacity onPress={loadLegalVersions} className="mt-2 self-start py-1">
                  <Text className="text-xs font-ibm-bold text-[#5b8c4d]">ลองใหม่</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                onPress={() => setAccepted((v) => !v)}
                disabled={loading}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: accepted, disabled: loading }}
                className="flex-row items-start"
              >
                <FontAwesome
                  name={accepted ? 'check-square' : 'square-o'}
                  size={20}
                  color={accepted ? '#5b8c4d' : '#94a3b8'}
                  style={{ marginTop: 1 }}
                />
                <Text className="flex-1 text-xs font-ibm-bold text-slate-700 ml-2.5 leading-5">
                  ฉันได้อ่านและยอมรับ{' '}
                  <Text
                    className="text-[#5b8c4d] underline"
                    onPress={() => router.push('/legal/terms' as Href)}
                  >
                    ข้อกำหนดการใช้งาน
                  </Text>{' '}
                  และ{' '}
                  <Text
                    className="text-[#5b8c4d] underline"
                    onPress={() => router.push('/legal/privacy' as Href)}
                  >
                    นโยบายความเป็นส่วนตัว
                  </Text>
                </Text>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            className={`rounded-xl py-3 items-center justify-center ${
              !accepted || !versions || loading ? 'bg-slate-300' : 'bg-[#6b9649] active:bg-[#587d3c]'
            }`}
            onPress={handleRegister}
            disabled={loading || !accepted || !versions}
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
            <Text className="text-xs font-ibm-bold text-slate-500 mx-3">สามารถเลือกช่องทางต่อไปนี้ได้</Text>
            <View className="flex-1 h-[1px] bg-slate-200" />
          </View>

          <TouchableOpacity
            className="w-full border border-slate-300 rounded-xl py-2.5 flex-row items-center justify-center mb-3 active:bg-slate-50"
            onPress={() => Alert.alert('แจ้งเตือน', 'ยังไม่รองรับ เร็ว ๆ นี้')}
          >
            <FontAwesome name="google" size={18} color="#ea4335" />
            <Text className="text-xs font-ibm-bold text-slate-700 ml-2">สมัครด้วย Google</Text>
          </TouchableOpacity>

          <TouchableOpacity
            className="w-full border border-slate-300 rounded-xl py-2.5 flex-row items-center justify-center active:bg-slate-50"
            onPress={() => Alert.alert('แจ้งเตือน', 'ยังไม่รองรับ เร็ว ๆ นี้')}
          >
            <FontAwesome name="facebook-official" size={18} color="#1877f2" />
            <Text className="text-xs font-ibm-bold text-slate-700 ml-2">สมัครด้วย Facebook</Text>
          </TouchableOpacity>
        </View>

        <View className="flex-row justify-center items-center mt-6">
          <Text className="text-xs font-ibm-bold text-slate-500">มีบัญชีอยู่แล้ว? </Text>
          <Link href="/login" asChild>
            <TouchableOpacity>
              <Text className="text-xs font-ibm-bold text-[#5b8c4d]">เข้าสู่ระบบ</Text>
            </TouchableOpacity>
          </Link>
        </View>
      </ScrollView>
    </View>
  );
}
