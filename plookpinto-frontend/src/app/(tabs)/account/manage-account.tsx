import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { supabase, uploadPublicFile } from '../../../lib/supabase';
import { toThaiMessage } from '../../../lib/errors';
import { isValidThaiPhone } from '../../../lib/validate';
import type { Profile } from '../../../types/api';

export default function ManageAccountScreen() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();
  const { refreshProfile } = useAuth();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [pickedAvatarUri, setPickedAvatarUri] = useState<string | null>(null);

  const [isSaving, setIsSaving] = useState(false);

  const username = profile?.username ?? 'กำลังโหลด...';
  const userLevel = profile?.level ?? '';
  const email = profile?.email ?? '';

  // Form fields follow the server-verified profile. Email is NOT editable here (K Q5: change-email).
  const syncFromProfile = useCallback((p: Profile) => {
    setFirstName(p.first_name || '');
    setLastName(p.last_name || '');
    setPhone(p.phone || '');
    setAvatarUrl(p.avatar_url || '');
  }, []);

  useEffect(() => {
    if (profile) syncFromProfile(profile);
  }, [profile, syncFromProfile]);

  useFocusEffect(
    useCallback(() => {
      void refreshProfile();
    }, [refreshProfile])
  );

  const pickAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    if (!result.canceled) {
      setPickedAvatarUri(result.assets[0].uri);
    }
  };

  const handleUpdateProfile = async () => {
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
      Alert.alert('แจ้งเตือน', 'เบอร์โทรศัพท์ต้องเป็นตัวเลข 9-10 หลัก ขึ้นต้นด้วย 0');
      return;
    }

    setIsSaving(true);
    try {
      let newAvatarUrl = avatarUrl;

      if (pickedAvatarUri) {
        const uploaded = await uploadPublicFile(pickedAvatarUri, 'public-media', 'avatars', 'image/jpeg');
        newAvatarUrl = uploaded.publicUrl;
      }

      // RLS: own row only; email/username/level are not updatable from the client (K Q5).
      const { data: updated, error } = await supabase
        .from('users')
        .update({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          phone: trimmedPhone || null,
          avatar_url: newAvatarUrl || null,
        })
        .eq('id', profile.id)
        .select('id')
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!updated) throw new Error('ไม่พบบัญชีผู้ใช้ ไม่สามารถบันทึกข้อมูลได้');

      setAvatarUrl(newAvatarUrl);
      setPickedAvatarUri(null);
      await refreshProfile();
      Alert.alert('สำเร็จ', 'อัปเดตข้อมูลบัญชีเรียบร้อยแล้วครับ');
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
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

  const roleDisplay = getRoleDisplay(userLevel);
  const displayAvatarUri = pickedAvatarUri || avatarUrl;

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

        {!ready ? (
          <View className="items-center mt-10">
            <ActivityIndicator size="small" color="#5b8c4d" />
          </View>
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
                <FontAwesome name="envelope-o" size={15} color="#5b8c4d" />
                <Text className="flex-1 text-slate-600 font-ibm-bold text-sm ml-2.5" numberOfLines={1}>
                  {email || 'ยังไม่ได้ระบุอีเมล'}
                </Text>
              </View>
              <Link href={"/account/change-email" as any} asChild>
                <TouchableOpacity className="mt-2 self-start">
                  <Text className="text-xs font-ibm-bold text-[#5b8c4d]">เปลี่ยนอีเมล</Text>
                </TouchableOpacity>
              </Link>
            </View>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">เบอร์โทรศัพท์</Text>
              <View className="bg-slate-100 rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-2.5">
                <FontAwesome name="phone" size={15} color="#5b8c4d" />
                <Text className="flex-1 text-slate-600 font-ibm-bold text-sm ml-2.5" numberOfLines={1}>
                  {phone || 'ยังไม่ได้ระบุเบอร์โทรศัพท์'}
                </Text>
              </View>
              <Link href={"/account/change-phone" as any} asChild>
                <TouchableOpacity className="mt-2 self-start">
                  <Text className="text-xs font-ibm-bold text-[#5b8c4d]">เปลี่ยนเบอร์โทรศัพท์</Text>
                </TouchableOpacity>
              </Link>
            </View>

            <TouchableOpacity
              onPress={handleUpdateProfile}
              disabled={isSaving}
              className="bg-[#6b9649] rounded-xl py-3 items-center justify-center active:bg-[#587d3c]"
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
    </View>
  );
}
