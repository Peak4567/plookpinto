import { FontAwesome } from '@expo/vector-icons';
import { Link, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
<<<<<<< HEAD
import SocialAuthModal from '../../../components/SocialAuthModal';
import { registerUser } from '../../../lib/auth';
=======
import { authRegister } from '../../../lib/api/auth';
import { ApiError } from '../../../lib/api/core';
import { getCurrentLegalDocuments } from '../../../lib/api/legal';
import { toThaiMessage } from '../../../lib/errors';
import { isValidEmail } from '../../../lib/validate';

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const MIN_PASSWORD_LENGTH = 8;
>>>>>>> f74a1a351b2d661dcd48e0ba2b4c9c9fec4116ec

export default function RegisterScreen() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const loadingRef = useRef(false);
  // Current legal versions the user must accept (PDPA). Fetched fresh on mount and on retry.
  const [termsVersion, setTermsVersion] = useState<number | null>(null);
  const [privacyVersion, setPrivacyVersion] = useState<number | null>(null);
  const [legalLoading, setLegalLoading] = useState(true);
  const [legalError, setLegalError] = useState<string | null>(null);
  const [consentTicked, setConsentTicked] = useState(false);

  const loadLegalVersions = useCallback(async () => {
    setLegalLoading(true);
    setLegalError(null);
    try {
      const docs = await getCurrentLegalDocuments({ p_doc_types: ['terms', 'privacy'] });
      setTermsVersion(docs.find((d) => d.doc_type === 'terms')?.version ?? null);
      setPrivacyVersion(docs.find((d) => d.doc_type === 'privacy')?.version ?? null);
    } catch (err) {
      setTermsVersion(null);
      setPrivacyVersion(null);
      setLegalError(toThaiMessage(err));
    } finally {
      setLegalLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLegalVersions();
  }, [loadLegalVersions]);

  const handleRegister = async () => {
<<<<<<< HEAD
    if (!username.trim() || !password.trim() || !confirmPassword.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกข้อมูลให้ครบทุกช่องครับ');
      return;
    }
=======
    if (loadingRef.current) return;
    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();
>>>>>>> f74a1a351b2d661dcd48e0ba2b4c9c9fec4116ec

    if (!trimmedUsername || !trimmedEmail || !password || !confirmPassword) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกข้อมูลให้ครบทุกช่องครับ');
      return;
    }
    if (!USERNAME_RE.test(trimmedUsername)) {
      Alert.alert('แจ้งเตือน', 'ชื่อผู้ใช้ต้องเป็น a-z A-Z 0-9 _ . - ยาว 3-30 ตัวอักษร');
      return;
    }
    if (!isValidEmail(trimmedEmail)) {
      Alert.alert('แจ้งเตือน', 'รูปแบบอีเมลไม่ถูกต้อง');
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH || /\s/.test(password)) {
      Alert.alert('แจ้งเตือน', `รหัสผ่านต้องมีอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร และไม่มีเว้นวรรค`);
      return;
    }
    if (password !== confirmPassword) {
      Alert.alert('แจ้งเตือน', 'รหัสผ่านทั้งสองช่องไม่ตรงกันครับ');
      return;
    }
    if (termsVersion === null || privacyVersion === null) {
      Alert.alert('แจ้งเตือน', 'ยังโหลดเอกสารกฎหมายไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      return;
    }
    if (!consentTicked) {
      Alert.alert('แจ้งเตือน', 'กรุณายอมรับข้อกำหนดการใช้งานและนโยบายความเป็นส่วนตัวก่อนลงทะเบียน');
      return;
    }

    loadingRef.current = true;
    setLoading(true);
    try {
<<<<<<< HEAD
      setLoading(true);

      await registerUser(username.trim(), password);

      Alert.alert('สำเร็จ', 'สมัครสมาชิกสำเร็จ!', [
        { text: 'ตกลง', onPress: () => router.push('/account') }
      ]);
      
      setUsername('');
=======
      const result = await authRegister({
        username: trimmedUsername,
        email: trimmedEmail,
        password,
        accepted_terms_version: termsVersion,
        accepted_privacy_version: privacyVersion,
      });
>>>>>>> f74a1a351b2d661dcd48e0ba2b4c9c9fec4116ec
      setPassword('');
      setConfirmPassword('');
      // Account created; the user must confirm the email OTP before the session is bound.
      // The accepted versions travel with the OTP screen, which sends them to signup_complete.
      router.replace({
        pathname: '/login/verify-otp',
        params: {
          mode: 'signup',
          email: result.email,
          masked_email: result.masked_email,
          accepted_terms_version: String(termsVersion),
          accepted_privacy_version: String(privacyVersion),
        },
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CONSENT_OUTDATED') {
        // Documents were republished while the form was open: re-read them and ask again.
        setConsentTicked(false);
        Alert.alert('เอกสารมีการอัปเดต', toThaiMessage(error));
        void loadLegalVersions();
      } else {
        Alert.alert('ล้มเหลว', toThaiMessage(error));
      }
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
                placeholder="ตั้งชื่อผู้ใช้"
                placeholderTextColor="#a0aec0"
                value={username}
                onChangeText={setUsername}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="username"
                accessibilityLabel="ชื่อผู้ใช้"
                editable={!loading}
              />
              <Text className="text-[10px] text-slate-400 font-ibm">a-z A-Z 0-9 _ . - ยาว 3-30 ตัวอักษร</Text>
            </View>
          </View>

          <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden mb-4">
            <View className="w-12 h-12 items-center justify-center border-r border-slate-200/60">
              <FontAwesome name="envelope-o" size={16} color="#5b8c4d" />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-slate-800 font-ibm-bold text-sm h-6 p-0"
                placeholder="กรอกอีเมลจริงของคุณ"
                placeholderTextColor="#a0aec0"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                accessibilityLabel="อีเมล"
                editable={!loading}
              />
              <Text className="text-[10px] text-slate-400 font-ibm">ใช้รับรหัส OTP ยืนยันตัวตน</Text>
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
                autoCapitalize="none"
                textContentType="newPassword"
                accessibilityLabel="รหัสผ่าน"
                editable={!loading}
              />
              <Text className="text-[10px] text-slate-400 font-ibm">อย่างน้อย 8 ตัวอักษร ไม่มีเว้นวรรค</Text>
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
                autoCapitalize="none"
                textContentType="newPassword"
                accessibilityLabel="ยืนยันรหัสผ่าน"
                editable={!loading}
              />
              <Text className="text-[10px] text-slate-400 font-ibm">กรอกรหัสผ่านอีกครั้ง</Text>
            </View>
          </View>

          <View className="mb-5">
            {legalLoading ? (
              <View className="flex-row items-center">
                <ActivityIndicator size="small" color="#5b8c4d" />
                <Text className="text-[11px] font-ibm text-slate-500 ml-2">กำลังโหลดเอกสารกฎหมาย...</Text>
              </View>
            ) : legalError ? (
              <View className="items-start">
                <Text className="text-[11px] font-ibm-bold text-red-600">{legalError}</Text>
                <TouchableOpacity onPress={() => void loadLegalVersions()} className="mt-2" accessibilityRole="button">
                  <Text className="text-xs font-ibm-bold text-[#5b8c4d] underline">ลองใหม่</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                onPress={() => setConsentTicked((v) => !v)}
                disabled={loading}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: consentTicked, disabled: loading }}
                className="flex-row items-start"
              >
                <FontAwesome
                  name={consentTicked ? 'check-square' : 'square-o'}
                  size={20}
                  color={consentTicked ? '#5b8c4d' : '#94a3b8'}
                  style={{ marginTop: 1 }}
                />
                <Text className="flex-1 text-xs font-ibm text-slate-600 ml-2.5 leading-5">
                  ฉันได้อ่านและยอมรับ{' '}
                  <Text className="font-ibm-bold text-[#5b8c4d]" onPress={() => router.push('/legal/terms' as Href)}>
                    ข้อกำหนดการใช้งาน
                  </Text>{' '}
                  และ{' '}
                  <Text className="font-ibm-bold text-[#5b8c4d]" onPress={() => router.push('/legal/privacy' as Href)}>
                    นโยบายความเป็นส่วนตัว
                  </Text>
                </Text>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            className={`rounded-xl py-3 items-center justify-center ${
              loading || !consentTicked || legalLoading || legalError ? 'bg-slate-300' : 'bg-[#6b9649] active:bg-[#587d3c]'
            }`}
            onPress={handleRegister}
            disabled={loading || !consentTicked || legalLoading || !!legalError}
            accessibilityRole="button"
            accessibilityState={{ disabled: loading || !consentTicked, busy: loading }}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text className="text-base font-ibm-bold text-white tracking-wide">ตกลง</Text>
            )}
          </TouchableOpacity>
        </View>

        <View className="items-center mt-6 flex-row justify-center">
          <Text className="text-xs font-ibm-bold text-slate-500">มีบัญชีอยู่แล้ว? </Text>
          <Link href="/login" asChild>
            <TouchableOpacity accessibilityRole="link">
              <Text className="text-xs font-ibm-bold text-[#5b8c4d]">เข้าสู่ระบบ</Text>
            </TouchableOpacity>
          </Link>
        </View>
      </ScrollView>
    </View>
  );
}
