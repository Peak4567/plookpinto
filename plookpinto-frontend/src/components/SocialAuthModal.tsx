import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

const API_BASE_URL = 'http://10.0.2.2:8001/api';
const { height: SCREEN_HEIGHT } = Dimensions.get('window');

interface SocialAuthModalProps {
  visible: boolean;
  provider: 'google' | 'facebook' | null;
  onClose: () => void;
  mode?: 'login' | 'register';
}

interface DemoAccount {
  name: string;
  email: string;
  avatar_url: string;
  provider_id: string;
}

const DEMO_GOOGLE_ACCOUNTS: DemoAccount[] = [
  {
    name: 'สมชาย รักเกษตร',
    email: 'somchai.farmer@gmail.com',
    avatar_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&q=80',
    provider_id: 'google_sub_1092837465',
  },
  {
    name: 'มาลี อินทรีย์สด',
    email: 'malee.organic@gmail.com',
    avatar_url: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150&q=80',
    provider_id: 'google_sub_9876543210',
  },
];

const DEMO_FACEBOOK_ACCOUNTS: DemoAccount[] = [
  {
    name: 'Somchai Farm Thailand',
    email: 'somchai.farm@facebook.com',
    avatar_url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&q=80',
    provider_id: 'fb_uid_5544332211',
  },
  {
    name: 'Green Smile Community',
    email: 'greensmile@facebook.com',
    avatar_url: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=150&q=80',
    provider_id: 'fb_uid_9988776655',
  },
];

