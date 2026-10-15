import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { supabase, uploadLocalFile } from '../../../lib/supabase';

interface PlookAvatar {
  id: string;
  name: string;
  category: 'มาสคอต' | 'เกษตรกร' | 'ผักและผลไม้' | 'เพื่อนฟาร์ม';
  url: string;
}

const PLOOK_AVATARS: PlookAvatar[] = [
  {
    id: 'sprout',
    name: 'น้องต้นกล้า',
    category: 'มาสคอต',
    url: 'https://api.dicebear.com/7.x/bottts/png?seed=PlookSprout&backgroundColor=c0aede,b6e3f4',
  },
  {
    id: 'chef',
    name: 'เชฟปลูกปิ่นโต',
    category: 'มาสคอต',
    url: 'https://api.dicebear.com/7.x/adventurer/png?seed=ChefPlookPinto&backgroundColor=b6e3f4',
  },
  {
    id: 'farmer_uncle',
    name: 'คุณลุงชาวสวน',
    category: 'เกษตรกร',
    url: 'https://api.dicebear.com/7.x/adventurer/png?seed=FarmerUnclePlook&backgroundColor=ffdfbf',
  },
  {
    id: 'farmer_girl',
    name: 'สาวสวนผัก',
    category: 'เกษตรกร',
    url: 'https://api.dicebear.com/7.x/adventurer/png?seed=FarmerGirlPlook&backgroundColor=ffd5dc',
  },
  {
    id: 'farmer_boy',
    name: 'หนุ่มเกษตรกร',
    category: 'เกษตรกร',
    url: 'https://api.dicebear.com/7.x/adventurer/png?seed=FarmerBoyGreen&backgroundColor=d1d4f9',
  },
  {
    id: 'tomato',
    name: 'น้องมะเขือเทศ',
    category: 'ผักและผลไม้',
    url: 'https://api.dicebear.com/7.x/fun-emoji/png?seed=TomatoPlook&backgroundColor=ffd5dc',
  },
  {
    id: 'carrot',
    name: 'น้องแครอท',
    category: 'ผักและผลไม้',
    url: 'https://api.dicebear.com/7.x/fun-emoji/png?seed=CarrotPlook&backgroundColor=ffdfbf',
  },
  {
    id: 'corn',
    name: 'น้องข้าวโพด',
    category: 'ผักและผลไม้',
    url: 'https://api.dicebear.com/7.x/fun-emoji/png?seed=CornPlook&backgroundColor=ffdfbf',
  },
  {
    id: 'watermelon',
    name: 'น้องแตงโม',
    category: 'ผักและผลไม้',
    url: 'https://api.dicebear.com/7.x/fun-emoji/png?seed=WatermelonPlook&backgroundColor=b6e3f4',
  },
  {
    id: 'strawberry',
    name: 'น้องสตรอว์เบอร์รี่',
    category: 'ผักและผลไม้',
    url: 'https://api.dicebear.com/7.x/lorelei/png?seed=StrawberryPlook&backgroundColor=ffd5dc',
  },
  {
    id: 'avocado',
    name: 'น้องอะโวคาโด',
    category: 'ผักและผลไม้',
    url: 'https://api.dicebear.com/7.x/bottts/png?seed=AvocadoPlook&backgroundColor=d1d4f9',
  },
  {
    id: 'mushroom',
    name: 'น้องเห็ดหอม',
    category: 'ผักและผลไม้',
    url: 'https://api.dicebear.com/7.x/fun-emoji/png?seed=MushroomPlook&backgroundColor=ffdfbf',
  },
  {
    id: 'bee',
    name: 'น้องผึ้งขยัน',
    category: 'เพื่อนฟาร์ม',
    url: 'https://api.dicebear.com/7.x/bottts/png?seed=HoneyBeePlook&backgroundColor=ffdfbf',
  },
  {
    id: 'bunny',
    name: 'กระต่ายฟาร์ม',
    category: 'เพื่อนฟาร์ม',
    url: 'https://api.dicebear.com/7.x/fun-emoji/png?seed=FarmBunnyPlook&backgroundColor=b6e3f4',
  },
];

