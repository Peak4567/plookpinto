import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { toThaiMessage } from '../../../lib/errors';
import { prepareImage } from '../../../lib/image';
import { supabase, uploadPublicFile } from '../../../lib/supabase';
import { isValidThaiPhone } from '../../../lib/validate';

export default function ManageAccountScreen() {
  const router = useRouter();
  const { status, profile, refreshProfile, lastError } = useAuth();

  const [firstName, setFirstName] = useState(profile?.first_name ?? '');
  const [lastName, setLastName] = useState(profile?.last_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [pickedAvatarUri, setPickedAvatarUri] = useState<string | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!profile) return;
    setFirstName(profile.first_name ?? '');
    setLastName(profile.last_name ?? '');
    setPhone(profile.phone ?? '');
  }, [profile]);

  const pickAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.9,
    });
    if (!result.canceled) {
      setPickedAvatarUri(result.assets[0].uri);
    }
  };

  const handleUpdateProfile = async () => {
    if (savingRef.current) return;
    if (!profile) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    if (!firstName.trim() || !lastName.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อและนามสกุลด้วยครับ');
      return;
    }

    const trimmedPhone = phone.trim();
    if (trimmedPhone && !isValidThaiPhone(trimmedPhone)) {
      Alert.alert('แจ้งเตือน', 'รูปแบบเบอร์โทรศัพท์ไม่ถูกต้อง');
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    try {
      let newAvatarUrl = profile.avatar_url ?? null;

      if (pickedAvatarUri) {
        // F.1/F.2: avatar upload goes through the admin-configurable compressor then the new
        // public-media bucket (public-media/<uid>/avatars/<uuid>.jpg), not the legacy
        // `uploadLocalFile`.
        const prepared = await prepareImage(pickedAvatarUri, 'avatar');
        const { publicUrl } = await uploadPublicFile(prepared.uri, 'public-media', 'avatars', prepared.mimeType);
        newAvatarUrl = publicUrl;
      }

      // RLS (D): buyers may update their own first_name/last_name/phone/avatar_url directly —
      // email stays read-only here (changing it requires the admin, per F.2).
      const { error } = await supabase
        .from('users')
        .update({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          phone: trimmedPhone || null,
          avatar_url: newAvatarUrl,
        })
        .eq('id', profile.id);

      if (error) throw new Error(error.message);

      setPickedAvatarUri(null);
      await refreshProfile();
      Alert.alert('สำเร็จ', 'อัปเดตข้อมูลบัญชีเรียบร้อยแล้วครับ');
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const getRoleDisplay = (level: string) => {
    if (level === 'admin') {
      return {
        badgeText: 'แอดมิน',
        badgeBg: 'bg-amber-100 border-amber-300',
        badgeTextColor: 'text-amber-600',
        fullText: 'ผู้ดูแลระบบ (Admin)',
        iconColor: '#fbbf24'
      };
    } else if (level === 'staff') {
      return {
        badgeText: 'เจ้าหน้าที่',
        badgeBg: 'bg-blue-100 border-blue-300',
        badgeTextColor: 'text-blue-600',
        fullText: 'เจ้าหน้าที่หน้างาน (Staff)',
        iconColor: '#3b82f6'
      };
    } else if (level === 'user') {
      return {
        badgeText: 'ผู้ใช้ทั่วไป',
        badgeBg: 'bg-green-100 border-green-300',
        badgeTextColor: 'text-[#5b8c4d]',
        fullText: 'ผู้ใช้งานทั่วไป (User)',
        iconColor: '#5b8c4d'
      };
    } else {
      return {
        badgeText: 'ไม่ระบุ',
        badgeBg: 'bg-slate-100 border-slate-300',
        badgeTextColor: 'text-slate-500',
        fullText: 'ไม่ระบุตำแหน่ง (Unspecified)',
        iconColor: '#94a3b8'
      };
    }
  };

  const username = profile?.username ?? 'ผู้ใช้งาน';
  const roleDisplay = getRoleDisplay(profile?.level ?? '');
  const displayAvatarUri = pickedAvatarUri || profile?.avatar_url || '';

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">ย้อนกลับ</Text>
        </TouchableOpacity>

        <View className="absolute left-0 right-0 top-14 items-center -z-10">
          <Text className="text-lg font-ibm-bold text-slate-800">จัดการบัญชี</Text>
        </View>
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 60 }}>
        {/* ส่วนแสดง Avatar และสถานะ */}
        <View className="items-center mt-6">
          <TouchableOpacity
            onPress={pickAvatar}
            className="w-24 h-24 bg-[#e2edd9] rounded-full items-center justify-center border-4 border-white relative overflow-hidden"
          >
            {displayAvatarUri ? (
              <Image source={{ uri: displayAvatarUri }} className="w-full h-full" resizeMode="cover" />
            ) : (
              <FontAwesome name="user" size={48} color="#5b8c4d" />
            )}
            <View className="absolute bottom-0 right-0">
              <FontAwesome name="camera" size={12} color="white" />
            </View>
          </TouchableOpacity>
          <Text className="text-xs font-ibm-bold text-[#5b8c4d] mt-2">แตะที่รูปเพื่อเปลี่ยนรูปโปรไฟล์</Text>

          <View className="flex-row items-center mt-3">
            <Text className="text-lg font-ibm-bold text-slate-800">{username}</Text>
            <View className={`ml-2 px-2.5 py-0.5 rounded-full border ${roleDisplay.badgeBg}`}>
              <Text className={`text-[10px] font-ibm-bold ${roleDisplay.badgeTextColor}`}>
                {roleDisplay.badgeText}
              </Text>
            </View>
          </View>
          <Text className="text-xs font-ibm-bold text-slate-400 mt-1">ผู้ใช้งานระบบ Plook Pinto</Text>
        </View>

        {!profile ? (
          status === 'signedOut' ? (
            <View className="items-center mt-10 px-8">
              <FontAwesome name="user-circle-o" size={40} color="#cbd5e1" />
              <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">
                กรุณาเข้าสู่ระบบเพื่อจัดการข้อมูลบัญชี
              </Text>
              <TouchableOpacity
                onPress={() => router.push('/login' as any)}
                className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl"
              >
                <Text className="font-ibm-bold text-white text-sm">เข้าสู่ระบบ</Text>
              </TouchableOpacity>
            </View>
          ) : lastError ? (
            <View className="items-center mt-10 px-8">
              <Text className="font-ibm-bold text-slate-500 text-sm text-center">
                โหลดข้อมูลบัญชีไม่สำเร็จ กรุณาลองใหม่
              </Text>
              <TouchableOpacity
                onPress={() => void refreshProfile()}
                className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl"
              >
                <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View className="items-center mt-10">
              <ActivityIndicator size="small" color="#5b8c4d" />
            </View>
          )
        ) : (
          <View className="mx-4 mt-6 bg-white rounded-xl border border-slate-200 p-4">
            <Text className="text-sm font-ibm-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">
              ข้อมูลส่วนตัว
            </Text>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ชื่อบัญชีผู้ใช้</Text>
              <View className="bg-slate-50 rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-2.5">
                <FontAwesome name="user-o" size={16} color="#94a3b8" />
                <Text className="text-slate-500 font-ibm-bold text-sm ml-2.5">{username}</Text>
              </View>
            </View>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">สถานะบัญชี (ตำแหน่ง)</Text>
              <View className="bg-slate-100 rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-2.5">
                <FontAwesome name="shield" size={16} color={roleDisplay.iconColor} />
                <Text className="text-slate-500 font-ibm-bold text-sm ml-2.5">
                  {roleDisplay.fullText}
                </Text>
              </View>
            </View>

            <View className="flex-row mb-4">
              <View className="flex-1 mr-2">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ชื่อ</Text>
                <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-1">
                  <TextInput
                    className="flex-1 text-slate-800 font-ibm-bold text-sm h-9 p-0"
                    placeholder="ชื่อจริง"
                    placeholderTextColor="#a0aec0"
                    value={firstName}
                    onChangeText={setFirstName}
                  />
                </View>
              </View>
              <View className="flex-1 ml-2">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">นามสกุล</Text>
                <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-1">
                  <TextInput
                    className="flex-1 text-slate-800 font-ibm-bold text-sm h-9 p-0"
                    placeholder="นามสกุล"
                    placeholderTextColor="#a0aec0"
                    value={lastName}
                    onChangeText={setLastName}
                  />
                </View>
              </View>
            </View>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">อีเมล</Text>
              <View className="bg-slate-100 rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-2.5">
                <FontAwesome name="envelope-o" size={15} color="#94a3b8" />
                <Text className="flex-1 text-slate-500 font-ibm-bold text-sm ml-2.5">
                  {profile.email || 'ไม่มีอีเมล'}
                </Text>
              </View>
              <Text className="text-[10px] font-ibm text-slate-400 mt-1">เปลี่ยนอีเมลติดต่อผู้ดูแลระบบ</Text>
            </View>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">เบอร์โทรศัพท์</Text>
              <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-1">
                <FontAwesome name="phone" size={15} color="#5b8c4d" />
                <TextInput
                  className="flex-1 text-slate-800 font-ibm-bold text-sm h-9 ml-2.5 p-0"
                  placeholder="กรอกเบอร์โทรศัพท์ของคุณ"
                  placeholderTextColor="#a0aec0"
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                />
              </View>
            </View>

            <TouchableOpacity
              onPress={handleUpdateProfile}
              disabled={isSaving}
              className="rounded-xl py-3 items-center justify-center bg-[#6b9649] active:bg-[#587d3c]"
            >
              {isSaving ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text className="text-base font-ibm-bold text-white tracking-wide">บันทึกการเปลี่ยนแปลง</Text>
              )}
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
