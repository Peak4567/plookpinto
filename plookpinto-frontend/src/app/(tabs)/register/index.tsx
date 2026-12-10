import { Ionicons } from '@expo/vector-icons';
import { Link, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
// [OTP DISABLED TEMPORARILY] import { authRegister } from '../../../lib/api/auth';
import { registerDirect } from '../../../lib/authFlow';
import { ApiError } from '../../../lib/api/core';
import { getCurrentLegalDocuments } from '../../../lib/api/legal';
import { toThaiMessage } from '../../../lib/errors';
import { isValidEmail } from '../../../lib/validate';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const MIN_PASSWORD_LENGTH = 8;

export default function RegisterScreen() {
  const router = useRouter();
  const { setSessionFromFlow } = useAuth();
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
    if (loadingRef.current) return;
    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();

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
    const domainTypoMap: Record<string, string> = {
      'gmai.com': 'gmail.com',
      'gmial.com': 'gmail.com',
      'gnail.com': 'gmail.com',
      'gmail.co': 'gmail.com',
      'hotmai.com': 'hotmail.com',
      'yaho.com': 'yahoo.com',
    };
    const emailDomain = trimmedEmail.split('@')[1]?.toLowerCase() ?? '';
    if (domainTypoMap[emailDomain]) {
      Alert.alert(
        'ตรวจสอบอีเมลอีกครั้ง',
        `คุณพิมพ์ "@${emailDomain}" — หมายถึง "@${domainTypoMap[emailDomain]}" ใช่หรือไม่ครับ? กรุณาแก้ไขอีเมลให้ถูกต้อง`,
      );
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
      const profile = await registerDirect({
        username: trimmedUsername,
        email: trimmedEmail,
        password,
        accepted_terms_version: termsVersion,
        accepted_privacy_version: privacyVersion,
      });
      setPassword('');
      setConfirmPassword('');
      setSessionFromFlow(profile);
      router.replace('/home');

      /* [OTP DISABLED TEMPORARILY] Original OTP registration flow:
      const result = await authRegister({
        username: trimmedUsername,
        email: trimmedEmail,
        password,
        accepted_terms_version: termsVersion,
        accepted_privacy_version: privacyVersion,
      });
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
      */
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
    <View className="flex-1 bg-page">
      <ScreenHeader tone="main" doodles tail={240} title="สมัครสมาชิก" onBackPress={() => router.navigate('/account')} />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View className="items-center mt-6">
          <Text className="text-h1 font-kanit-medium text-brand">ลงทะเบียน</Text>
          <Text className="text-small font-kanit-medium text-ink-3 mt-1">สร้างบัญชีใหม่เพื่อใช้งานแอปพลิเคชัน</Text>
        </View>

        <View className="mx-4 mt-5 bg-white rounded-card border border-line p-4">
          <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden mb-4">
            <View className="w-12 h-12 items-center justify-center border-r border-line/60">
              <Ionicons name="person-outline" size={18} color={colors.brand} />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-ink font-kanit-medium text-body h-6 p-0"
                placeholder="ตั้งชื่อผู้ใช้"
                placeholderTextColor={colors.ink4}
                value={username}
                onChangeText={setUsername}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="username"
                accessibilityLabel="ชื่อผู้ใช้"
                editable={!loading}
              />
              <Text className="text-caption text-ink-3 font-kanit">a-z A-Z 0-9 _ . - ยาว 3-30 ตัวอักษร</Text>
            </View>
          </View>

          <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden mb-4">
            <View className="w-12 h-12 items-center justify-center border-r border-line/60">
              <Ionicons name="mail-outline" size={16} color={colors.brand} />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-ink font-kanit-medium text-body h-6 p-0"
                placeholder="กรอกอีเมลจริงของคุณ"
                placeholderTextColor={colors.ink4}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                accessibilityLabel="อีเมล"
                editable={!loading}
              />
              {/* [OTP DISABLED TEMPORARILY] เดิม: ใช้รับรหัส OTP ยืนยันตัวตน */}
              <Text className="text-caption text-ink-3 font-kanit">ใช้สำหรับเข้าสู่ระบบและติดต่อบัญชี</Text>
            </View>
          </View>

          <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden mb-4">
            <View className="w-12 h-12 items-center justify-center border-r border-line/60">
              <Ionicons name="lock-closed-outline" size={20} color={colors.brand} />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-ink font-kanit-medium text-body h-6 p-0"
                placeholder="ตั้งรหัสผ่าน"
                placeholderTextColor={colors.ink4}
                secureTextEntry
                value={password}
                onChangeText={setPassword}
                autoCapitalize="none"
                textContentType="newPassword"
                accessibilityLabel="รหัสผ่าน"
                editable={!loading}
              />
              <Text className="text-caption text-ink-3 font-kanit">อย่างน้อย 8 ตัวอักษร ไม่มีเว้นวรรค</Text>
            </View>
          </View>

          <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden mb-5">
            <View className="w-12 h-12 items-center justify-center border-r border-line/60">
              <Ionicons name="checkbox-outline" size={18} color={colors.brand} />
            </View>
            <View className="flex-1 px-3 py-1">
              <TextInput
                className="text-ink font-kanit-medium text-body h-6 p-0"
                placeholder="ยืนยันรหัสผ่าน"
                placeholderTextColor={colors.ink4}
                secureTextEntry
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                autoCapitalize="none"
                textContentType="newPassword"
                accessibilityLabel="ยืนยันรหัสผ่าน"
                editable={!loading}
              />
              <Text className="text-caption text-ink-3 font-kanit">กรอกรหัสผ่านอีกครั้ง</Text>
            </View>
          </View>

          <View className="mb-5">
            {legalLoading ? (
              <View className="flex-row items-center">
                <ActivityIndicator size="small" color={colors.brand} />
                <Text className="text-caption font-kanit text-ink-3 ml-2">กำลังโหลดเอกสารกฎหมาย...</Text>
              </View>
            ) : legalError ? (
              <View className="items-start">
                <Text className="text-caption font-kanit-medium text-sale">{legalError}</Text>
                <TouchableOpacity onPress={() => void loadLegalVersions()} className="mt-2" accessibilityRole="button">
                  <Text className="text-small font-kanit-medium text-brand underline">ลองใหม่</Text>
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
                <Ionicons
                  name={consentTicked ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={consentTicked ? colors.brand : colors.ink4}
                  style={{ marginTop: 1 }}
                />
                <Text className="flex-1 text-small font-kanit text-ink-2 ml-2.5 leading-5">
                  ฉันได้อ่านและยอมรับ{' '}
                  <Text className="font-kanit-medium text-brand" onPress={() => router.push('/legal/terms' as Href)}>
                    ข้อกำหนดการใช้งาน
                  </Text>{' '}
                  และ{' '}
                  <Text className="font-kanit-medium text-brand" onPress={() => router.push('/legal/privacy' as Href)}>
                    นโยบายความเป็นส่วนตัว
                  </Text>
                </Text>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            className={`rounded-card py-3 items-center justify-center ${
              loading || !consentTicked || legalLoading || legalError ? 'bg-slate-300' : 'bg-brand active:bg-brand'
            }`}
            onPress={handleRegister}
            disabled={loading || !consentTicked || legalLoading || !!legalError}
            accessibilityRole="button"
            accessibilityState={{ disabled: loading || !consentTicked, busy: loading }}
          >
            {loading ? (
              <ActivityIndicator size="small" color={colors.card} />
            ) : (
              <Text className="text-title font-kanit-medium text-white tracking-wide">ตกลง</Text>
            )}
          </TouchableOpacity>
        </View>

        <View className="items-center mt-6 flex-row justify-center">
          <Text className="text-small font-kanit-medium text-ink-3">มีบัญชีอยู่แล้ว? </Text>
          <Link href="/login" asChild>
            <TouchableOpacity accessibilityRole="link">
              <Text className="text-small font-kanit-medium text-brand">เข้าสู่ระบบ</Text>
            </TouchableOpacity>
          </Link>
        </View>
        <DoodleFill />
      </ScrollView>
    </View>
  );
}
