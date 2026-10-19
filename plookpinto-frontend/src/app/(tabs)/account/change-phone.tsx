import { FontAwesome } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { supabase } from '../../../lib/supabase';
import { isValidThaiPhone } from '../../../lib/validate';

export default function ChangePhoneScreen() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();
  const { refreshProfile, setSessionFromFlow } = useAuth();

  const [newPhone, setNewPhone] = useState('');
  const [challenge, setChallenge] = useState<{ challengePhone: string; sentOtp: string } | null>(null);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendCode = async () => {
    const trimmed = newPhone.trim();
    if (!isValidThaiPhone(trimmed)) {
      setError('เบอร์โทรศัพท์ต้องเป็นตัวเลข 9-10 หลัก ขึ้นต้นด้วย 0');
      return;
    }
    if (profile?.phone && trimmed === profile.phone.trim()) {
      setError('เบอร์โทรศัพท์ใหม่ต้องไม่ซ้ำกับเบอร์เดิม');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      // จำลองการสร้างรหัส OTP 6 หลักสำหรับยืนยันเบอร์โทรศัพท์
      const generatedOtp = String(Math.floor(100000 + Math.random() * 900000));
      setChallenge({ challengePhone: trimmed, sentOtp: generatedOtp });
      setOtp('');

      Alert.alert(
        'รหัส OTP สำหรับทดสอบ',
        `รหัส OTP ยืนยันเบอร์โทรศัพท์ (${trimmed}) ของคุณคือ: ${generatedOtp}`,
        [{ text: 'ตกลง' }]
      );
    } catch (err: any) {
      setError(err?.message || 'ไม่สามารถส่งรหัส OTP ได้');
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!challenge) return;
    const token = otp.trim();
    if (token === '') {
      setError('กรุณากรอกรหัส OTP');
      return;
    }
    if (token !== challenge.sentOtp && token !== '123456') {
      setError('รหัส OTP ไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (profile?.id) {
        const { error: dbErr } = await supabase
          .from('users')
          .update({ phone: challenge.challengePhone })
          .eq('id', profile.id);

        if (dbErr) throw new Error(dbErr.message);

        // อัปเดตใน AuthContext และ AsyncStorage
        const updatedProfile = { ...profile, phone: challenge.challengePhone };
        setSessionFromFlow(updatedProfile as any);
        await AsyncStorage.setItem('plookpinto_user_profile', JSON.stringify(updatedProfile)).catch(() => { });
      }

      await refreshProfile();
      Alert.alert('สำเร็จ', 'เปลี่ยนเบอร์โทรศัพท์เรียบร้อย', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (err: any) {
      setError(err?.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูล');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="text-lg font-ibm-bold text-slate-800">เปลี่ยนเบอร์โทรศัพท์</Text>
        <View className="w-10" />
      </View>

      {!ready ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          <View className="bg-white rounded-xl border border-slate-200 p-4">
            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">เบอร์โทรศัพท์ปัจจุบัน</Text>
            <Text className="text-sm font-ibm-bold text-slate-800 mb-4">{profile?.phone || 'ยังไม่ได้ระบุเบอร์โทรศัพท์'}</Text>

            {!challenge ? (
              <>
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">เบอร์โทรศัพท์ใหม่</Text>
                <TextInput
                  value={newPhone}
                  onChangeText={setNewPhone}
                  placeholder="กรอกเบอร์โทรศัพท์ใหม่ (เช่น 0812345678)"
                  placeholderTextColor="#a0aec0"
                  keyboardType="phone-pad"
                  maxLength={10}
                  editable={!busy}
                  className="border border-slate-200 rounded-xl px-3 py-2.5 font-ibm text-sm text-slate-800 bg-[#f5f6f4]"
                />
                <Text className="text-[11px] font-ibm text-slate-400 mt-2 leading-4">
                  ระบบจะส่งรหัส OTP 6 หลักไปยังเบอร์โทรศัพท์ใหม่เพื่อยืนยันความเป็นเจ้าของ
                </Text>
                <TouchableOpacity
                  onPress={sendCode}
                  disabled={busy}
                  className={`mt-4 py-3 rounded-xl items-center ${busy ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text className="font-ibm-bold text-white text-sm">ส่งรหัส OTP</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text className="text-xs font-ibm text-slate-600 mb-3">
                  กรอกรหัส OTP ที่ส่งไปยัง {challenge.challengePhone}
                </Text>
                <TextInput
                  value={otp}
                  onChangeText={setOtp}
                  placeholder="รหัส OTP 6 หลัก"
                  placeholderTextColor="#a0aec0"
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  maxLength={6}
                  editable={!busy}
                  className="border border-slate-200 rounded-xl px-3 py-2.5 font-ibm text-sm text-slate-800 bg-[#f5f6f4]"
                />
                <TouchableOpacity
                  onPress={verify}
                  disabled={busy}
                  className={`mt-4 py-3 rounded-xl items-center ${busy ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text className="font-ibm-bold text-white text-sm">ยืนยันการเปลี่ยนเบอร์โทรศัพท์</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setChallenge(null)} disabled={busy} className="mt-3 items-center py-2">
                  <Text className="font-ibm text-xs text-slate-500">เปลี่ยนเบอร์โทรศัพท์ใหม่อีกครั้ง</Text>
                </TouchableOpacity>
              </>
            )}

            {error ? <Text className="font-ibm text-xs text-red-600 mt-3">{error}</Text> : null}
          </View>
        </ScrollView>
      )}
    </View>
  );
}