export default function SocialAuthModal({ visible, provider, onClose, mode = 'login' }: SocialAuthModalProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [isCustomMode, setIsCustomMode] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customEmail, setCustomEmail] = useState('');

  if (!provider) return null;

  const isGoogle = provider === 'google';
  const providerTitle = isGoogle ? 'Google' : 'Facebook';
  const themeColor = isGoogle ? '#ea4335' : '#1877f2';
  const accounts = isGoogle ? DEMO_GOOGLE_ACCOUNTS : DEMO_FACEBOOK_ACCOUNTS;

  const handleAuthenticate = async (accountData: {
    name: string;
    email: string;
    avatar_url?: string;
    provider_id?: string;
  }) => {
    try {
      setLoading(true);

      const res = await fetch(`${API_BASE_URL}/auth/social-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          provider_id: accountData.provider_id || `${provider}_id_${Date.now()}`,
          email: accountData.email.trim(),
          name: accountData.name.trim(),
          avatar_url: accountData.avatar_url || null,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'เข้าสู่ระบบไม่สำเร็จ');
      }

      // Save user session in SecureStore
      await SecureStore.setItemAsync('userToken', 'isLoggedIn_True');
      await SecureStore.setItemAsync('username', data.user.username);
      await SecureStore.setItemAsync('userId', String(data.user.id));
      if (data.user.level) {
        await SecureStore.setItemAsync('userLevel', String(data.user.level));
      }

      onClose();

      Alert.alert(
        data.is_new_user ? 'ลงทะเบียนสำเร็จ 🎉' : 'เข้าสู่ระบบสำเร็จ 🎉',
        `ยินดีต้อนรับคุณ ${data.user.username} (${providerTitle})\n${data.message}`,
        [
          {
            text: 'เริ่มใช้งาน',
            onPress: () => {
              router.replace('/account');
            },
          },
        ]
      );
    } catch (error: any) {
      Alert.alert('เกิดข้อผิดพลาด', error.message || 'ไม่สามารถเชื่อมต่อหลังบ้านได้');
    } finally {
      setLoading(false);
    }
  };

  const handleCustomSubmit = () => {
    if (!customName.trim() || !customEmail.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อและอีเมลให้ครบถ้วน');
      return;
    }
    handleAuthenticate({
      name: customName,
      email: customEmail,
      provider_id: `${provider}_custom_${Date.now()}`,
    });
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={onClose}
    >
      <View className="flex-1 justify-end bg-black/60">
        <View
          style={{ maxHeight: SCREEN_HEIGHT * 0.85 }}
          className="bg-white rounded-t-3xl overflow-hidden shadow-2xl"
        >
          {/* Header */}
          <View className="px-5 pt-4 pb-3 border-b border-slate-100 flex-row items-center justify-between">
            <View className="flex-row items-center">
              <View
                style={{ backgroundColor: `${themeColor}15` }}
                className="w-8 h-8 rounded-full items-center justify-center mr-2.5"
              >
                <FontAwesome
                  name={isGoogle ? 'google' : 'facebook-official'}
                  size={16}
                  color={themeColor}
                />
              </View>
              <Text className="font-ibm-bold text-slate-800 text-base">
                {mode === 'register' ? `สมัครสมาชิกด้วย ${providerTitle}` : `เข้าสู่ระบบด้วย ${providerTitle}`}
              </Text>
            </View>

            <TouchableOpacity
              onPress={onClose}
              disabled={loading}
              className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center"
            >
              <FontAwesome name="times" size={14} color="#64748b" />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20 }}>
            {/* Provider Banner */}
            <View
              style={{ backgroundColor: isGoogle ? '#fef2f2' : '#eff6ff', borderColor: isGoogle ? '#fee2e2' : '#dbeafe' }}
              className="border rounded-2xl p-4 mb-4 flex-row items-center"
            >
              <FontAwesome
                name={isGoogle ? 'google' : 'facebook-official'}
                size={32}
                color={themeColor}
              />
              <View className="ml-3.5 flex-1">
                <Text className="font-ibm-bold text-slate-800 text-sm">
                  บริการเชื่อมต่อบัญชี {providerTitle}
                </Text>
                <Text className="font-ibm text-slate-500 text-xs mt-0.5">
                  ระบบจะตรวจสอบและลงทะเบียนเข้าฐานข้อมูลหลังบ้าน PlookPinto ให้อัตโนมัติ
                </Text>
              </View>
            </View>

            {!isCustomMode ? (
              <>
                <Text className="font-ibm-bold text-slate-700 text-xs mb-2.5">
                  เลือกบัญชี {providerTitle} ที่ต้องการดำเนินการต่อ:
                </Text>

                {accounts.map((acc, index) => (
                  <TouchableOpacity
                    key={index}
                    disabled={loading}
                    onPress={() => handleAuthenticate(acc)}
                    className="flex-row items-center bg-white border border-slate-200 rounded-2xl p-3 mb-2.5 active:bg-slate-50"
                  >
                    <Image
                      source={{ uri: acc.avatar_url }}
                      className="w-11 h-11 rounded-full bg-slate-100"
                      resizeMode="cover"
                    />
                    <View className="ml-3 flex-1">
                      <Text className="font-ibm-bold text-slate-800 text-xs">{acc.name}</Text>
                      <Text className="font-ibm text-slate-400 text-[11px] mt-0.5">{acc.email}</Text>
                    </View>
                    <FontAwesome name="chevron-right" size={12} color="#94a3b8" />
                  </TouchableOpacity>
                ))}

                <TouchableOpacity
                  disabled={loading}
                  onPress={() => setIsCustomMode(true)}
                  className="flex-row items-center justify-center border border-dashed border-slate-300 rounded-2xl py-3 mt-1 active:bg-slate-50"
                >
                  <FontAwesome name="plus-circle" size={14} color="#5b8c4d" />
                  <Text className="font-ibm-bold text-[#5b8c4d] text-xs ml-2">
                    ใช้บัญชี {providerTitle} อื่น
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              /* Custom Account Input */
              <View className="bg-white border border-slate-200 rounded-2xl p-4">
                <Text className="font-ibm-bold text-slate-800 text-xs mb-3">
                  กรอกข้อมูลบัญชี {providerTitle}
                </Text>

                <View className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 mb-3">
                  <Text className="font-ibm text-[10px] text-slate-400">ชื่อ-นามสกุล / ชื่อที่แสดง</Text>
                  <TextInput
                    value={customName}
                    onChangeText={setCustomName}
                    placeholder="เช่น สมชาย ใจดี"
                    placeholderTextColor="#a0aec0"
                    className="font-ibm-bold text-slate-800 text-xs mt-0.5 p-0"
                    editable={!loading}
                  />
                </View>

                <View className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 mb-4">
                  <Text className="font-ibm text-[10px] text-slate-400">อีเมล {providerTitle}</Text>
                  <TextInput
                    value={customEmail}
                    onChangeText={setCustomEmail}
                    placeholder={isGoogle ? 'เช่น user@gmail.com' : 'เช่น user@facebook.com'}
                    placeholderTextColor="#a0aec0"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    className="font-ibm-bold text-slate-800 text-xs mt-0.5 p-0"
                    editable={!loading}
                  />
                </View>

                <View className="flex-row" style={{ gap: 8 }}>
                  <TouchableOpacity
                    onPress={() => setIsCustomMode(false)}
                    disabled={loading}
                    className="flex-1 bg-slate-100 rounded-xl py-2.5 items-center justify-center active:bg-slate-200"
                  >
                    <Text className="font-ibm-bold text-slate-600 text-xs">ย้อนกลับ</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleCustomSubmit}
                    disabled={loading}
                    style={{ backgroundColor: themeColor }}
                    className="flex-1 rounded-xl py-2.5 items-center justify-center active:opacity-90"
                  >
                    {loading ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text className="font-ibm-bold text-white text-xs">ยืนยัน</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {loading && (
              <View className="items-center justify-center py-4">
                <ActivityIndicator size="small" color={themeColor} />
                <Text className="font-ibm text-slate-500 text-xs mt-2">
                  กำลังเชื่อมต่อและบันทึกข้อมูลเข้าระบบหลังบ้าน...
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
