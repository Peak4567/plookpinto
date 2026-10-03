import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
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
import { getSession, saveSession } from '../../../lib/session';
import { MAX_IMAGE_BYTES, supabase, uploadLocalFile } from '../../../lib/supabase';
import { isValidEmail, isValidThaiPhone } from '../../../lib/validate';

export default function ManageAccountScreen() {
  const router = useRouter();

  const [userId, setUserId] = useState<string | null>(null);
  const [username, setUsername] = useState('กำลังโหลด...');
  const [userLevel, setUserLevel] = useState('');

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [pickedAvatarUri, setPickedAvatarUri] = useState<string | null>(null);
  const [pickedAvatarMime, setPickedAvatarMime] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useFocusEffect(
    useCallback(() => {
      const fetchUserData = async () => {
        try {
          const session = await getSession();

          if (!session) {
            setUsername('ผู้ใช้งาน');
            setUserLevel('');
            setIsLoading(false);
            return;
          }

          setUsername(session.username);

          const { data: user, error } = await supabase
            .from('users')
            .select('id, username, level, first_name, last_name, email, phone, avatar_url')
            .eq('id', Number(session.userId))
            .maybeSingle();

          if (user && !error) {
            setUserId(String(user.id));
            setUsername(user.username);
            setUserLevel(user.level || '');
            setFirstName(user.first_name || '');
            setLastName(user.last_name || '');
            setEmail(user.email || '');
            setPhone(user.phone || '');
            setAvatarUrl(user.avatar_url || '');
          } else if (error) {
            setLoadFailed(true);
          } else {
            setUserLevel('');
          }
        } catch (error) {
          console.error('ดึงข้อมูลล้มเหลว:', error);
          setLoadFailed(true);
        } finally {
          setIsLoading(false);
        }
      };

      setIsLoading(true);
      setLoadFailed(false);
      fetchUserData();
    }, [reloadKey])
  );

  const retryLoad = () => setReloadKey((k) => k + 1);

  const pickAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    if (!result.canceled) {
      setPickedAvatarUri(result.assets[0].uri);
      setPickedAvatarMime(result.assets[0].mimeType ?? null);
    }
  };

  const handleUpdateProfile = async () => {
    if (!userId) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    if (!firstName.trim() || !lastName.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อและนามสกุลด้วยครับ');
      return;
    }

    const trimmedEmail = email.trim();
    if (trimmedEmail && !isValidEmail(trimmedEmail)) {
      Alert.alert('แจ้งเตือน', 'รูปแบบอีเมลไม่ถูกต้อง');
      return;
    }

    const trimmedPhone = phone.trim();
    if (trimmedPhone && !isValidThaiPhone(trimmedPhone)) {
      Alert.alert('แจ้งเตือน', 'รูปแบบเบอร์โทรศัพท์ไม่ถูกต้อง');
      return;
    }

    setIsSaving(true);
    try {
      let newAvatarUrl = avatarUrl;

      if (pickedAvatarUri) {
        newAvatarUrl = await uploadLocalFile(pickedAvatarUri, 'avatars', pickedAvatarMime, {
          maxBytes: MAX_IMAGE_BYTES,
        });
      }

      const { data: updated, error } = await supabase
        .from('users')
        .update({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: trimmedEmail || null,
          phone: trimmedPhone || null,
          avatar_url: newAvatarUrl || null,
        })
        .eq('id', userId)
        .select('id, username')
        .maybeSingle();

      if (error) {
        throw new Error(error.code === '23505' ? 'อีเมลนี้ถูกใช้งานโดยผู้ใช้อื่นแล้ว' : error.message);
      }

      if (!updated) {
        throw new Error('บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      }

      await saveSession({ id: updated.id, username: updated.username, level: userLevel || null });

      setAvatarUrl(newAvatarUrl);
      setPickedAvatarUri(null);
      setPickedAvatarMime(null);
      Alert.alert('สำเร็จ', 'อัปเดตข้อมูลบัญชีเรียบร้อยแล้วครับ');
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถบันทึกข้อมูลได้');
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

        {isLoading ? (
          <View className="items-center mt-10">
            <ActivityIndicator size="small" color="#5b8c4d" />
          </View>
        ) : (
          <View className="mx-4 mt-6 bg-white rounded-xl border border-slate-200 p-4">
            {loadFailed && (
              <View className="bg-red-50 border border-red-200 rounded-xl p-3.5 flex-row items-center justify-between mb-4">
                <View className="flex-1 flex-row items-center mr-2">
                  <FontAwesome name="exclamation-circle" size={16} color="#dc2626" />
                  <Text className="text-xs font-ibm-bold text-red-600 ml-2 flex-1">
                    ไม่พบข้อมูลบัญชี กรุณาลองใหม่
                  </Text>
                </View>
                <TouchableOpacity onPress={retryLoad} className="bg-red-100 rounded-lg px-3 py-1.5">
                  <Text className="text-xs font-ibm-bold text-red-600">ลองใหม่</Text>
                </TouchableOpacity>
              </View>
            )}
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
              <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-1">
                <FontAwesome name="envelope-o" size={15} color="#5b8c4d" />
                <TextInput
                  className="flex-1 text-slate-800 font-ibm-bold text-sm h-9 ml-2.5 p-0"
                  placeholder="กรอกอีเมลของคุณ"
                  placeholderTextColor="#a0aec0"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
              </View>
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
              disabled={isSaving || loadFailed}
              className={`rounded-xl py-3 items-center justify-center ${
                loadFailed ? 'bg-slate-300' : 'bg-[#6b9649] active:bg-[#587d3c]'
              }`}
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