const GENDER_OPTIONS = [
  { label: 'ไม่ระบุ', value: '' },
  { label: 'ชาย', value: 'ชาย' },
  { label: 'หญิง', value: 'หญิง' },
  { label: 'อื่นๆ', value: 'อื่นๆ' },
];

const formatThaiDate = (isoString?: string | null) => {
  if (!isoString) return 'ไม่ระบุ';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return 'ไม่ระบุ';
    const thaiMonths = [
      'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
      'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
    ];
    return `${d.getDate()} ${thaiMonths[d.getMonth()]} พ.ศ. ${d.getFullYear() + 543}`;
  } catch {
    return 'ไม่ระบุ';
  }
};

export default function ManageAccountScreen() {
  const router = useRouter();

  // Basic Account
  const [userId, setUserId] = useState<string | null>(null);
  const [username, setUsername] = useState('กำลังโหลด...');
  const [userLevel, setUserLevel] = useState('');
  const [createdAt, setCreatedAt] = useState<string | null>(null);

  // Profile Details
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [pickedAvatarUri, setPickedAvatarUri] = useState<string | null>(null);

  // Auth Provider
  const [authProvider, setAuthProvider] = useState<string | null>(null);
  const [googleId, setGoogleId] = useState<string | null>(null);
  const [facebookId, setFacebookId] = useState<string | null>(null);

  // Address Details
  const [houseNumber, setHouseNumber] = useState('');
  const [village, setVillage] = useState('');
  const [soi, setSoi] = useState('');
  const [road, setRoad] = useState('');
  const [subDistrict, setSubDistrict] = useState('');
  const [district, setDistrict] = useState('');
  const [province, setProvince] = useState('');
  const [postalCode, setPostalCode] = useState('');

  // States
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [avatarTab, setAvatarTab] = useState<string>('ทั้งหมด');

  // Fetch full user profile & address
  useFocusEffect(
    useCallback(() => {
      const fetchUserData = async () => {
        try {
          let storedName = await SecureStore.getItemAsync('username');

          if (!storedName) {
            const uid = await SecureStore.getItemAsync('userId');
            if (uid) {
              const { data: u } = await supabase.from('users').select('username').eq('id', Number(uid)).single();
              if (u?.username) storedName = u.username;
            }
          }

          if (!storedName) {
            setUsername('ผู้ใช้งาน');
            setUserLevel('user');
            setIsLoading(false);
            return;
          }

          setUsername(storedName);

          const { data: user, error } = await supabase
            .from('users')
            .select(`
              id, username, level, first_name, last_name, email, phone, avatar_url,
              gender, birth_date, bio,
              house_number, village, soi, road, sub_district, district, province, postal_code,
              auth_provider, google_id, facebook_id, created_at
            `)
            .eq('username', storedName)
            .maybeSingle();

          if (user && !error) {
            setUserId(String(user.id));
            setUserLevel(user.level || 'user');
            setFirstName(user.first_name || '');
            setLastName(user.last_name || '');
            setEmail(user.email || '');
            setPhone(user.phone || '');
            setAvatarUrl(user.avatar_url || '');
            setGender(user.gender || '');
            setBirthDate(user.birth_date || '');
            setBio(user.bio || '');

            setAuthProvider(user.auth_provider || null);
            setGoogleId(user.google_id || null);
            setFacebookId(user.facebook_id || null);
            setCreatedAt(user.created_at || null);

            setHouseNumber(user.house_number || '');
            setVillage(user.village || '');
            setSoi(user.soi || '');
            setRoad(user.road || '');
            setSubDistrict(user.sub_district || '');
            setDistrict(user.district || '');
            setProvince(user.province || '');
            setPostalCode(user.postal_code || '');

            await SecureStore.setItemAsync('userId', String(user.id));
          }
        } catch (error) {
          console.error('ดึงข้อมูลล้มเหลว:', error);
        } finally {
          setIsLoading(false);
        }
      };

      setIsLoading(true);
      fetchUserData();
    }, [])
  );

  // Pick image from local gallery
  const pickAvatarFromGallery = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        setPickedAvatarUri(result.assets[0].uri);
        setShowAvatarModal(false);
      }
    } catch {
      Alert.alert('แจ้งเตือน', 'ไม่สามารถเข้าถึงคลังรูปภาพได้ กรุณาอนุญาตสิทธิ์ในอุปกรณ์');
    }
  };

  // Select a preset PlookPinto avatar
  const handleSelectPlookAvatar = (avatar: PlookAvatar) => {
    setPickedAvatarUri(null);
    setAvatarUrl(avatar.url);
    setShowAvatarModal(false);
  };

  // Save all profile and address fields
  const handleUpdateProfile = async () => {
    if (!userId) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }

    setIsSaving(true);
    try {
      let newAvatarUrl = avatarUrl;

      if (pickedAvatarUri) {
        newAvatarUrl = await uploadLocalFile(pickedAvatarUri, 'avatars', 'image/jpeg');
      }

      const { error } = await supabase
        .from('users')
        .update({
          first_name: firstName.trim() || null,
          last_name: lastName.trim() || null,
          email: email.trim() || null,
          phone: phone.trim() || null,
          gender: gender || null,
          birth_date: birthDate.trim() || null,
          bio: bio.trim() || null,
          house_number: houseNumber.trim() || null,
          village: village.trim() || null,
          soi: soi.trim() || null,
          road: road.trim() || null,
          sub_district: subDistrict.trim() || null,
          district: district.trim() || null,
          province: province.trim() || null,
          postal_code: postalCode.trim() || null,
          avatar_url: newAvatarUrl || null,
        })
        .eq('id', Number(userId));

      if (error) {
        throw new Error(error.code === '23505' ? 'อีเมลนี้ถูกใช้งานโดยบัญชีอื่นแล้ว' : error.message);
      }

      setAvatarUrl(newAvatarUrl);
      setPickedAvatarUri(null);

      Alert.alert('สำเร็จ', 'บันทึกข้อมูลส่วนตัวและที่อยู่เรียบร้อยแล้วครับ', [
        { text: 'ตกลง' },
      ]);
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถบันทึกข้อมูลได้');
    } finally {
      setIsSaving(false);
    }
  };

  // Role display
  const roleDisplay = useMemo(() => {
    if (userLevel === 'admin') {
      return {
        badgeText: 'ผู้ดูแลระบบ (Admin)',
        badgeBg: 'bg-amber-50 border-amber-200',
        badgeTextColor: 'text-amber-700',
        icon: 'shield',
        iconColor: '#d97706',
      };
    } else if (userLevel === 'seller') {
      return {
        badgeText: 'ร้านค้าเกษตรกร (Seller)',
        badgeBg: 'bg-emerald-50 border-emerald-200',
        badgeTextColor: 'text-[#5b8c4d]',
        icon: 'shopping-bag',
        iconColor: '#5b8c4d',
      };
    }
    return {
      badgeText: 'ผู้ใช้งานทั่วไป (Member)',
      badgeBg: 'bg-slate-50 border-slate-200',
      badgeTextColor: 'text-slate-600',
      icon: 'user-o',
      iconColor: '#64748b',
    };
  }, [userLevel]);

  // Provider display
  const providerDisplay = useMemo(() => {
    if (authProvider === 'google' || googleId) {
      return {
        title: 'Google Account',
        badge: 'เชื่อมต่อผ่าน Google',
        icon: 'google',
        iconColor: '#ea4335',
        badgeBg: 'bg-rose-50 border-rose-200 text-rose-700',
        channelNote: 'คุณได้สมัครและลงชื่อเข้าใช้ผ่านบัญชี Google',
      };
    }
    if (authProvider === 'facebook' || facebookId) {
      return {
        title: 'Facebook Account',
        badge: 'เชื่อมต่อผ่าน Facebook',
        icon: 'facebook-square',
        iconColor: '#1877f2',
        badgeBg: 'bg-blue-50 border-blue-200 text-blue-700',
        channelNote: 'คุณได้สมัครและลงชื่อเข้าใช้ผ่านบัญชี Facebook',
      };
    }
    return {
      title: 'PlookPinto Account',
      badge: 'อีเมลและรหัสผ่านระบบ',
      icon: 'leaf',
      iconColor: '#5b8c4d',
      badgeBg: 'bg-emerald-50 border-emerald-200 text-emerald-800',
      channelNote: 'คุณได้สมัครผ่านระบบ PlookPinto โดยตรง ปลอดภัยด้วยรหัสผ่านเข้ารหัส',
    };
  }, [authProvider, googleId, facebookId]);

  // Full formatted address preview
  const formattedAddressPreview = useMemo(() => {
    const parts = [
      houseNumber ? `บ้านเลขที่ ${houseNumber}` : '',
      village ? `หมู่บ้าน/อาคาร ${village}` : '',
      soi ? `ซอย ${soi}` : '',
      road ? `ถนน ${road}` : '',
      subDistrict ? `ตำบล/แขวง ${subDistrict}` : '',
      district ? `อำเภอ/เขต ${district}` : '',
      province ? `จังหวัด ${province}` : '',
      postalCode ? `รหัสไปรษณีย์ ${postalCode}` : '',
    ].filter(Boolean);

    return parts.length > 0 ? parts.join(' ') : 'ยังไม่ได้ระบุที่อยู่จัดส่ง';
  }, [houseNumber, village, soi, road, subDistrict, district, province, postalCode]);

  // Filtered preset avatars
  const filteredAvatars = useMemo(() => {
    if (avatarTab === 'ทั้งหมด') return PLOOK_AVATARS;
    return PLOOK_AVATARS.filter((a) => a.category === avatarTab);
  }, [avatarTab]);

  const displayAvatarUri = pickedAvatarUri || avatarUrl;

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      {/* ─── Header bar ─── */}
      <View className="bg-white px-4 pt-14 pb-3 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center p-1">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm text-slate-700 ml-1.5">กลับ</Text>
        </TouchableOpacity>

        <Text className="text-base font-ibm text-slate-800">ข้อมูลส่วนตัว</Text>

        <TouchableOpacity onPress={handleUpdateProfile} disabled={isSaving} className="p-1">
          {isSaving ? (
            <ActivityIndicator size="small" color="#5b8c4d" />
          ) : (
            <Text className="text-xs font-ibm text-[#5b8c4d]">บันทึก</Text>
          )}
        </TouchableOpacity>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* ─── Section 1: Profile Avatar & Identity ─── */}
        <View className="items-center pt-6 pb-4 bg-white border-b border-slate-100">
          <View style={{ position: 'relative' }}>
            <View className="w-24 h-24 rounded-full bg-[#f1f5eb] items-center justify-center border-2 border-[#5b8c4d]/20 overflow-hidden shadow-sm">
              {displayAvatarUri ? (
                <Image source={{ uri: displayAvatarUri }} className="w-full h-full" resizeMode="cover" />
              ) : (
                <FontAwesome name="user" size={44} color="#5b8c4d" />
              )}
            </View>

            <TouchableOpacity
              onPress={() => setShowAvatarModal(true)}
              className="absolute bottom-0 right-0 bg-[#5b8c4d] w-7 h-7 rounded-full items-center justify-center border-2 border-white shadow-sm"
            >
              <FontAwesome name="camera" size={12} color="#ffffff" />
            </TouchableOpacity>
          </View>

          {/* Action buttons for avatar */}
          <View className="flex-row items-center mt-3" style={{ gap: 8 }}>
            <TouchableOpacity
              onPress={() => setShowAvatarModal(true)}
              className="bg-[#eef5ea] border border-[#5b8c4d]/30 px-3 py-1.5 rounded-full flex-row items-center active:bg-[#e2edd9]"
            >
              <FontAwesome name="leaf" size={11} color="#5b8c4d" />
              <Text className="text-xs font-ibm text-[#5b8c4d] ml-1.5">เลือกโปรไฟล์ PlookPinto</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={pickAvatarFromGallery}
              className="bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-full flex-row items-center active:bg-slate-100"
            >
              <FontAwesome name="image" size={11} color="#64748b" />
              <Text className="text-xs font-ibm text-slate-600 ml-1.5">รูปจากอุปกรณ์</Text>
            </TouchableOpacity>
          </View>

          {/* User info & role badge */}
          <View className="flex-row items-center mt-3">
            <Text className="text-base font-ibm text-slate-800">@{username}</Text>
            <View className={`ml-2 px-2.5 py-0.5 rounded-full border ${roleDisplay.badgeBg}`}>
              <Text className={`text-[10px] font-ibm ${roleDisplay.badgeTextColor}`}>
                {roleDisplay.badgeText}
              </Text>
            </View>
          </View>
          <Text className="text-xs font-ibm text-slate-400 mt-0.5">ผู้ใช้งานระบบ PlookPinto</Text>
        </View>

        {isLoading ? (
          <View className="items-center py-16">
            <ActivityIndicator size="small" color="#5b8c4d" />
            <Text className="text-xs font-ibm text-slate-400 mt-2">กำลังโหลดข้อมูล...</Text>
          </View>
        ) : (
          <View className="p-4" style={{ gap: 14 }}>
            {/* ─── Section 2: Personal Profile Details ─── */}
            <View className="bg-white rounded-xl border border-slate-200 p-4">
              <View className="flex-row items-center mb-3 pb-2 border-b border-slate-100">
                <FontAwesome name="id-card-o" size={14} color="#5b8c4d" />
                <Text className="text-sm font-ibm text-slate-800 ml-2">ข้อมูลโปรไฟล์</Text>
              </View>

              {/* Username (Read only) */}
              <View className="mb-3">
                <Text className="text-xs font-ibm text-slate-500 mb-1">ชื่อบัญชีผู้ใช้ (Username)</Text>
                <View className="bg-slate-50 rounded-xl px-3 py-2.5 flex-row items-center border border-slate-200">
                  <FontAwesome name="user-o" size={13} color="#94a3b8" />
                  <Text className="text-xs font-ibm text-slate-600 ml-2 flex-1">@{username}</Text>
                  <FontAwesome name="lock" size={11} color="#94a3b8" />
                </View>
              </View>

              {/* First Name & Last Name */}
              <View className="flex-row mb-3" style={{ gap: 10 }}>
                <View className="flex-1">
                  <Text className="text-xs font-ibm text-slate-500 mb-1">ชื่อจริง</Text>
                  <TextInput
                    className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800"
                    placeholder="กรอกชื่อจริง"
                    placeholderTextColor="#94a3b8"
                    value={firstName}
                    onChangeText={setFirstName}
                  />
                </View>

                <View className="flex-1">
                  <Text className="text-xs font-ibm text-slate-500 mb-1">นามสกุล</Text>
                  <TextInput
                    className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800"
                    placeholder="กรอกนามสกุล"
                    placeholderTextColor="#94a3b8"
                    value={lastName}
                    onChangeText={setLastName}
                  />
                </View>
              </View>

              {/* Phone number */}
              <View className="mb-3">
                <Text className="text-xs font-ibm text-slate-500 mb-1">เบอร์โทรศัพท์ติดต่อ</Text>
                <View className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 flex-row items-center">
                  <FontAwesome name="phone" size={13} color="#5b8c4d" />
                  <TextInput
                    className="flex-1 text-xs font-ibm text-slate-800 ml-2 p-0"
                    placeholder="เช่น 0812345678"
                    placeholderTextColor="#94a3b8"
                    keyboardType="phone-pad"
                    value={phone}
                    onChangeText={setPhone}
                  />
                </View>
              </View>

              {/* Gender Radio Chips */}
              <View className="mb-3">
                <Text className="text-xs font-ibm text-slate-500 mb-1.5">เพศ</Text>
                <View className="flex-row" style={{ gap: 8 }}>
                  {GENDER_OPTIONS.map((opt) => {
                    const isSelected = gender === opt.value;
                    return (
                      <TouchableOpacity
                        key={opt.label}
                        onPress={() => setGender(opt.value)}
                        className={`px-3 py-1.5 rounded-full border ${
                          isSelected
                            ? 'bg-[#5b8c4d] border-[#5b8c4d]'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <Text
                          className={`text-xs font-ibm ${
                            isSelected ? 'text-white' : 'text-slate-600'
                          }`}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Birthdate */}
              <View className="mb-3">
                <Text className="text-xs font-ibm text-slate-500 mb-1">วัน/เดือน/ปีเกิด</Text>
                <View className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 flex-row items-center">
                  <FontAwesome name="calendar-o" size={13} color="#5b8c4d" />
                  <TextInput
                    className="flex-1 text-xs font-ibm text-slate-800 ml-2 p-0"
                    placeholder="เช่น 15/05/2543"
                    placeholderTextColor="#94a3b8"
                    value={birthDate}
                    onChangeText={setBirthDate}
                  />
                </View>
              </View>

              {/* Bio / About me */}
              <View>
                <Text className="text-xs font-ibm text-slate-500 mb-1">คำแนะนำตัว / เกี่ยวกับฉัน</Text>
                <TextInput
                  className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800"
                  placeholder="เขียนแนะนำตัวเองสั้นๆ ความสนใจเรื่องพืชผัก หรือร้านเกษตรของคุณ"
                  placeholderTextColor="#94a3b8"
                  multiline
                  numberOfLines={2}
                  style={{ textAlignVertical: 'top' }}
                  value={bio}
                  onChangeText={setBio}
                />
              </View>
            </View>

            {/* ─── Section 3: Email & Registration Channel ─── */}
            <View className="bg-white rounded-xl border border-slate-200 p-4">
              <View className="flex-row items-center mb-3 pb-2 border-b border-slate-100">
                <FontAwesome name="shield" size={14} color="#5b8c4d" />
                <Text className="text-sm font-ibm text-slate-800 ml-2">อีเมลและช่องทางสมัครสมาชิก</Text>
              </View>

              {/* Email */}
              <View className="mb-3">
                <Text className="text-xs font-ibm text-slate-500 mb-1">อีเมลของบัญชี (Email)</Text>
                <View className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 flex-row items-center">
                  <FontAwesome name="envelope-o" size={13} color="#5b8c4d" />
                  <TextInput
                    className="flex-1 text-xs font-ibm text-slate-800 ml-2 p-0"
                    placeholder="กรอกอีเมลของคุณ"
                    placeholderTextColor="#94a3b8"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    value={email}
                    onChangeText={setEmail}
                  />
                </View>
              </View>

              {/* Channel / Auth Provider */}
              <View className="mb-3">
                <Text className="text-xs font-ibm text-slate-500 mb-1">ช่องทางที่ใช้สมัครสมาชิก</Text>
                <View className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <View className="flex-row items-center justify-between mb-1.5">
                    <View className="flex-row items-center">
                      <FontAwesome name={providerDisplay.icon as any} size={15} color={providerDisplay.iconColor} />
                      <Text className="text-xs font-ibm text-slate-800 ml-2">{providerDisplay.title}</Text>
                    </View>
                    <View className={`px-2 py-0.5 rounded-full border ${providerDisplay.badgeBg}`}>
                      <Text className="text-[10px] font-ibm">{providerDisplay.badge}</Text>
                    </View>
                  </View>
                  <Text className="text-[11px] font-ibm text-slate-500 leading-4">
                    {providerDisplay.channelNote}
                  </Text>
                </View>
              </View>

              {/* Registration date */}
              <View className="bg-[#f9fbf8] border border-[#e2edd9] rounded-xl p-3 flex-row items-center justify-between">
                <View className="flex-row items-center">
                  <FontAwesome name="clock-o" size={13} color="#5b8c4d" />
                  <Text className="text-xs font-ibm text-slate-600 ml-2">เป็นสมาชิกตั้งแต่</Text>
                </View>
                <Text className="text-xs font-ibm text-[#5b8c4d]">{formatThaiDate(createdAt)}</Text>
              </View>
            </View>

            {/* ─── Section 4: Detailed Delivery Address ─── */}
            <View className="bg-white rounded-xl border border-slate-200 p-4">
              <View className="flex-row items-center justify-between mb-3 pb-2 border-b border-slate-100">
                <View className="flex-row items-center">
                  <FontAwesome name="map-marker" size={15} color="#5b8c4d" />
                  <Text className="text-sm font-ibm text-slate-800 ml-2">ข้อมูลที่อยู่สำหรับจัดส่งสินค้า</Text>
                </View>
                <Text className="text-[10px] font-ibm text-slate-400">ละเอียดเพื่อการขนส่ง</Text>
              </View>

              {/* House Number & Village */}
              <View className="flex-row mb-3" style={{ gap: 10 }}>
                <View className="flex-1">
                  <Text className="text-xs font-ibm text-slate-500 mb-1">บ้านเลขที่</Text>
                  <TextInput
                    className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800"
                    placeholder="เช่น 123/45"
                    placeholderTextColor="#94a3b8"
                    value={houseNumber}
                    onChangeText={setHouseNumber}
                  />
                </View>

                <View className="flex-1">
                  <Text className="text-xs font-ibm text-slate-500 mb-1">หมู่บ้าน / อาคาร / ชั้น</Text>
                  <TextInput
                    className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800"
                    placeholder="เช่น หมู่ 5 อาคาร A"
                    placeholderTextColor="#94a3b8"
                    value={village}
                    onChangeText={setVillage}
                  />
                </View>
              </View>

              {/* Soi & Road */}
              <View className="flex-row mb-3" style={{ gap: 10 }}>
                <View className="flex-1">
                  <Text className="text-xs font-ibm text-slate-500 mb-1">ซอย</Text>
                  <TextInput
                    className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800"
                    placeholder="เช่น สุขใจ 3 (ถ้ามี)"
                    placeholderTextColor="#94a3b8"
                    value={soi}
                    onChangeText={setSoi}
                  />
                </View>

                <View className="flex-1">
                  <Text className="text-xs font-ibm text-slate-500 mb-1">ถนน</Text>
                  <TextInput
                    className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800"
                    placeholder="เช่น เกษตร-นวมินทร์"
                    placeholderTextColor="#94a3b8"
                    value={road}
                    onChangeText={setRoad}
                  />
                </View>
              </View>

              {/* Sub-district & District */}
              <View className="flex-row mb-3" style={{ gap: 10 }}>
                <View className="flex-1">
                  <Text className="text-xs font-ibm text-slate-500 mb-1">ตำบล / แขวง</Text>
                  <TextInput
                    className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800"
                    placeholder="เช่น ลาดพร้าว"
                    placeholderTextColor="#94a3b8"
                    value={subDistrict}
                    onChangeText={setSubDistrict}
                  />
                </View>

                <View className="flex-1">
                  <Text className="text-xs font-ibm text-slate-500 mb-1">อำเภอ / เขต</Text>
                  <TextInput
                    className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800"
                    placeholder="เช่น ลาดพร้าว"
                    placeholderTextColor="#94a3b8"
                    value={district}
                    onChangeText={setDistrict}
                  />
                </View>
              </View>

              {/* Province & Postal Code */}
              <View className="flex-row mb-3" style={{ gap: 10 }}>
                <View className="flex-1">
                  <Text className="text-xs font-ibm text-slate-500 mb-1">จังหวัด</Text>
                  <TextInput
                    className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800"
                    placeholder="เช่น กรุงเทพมหานคร"
                    placeholderTextColor="#94a3b8"
                    value={province}
                    onChangeText={setProvince}
                  />
                </View>

                <View className="flex-1">
                  <Text className="text-xs font-ibm text-slate-500 mb-1">รหัสไปรษณีย์</Text>
                  <TextInput
                    className="bg-[#fcfdfa] border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800"
                    placeholder="เช่น 10230"
                    placeholderTextColor="#94a3b8"
                    keyboardType="number-pad"
                    maxLength={5}
                    value={postalCode}
                    onChangeText={setPostalCode}
                  />
                </View>
              </View>

              {/* Full Address Preview */}
              <View className="mt-2 bg-[#f8faf6] border border-[#dbe8d4] rounded-xl p-3">
                <View className="flex-row items-center mb-1">
                  <FontAwesome name="map-pin" size={12} color="#5b8c4d" />
                  <Text className="text-xs font-ibm text-[#5b8c4d] ml-1.5">ตัวอย่างที่อยู่จัดส่งที่แสดงบนใบเสร็จ/พัสดุ</Text>
                </View>
                <Text className="text-xs font-ibm text-slate-600 leading-5">
                  {formattedAddressPreview}
                </Text>
              </View>
            </View>

            {/* ─── Save Button ─── */}
            <TouchableOpacity
              onPress={handleUpdateProfile}
              disabled={isSaving}
              className="bg-[#5b8c4d] rounded-xl py-3.5 items-center justify-center active:bg-[#4a733e] shadow-sm mt-2"
            >
              {isSaving ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text className="text-sm font-ibm text-white tracking-wide">
                  บันทึกข้อมูลส่วนตัวและที่อยู่
                </Text>
              )}
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* ─── PlookPinto Avatar Picker Modal ─── */}
      <Modal
        visible={showAvatarModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAvatarModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-white rounded-t-3xl pt-5 pb-8 px-4 max-h-[80%]">
            {/* Modal header */}
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100">
              <View className="flex-row items-center">
                <FontAwesome name="leaf" size={16} color="#5b8c4d" />
                <Text className="text-base font-ibm text-slate-800 ml-2">เลือกโปรไฟล์ PlookPinto</Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowAvatarModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center"
              >
                <FontAwesome name="times" size={14} color="#64748b" />
              </TouchableOpacity>
            </View>

            {/* Category tabs */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="py-3 border-b border-slate-100"
              contentContainerStyle={{ gap: 8 }}
            >
              {['ทั้งหมด', 'มาสคอต', 'เกษตรกร', 'ผักและผลไม้', 'เพื่อนฟาร์ม'].map((cat) => {
                const isActive = avatarTab === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    onPress={() => setAvatarTab(cat)}
                    className={`px-3 py-1.5 rounded-full border ${
                      isActive ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <Text className={`text-xs font-ibm ${isActive ? 'text-white' : 'text-slate-600'}`}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Avatars Grid */}
            <ScrollView className="mt-3 max-h-80" showsVerticalScrollIndicator={false}>
              <View className="flex-row flex-wrap justify-between">
                {filteredAvatars.map((item) => {
                  const isCurrent = avatarUrl === item.url && !pickedAvatarUri;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      onPress={() => handleSelectPlookAvatar(item)}
                      className={`w-[31%] items-center p-2.5 mb-3 rounded-2xl border ${
                        isCurrent
                          ? 'bg-[#f4f9f0] border-[#5b8c4d]'
                          : 'bg-white border-slate-100 active:bg-slate-50'
                      }`}
                    >
                      <View className="w-16 h-16 rounded-full bg-slate-50 items-center justify-center overflow-hidden mb-1.5 border border-slate-100">
                        <Image source={{ uri: item.url }} className="w-full h-full" resizeMode="contain" />
                      </View>
                      <Text className="text-[11px] font-ibm text-slate-700 text-center" numberOfLines={1}>
                        {item.name}
                      </Text>
                      {isCurrent && (
                        <View className="mt-1 bg-[#5b8c4d] px-2 py-0.5 rounded-full">
                          <Text className="text-[9px] font-ibm text-white">ใช้อยู่</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            {/* Custom Gallery option */}
            <TouchableOpacity
              onPress={pickAvatarFromGallery}
              className="mt-3 py-3 border border-dashed border-slate-300 rounded-xl flex-row items-center justify-center active:bg-slate-50"
            >
              <FontAwesome name="folder-open-o" size={14} color="#64748b" />
              <Text className="text-xs font-ibm text-slate-600 ml-2">อัปโหลดรูปภาพอื่นจากอุปกรณ์</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
