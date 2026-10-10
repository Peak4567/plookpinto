import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { authRecoverComplete, authRecoverStart } from '../../../lib/api/auth';
import { toThaiMessage } from '../../../lib/errors';

/**
 * F.2 `login/forgot-password.tsx` — recovery OTP flow (B.4 "Forgot password"). Step 1 asks for
 * the identifier and always reports success (no account enumeration, E.1 `recover_start`). Step 2
 * takes the 6-digit code from the Reset Password email template plus a new password.
 */
export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

  const handleRequestCode = async () => {
    if (submittingRef.current) return;
    if (!identifier.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อบัญชีหรืออีเมลที่ต้องการกู้คืนด้วยครับ');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    try {
      await authRecoverStart({ identifier: identifier.trim() });
      setStep(2);
      Alert.alert(
        'ส่งรหัสแล้ว',
        'หากพบบัญชีที่ตรงกับข้อมูลนี้ เราได้ส่งรหัสยืนยันไปที่อีเมลของบัญชีนั้นแล้ว กรุณาตรวจสอบอีเมลของคุณ'
      );
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (submittingRef.current) return;
    const trimmedCode = code.trim();
    if (trimmedCode.length !== 6) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกรหัสยืนยัน 6 หลักจากอีเมลของคุณ');
      return;
    }
    if (newPassword.length < 8 || /\s/.test(newPassword)) {
      Alert.alert('แจ้งเตือน', 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษรและห้ามมีเว้นวรรค');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('แจ้งเตือน', 'รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    try {
      await authRecoverComplete({ identifier: identifier.trim(), code: trimmedCode, new_password: newPassword });
      Alert.alert('สำเร็จ', 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว กรุณาเข้าสู่ระบบใหม่', [
        { text: 'ตกลง', onPress: () => router.replace('/login') },
      ]);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      {/* ส่วนหัว Header */}
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity
          onPress={() => (step === 2 ? setStep(1) : router.back())}
          className="flex-row items-center p-1"
        >
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="text-lg font-ibm-bold text-slate-800">กู้คืนรหัสผ่าน</Text>
        <View className="w-10" />
      </View>

      <ScrollView className="flex-1 p-4 mt-4" showsVerticalScrollIndicator={false}>
        <View className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
          {step === 1 ? (
            <>
              <Text className="text-xl font-ibm-bold text-[#5b8c4d] mb-1">พบปัญหาในการเข้าสู่ระบบ?</Text>
              <Text className="text-xs font-ibm-bold text-slate-400 mb-5">
                กรอกชื่อบัญชีหรืออีเมลของคุณด้านล่าง เพื่อขอรับรหัสยืนยันสำหรับตั้งรหัสผ่านใหม่
              </Text>

              <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 mb-4">
                <FontAwesome name="user" size={16} color="#5b8c4d" />
                <TextInput
                  className="flex-1 text-slate-800 font-ibm-bold text-sm h-12 ml-2.5"
                  placeholder="กรอกชื่อบัญชีหรืออีเมลของคุณ"
                  placeholderTextColor="#a0aec0"
                  value={identifier}
                  onChangeText={setIdentifier}
                  autoCapitalize="none"
                  editable={!loading}
                />
              </View>

              <TouchableOpacity
                onPress={handleRequestCode}
                disabled={loading}
                className="bg-[#6b9649] rounded-xl py-3.5 items-center justify-center active:bg-[#587d3c]"
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text className="text-base font-ibm-bold text-white">ขอรหัสยืนยัน</Text>
                )}
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text className="text-xl font-ibm-bold text-[#5b8c4d] mb-1">ตั้งรหัสผ่านใหม่</Text>
              <Text className="text-xs font-ibm-bold text-slate-400 mb-5">
                กรอกรหัสยืนยัน 6 หลักจากอีเมล และตั้งรหัสผ่านใหม่ของคุณ
              </Text>

              <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 mb-4">
                <FontAwesome name="key" size={16} color="#5b8c4d" />
                <TextInput
                  className="flex-1 text-slate-800 font-ibm-bold text-sm h-12 ml-2.5"
                  placeholder="รหัสยืนยัน 6 หลัก"
                  placeholderTextColor="#a0aec0"
                  value={code}
                  onChangeText={(t) => setCode(t.replace(/[^0-9]/g, ''))}
                  keyboardType="number-pad"
                  maxLength={6}
                  editable={!loading}
                />
              </View>

              <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 mb-4">
                <FontAwesome name="lock" size={16} color="#5b8c4d" />
                <TextInput
                  className="flex-1 text-slate-800 font-ibm-bold text-sm h-12 ml-2.5"
                  placeholder="รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)"
                  placeholderTextColor="#a0aec0"
                  secureTextEntry
                  value={newPassword}
                  onChangeText={setNewPassword}
                  autoCapitalize="none"
                  editable={!loading}
                />
              </View>

              <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 mb-4">
                <FontAwesome name="check-square-o" size={16} color="#5b8c4d" />
                <TextInput
                  className="flex-1 text-slate-800 font-ibm-bold text-sm h-12 ml-2.5"
                  placeholder="ยืนยันรหัสผ่านใหม่"
                  placeholderTextColor="#a0aec0"
                  secureTextEntry
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  autoCapitalize="none"
                  editable={!loading}
                />
              </View>

              <TouchableOpacity
                onPress={handleResetPassword}
                disabled={loading}
                className="bg-[#6b9649] rounded-xl py-3.5 items-center justify-center active:bg-[#587d3c]"
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text className="text-base font-ibm-bold text-white">ตั้งรหัสผ่านใหม่</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity onPress={handleRequestCode} disabled={loading} className="mt-3 items-center">
                <Text className="text-xs font-ibm-bold text-[#5b8c4d]">ส่งรหัสยืนยันอีกครั้ง</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
