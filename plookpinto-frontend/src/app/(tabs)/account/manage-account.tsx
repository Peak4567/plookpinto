import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Link, useFocusEffect, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { callRpc } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { supabase, uploadPublicFile } from '../../../lib/supabase';
import type { Profile } from '../../../types/api';

type Gender = 'male' | 'female' | 'other' | 'unspecified';
type Tab = 'profile' | 'address';

/** `get_my_profile()` also returns the optional profile fields (migration 20261020000000_profile_fields). */
type ProfileWithOptionalFields = Profile & {
  gender?: Gender | null;
  birth_date?: string | null;
  bio?: string | null;
};

const BIO_MAX = 500;

const GENDER_OPTIONS: { key: Gender; label: string }[] = [
  { key: 'male', label: 'ชาย' },
  { key: 'female', label: 'หญิง' },
  { key: 'other', label: 'อื่น ๆ' },
  { key: 'unspecified', label: 'ไม่ระบุ' },
];

/** "YYYY-MM-DD" -> "DD/MM/YYYY" (empty when missing). */
function formatBirthDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** Keeps only digits and inserts the slashes of DD/MM/YYYY while typing. */
function maskBirthDateInput(text: string): string {
  const d = text.replace(/\D/g, '').slice(0, 8);
  return d.slice(0, 2) + (d.length > 2 ? `/${d.slice(2, 4)}` : '') + (d.length > 4 ? `/${d.slice(4)}` : '');
}

type BirthDateResult = { ok: true; iso: string | null } | { ok: false; message: string };

/** "DD/MM/YYYY" (Buddhist years >= 2400 accepted) -> ISO date. Empty input = clear (iso null). */
function parseBirthDate(input: string): BirthDateResult {
  const s = input.trim();
  if (s === '') return { ok: true, iso: null };
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (!m) return { ok: false, message: 'กรุณากรอกวันเกิดเป็น วว/ดด/ปปปป เช่น 15/08/2000' };
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = Number(m[3]);
  if (year >= 2400) year -= 543;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return { ok: false, message: 'วันเกิดไม่ถูกต้อง กรุณาตรวจสอบวัน เดือน และปีอีกครั้ง' };
  }
  if (year < 1900) return { ok: false, message: 'ปีเกิดต้องไม่น้อยกว่า 1900' };
  const iso = `${String(year).padStart(4, '0')}-${m[2]}-${m[1]}`;
  const todayBangkok = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  if (iso > todayBangkok) return { ok: false, message: 'วันเกิดต้องไม่เป็นวันในอนาคต' };
  return { ok: true, iso };
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  maxLength,
  required,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'number-pad';
  maxLength?: number;
  required?: boolean;
}) {
  return (
    <View className="flex-1">
      <Text className="text-xs font-ibm-bold text-slate-500 mb-1">
        {label}
        {required ? ' *' : ''}
      </Text>
      <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2">
        <TextInput
          className="text-slate-800 font-ibm-bold text-sm p-0"
          placeholder={placeholder}
          placeholderTextColor="#a0aec0"
          value={value}
          onChangeText={onChangeText}
          keyboardType={keyboardType}
          maxLength={maxLength}
          accessibilityLabel={label}
        />
      </View>
    </View>
  );
}

function getRoleDisplay(level: string) {
  if (level === 'admin') {
    return { badgeText: 'แอดมิน', badgeBg: 'bg-amber-100 border-amber-300', badgeTextColor: 'text-amber-700' };
  }
  if (level === 'staff') {
    return { badgeText: 'ทีมงาน', badgeBg: 'bg-blue-100 border-blue-300', badgeTextColor: 'text-blue-700' };
  }
  if (level === 'user') {
    return { badgeText: 'ผู้ใช้ทั่วไป', badgeBg: 'bg-green-100 border-green-300', badgeTextColor: 'text-[#5b8c4d]' };
  }
  return { badgeText: 'ไม่ระบุ', badgeBg: 'bg-slate-100 border-slate-300', badgeTextColor: 'text-slate-500' };
}

export default function ManageAccountScreen() {
  const router = useRouter();
  const { ready, profile: baseProfile } = useRequireAuth();
  const { refreshProfile } = useAuth();
  const profile = baseProfile as ProfileWithOptionalFields | null;

  const [activeTab, setActiveTab] = useState<Tab>('profile');

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [pickedAvatarUri, setPickedAvatarUri] = useState<string | null>(null);
  const [gender, setGender] = useState<Gender>('unspecified');
  const [birthDate, setBirthDate] = useState('');
  const [bio, setBio] = useState('');

  const [houseNumber, setHouseNumber] = useState('');
  const [village, setVillage] = useState('');
  const [soi, setSoi] = useState('');
  const [road, setRoad] = useState('');
  const [subDistrict, setSubDistrict] = useState('');
  const [district, setDistrict] = useState('');
  const [province, setProvince] = useState('');
  const [postalCode, setPostalCode] = useState('');

  const [isSaving, setIsSaving] = useState(false);

  const username = profile?.username ?? 'กำลังโหลด...';
  const email = profile?.email ?? '';
  const phone = profile?.phone ?? '';

  // Hydrate the form once per user so a focus-time refresh never overwrites unsaved edits.
  const hydratedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!profile || hydratedFor.current === profile.id) return;
    hydratedFor.current = profile.id;
    setFirstName(profile.first_name || '');
    setLastName(profile.last_name || '');
    setAvatarUrl(profile.avatar_url || '');
    setGender(profile.gender ?? 'unspecified');
    setBirthDate(formatBirthDate(profile.birth_date));
    setBio(profile.bio ?? '');
    const a = profile.address;
    setHouseNumber(a?.house_number || '');
    setVillage(a?.village || '');
    setSoi(a?.soi || '');
    setRoad(a?.road || '');
    setSubDistrict(a?.sub_district || '');
    setDistrict(a?.district || '');
    setProvince(a?.province || '');
    setPostalCode(a?.postal_code || '');
  }, [profile]);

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

  const handleSave = async () => {
    if (!profile) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    if (!firstName.trim() || !lastName.trim()) {
      setActiveTab('profile');
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อและนามสกุลด้วยครับ');
      return;
    }

    const birth = parseBirthDate(birthDate);
    if (!birth.ok) {
      setActiveTab('profile');
      Alert.alert('แจ้งเตือน', birth.message);
      return;
    }

    const trimmedPostal = postalCode.trim();
    const hasAddress = [houseNumber, village, soi, road, subDistrict, district, province, trimmedPostal].some(
      (v) => v.trim() !== ''
    );
    if (hasAddress && (!houseNumber.trim() || !subDistrict.trim() || !district.trim() || !province.trim())) {
      setActiveTab('address');
      Alert.alert('แจ้งเตือน', 'กรุณากรอกบ้านเลขที่ ตำบล/แขวง อำเภอ/เขต และจังหวัดให้ครบ');
      return;
    }
    if (trimmedPostal && !/^\d{5}$/.test(trimmedPostal)) {
      setActiveTab('address');
      Alert.alert('แจ้งเตือน', 'รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก');
      return;
    }

    setIsSaving(true);
    try {
      // Optional fields are not directly writable by clients; the RPC validates and saves them for the caller.
      await callRpc('update_my_profile_fields', {
        p_gender: gender === 'unspecified' ? null : gender,
        p_birth_date: birth.iso,
        p_bio: bio.trim() || null,
      });

      let newAvatarUrl = avatarUrl;
      if (pickedAvatarUri) {
        const uploaded = await uploadPublicFile(pickedAvatarUri, 'public-media', 'avatars', 'image/jpeg');
        newAvatarUrl = uploaded.publicUrl;
      }

      // RLS: own row only; email/username/level are not updatable from the client (K Q5).
      // Phone is changed only through /account/change-phone (step-up OTP).
      const { data: updated, error } = await supabase
        .from('users')
        .update({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          avatar_url: newAvatarUrl || null,
          house_number: houseNumber.trim() || null,
          village: village.trim() || null,
          soi: soi.trim() || null,
          road: road.trim() || null,
          sub_district: subDistrict.trim() || null,
          district: district.trim() || null,
          province: province.trim() || null,
          postal_code: trimmedPostal || null,
        })
        .eq('id', profile.id)
        .select('id')
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!updated) throw new Error('ไม่พบบัญชีผู้ใช้ ไม่สามารถบันทึกข้อมูลได้');

      setAvatarUrl(newAvatarUrl);
      setPickedAvatarUri(null);
      await refreshProfile();
      Alert.alert('สำเร็จ', 'บันทึกข้อมูลบัญชีเรียบร้อยแล้วครับ');
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const roleDisplay = getRoleDisplay(profile?.level ?? '');
  const displayAvatarUri = pickedAvatarUri || avatarUrl;
  const displayName = `${firstName} ${lastName}`.trim() || username;

  const addressPreview = [
    houseNumber.trim(),
    village.trim(),
    soi.trim() ? `ซอย ${soi.trim()}` : '',
    road.trim() ? `ถนน ${road.trim()}` : '',
    subDistrict.trim() ? `ต.${subDistrict.trim()}` : '',
    district.trim() ? `อ.${district.trim()}` : '',
    province.trim() ? `จ.${province.trim()}` : '',
    postalCode.trim(),
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity
          onPress={() => router.back()}
          className="flex-row items-center"
          accessibilityRole="button"
          accessibilityLabel="ย้อนกลับ"
        >
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">ย้อนกลับ</Text>
        </TouchableOpacity>

        <View className="absolute left-0 right-0 top-14 items-center -z-10">
          <Text className="text-lg font-ibm-bold text-slate-800">จัดการบัญชี</Text>
        </View>
      </View>

      {!ready ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: 60 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View className="bg-white mx-4 mt-4 rounded-2xl p-4 border border-slate-200 flex-row items-center">
            <TouchableOpacity
              onPress={pickAvatar}
              className="w-20 h-20 bg-[#e2edd9] rounded-full items-center justify-center border-2 border-white relative overflow-hidden"
              accessibilityRole="button"
              accessibilityLabel="เปลี่ยนรูปโปรไฟล์"
            >
              {displayAvatarUri ? (
                <Image source={{ uri: displayAvatarUri }} className="w-full h-full" resizeMode="cover" />
              ) : (
                <FontAwesome name="user" size={36} color="#5b8c4d" />
              )}
              <View className="absolute bottom-0 right-0 bg-[#5b8c4d] w-6 h-6 rounded-full items-center justify-center">
                <FontAwesome name="camera" size={10} color="white" />
              </View>
            </TouchableOpacity>

            <View className="ml-4 flex-1">
              <Text className="text-base font-ibm-bold text-slate-800" numberOfLines={1}>
                {displayName}
              </Text>
              <Text className="text-xs font-ibm text-slate-400 mt-0.5" numberOfLines={1}>
                @{username}
              </Text>
              <View className={`mt-2 self-start px-2.5 py-0.5 rounded-full border ${roleDisplay.badgeBg}`}>
                <Text className={`text-[10px] font-ibm-bold ${roleDisplay.badgeTextColor}`}>{roleDisplay.badgeText}</Text>
              </View>
              <Text className="text-[11px] font-ibm text-[#5b8c4d] mt-2">แตะที่รูปเพื่อเปลี่ยนรูปโปรไฟล์</Text>
            </View>
          </View>

          <View className="flex-row mx-4 mt-4 bg-slate-200/60 p-1 rounded-2xl">
            {(
              [
                { key: 'profile', label: 'ข้อมูลส่วนตัว', icon: 'user' },
                { key: 'address', label: 'ที่อยู่จัดส่ง', icon: 'map-marker' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  onPress={() => setActiveTab(tab.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={tab.label}
                  className={`flex-1 py-2.5 rounded-xl items-center flex-row justify-center ${active ? 'bg-white' : ''}`}
                >
                  <FontAwesome name={tab.icon} size={14} color={active ? '#5b8c4d' : '#64748b'} />
                  <Text className={`text-xs ml-1.5 ${active ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'}`}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {activeTab === 'profile' ? (
            <>
              <View className="mx-4 mt-4 bg-white rounded-2xl border border-slate-200 p-4">
                <Text className="text-sm font-ibm-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">
                  ข้อมูลส่วนตัว
                </Text>

                <View className="flex-row mb-4" style={{ columnGap: 12 }}>
                  <Field label="ชื่อ" value={firstName} onChangeText={setFirstName} placeholder="ชื่อจริง" />
                  <Field label="นามสกุล" value={lastName} onChangeText={setLastName} placeholder="นามสกุล" />
                </View>

                <View className="mb-4">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">อีเมล</Text>
                  <View className="bg-slate-100 rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-2.5">
                    <FontAwesome name="envelope-o" size={15} color="#5b8c4d" />
                    <Text className="flex-1 text-slate-600 font-ibm-bold text-sm ml-2.5" numberOfLines={1}>
                      {email || 'ยังไม่ได้ระบุอีเมล'}
                    </Text>
                  </View>
                  <Link href="/account/change-email" asChild>
                    <TouchableOpacity className="mt-2 self-start" accessibilityRole="link" accessibilityLabel="เปลี่ยนอีเมล">
                      <Text className="text-xs font-ibm-bold text-[#5b8c4d]">เปลี่ยนอีเมล</Text>
                    </TouchableOpacity>
                  </Link>
                </View>

                <View className="mb-4">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">เบอร์โทรศัพท์</Text>
                  <View className="bg-slate-100 rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-2.5">
                    <FontAwesome name="phone" size={16} color="#5b8c4d" />
                    <Text className="flex-1 text-slate-600 font-ibm-bold text-sm ml-2.5" numberOfLines={1}>
                      {phone || 'ยังไม่ได้ระบุเบอร์โทรศัพท์'}
                    </Text>
                  </View>
                  <Link href={'/account/change-phone' as Href} asChild>
                    <TouchableOpacity className="mt-2 self-start" accessibilityRole="link" accessibilityLabel="เปลี่ยนเบอร์โทรศัพท์">
                      <Text className="text-xs font-ibm-bold text-[#5b8c4d]">เปลี่ยนเบอร์โทรศัพท์</Text>
                    </TouchableOpacity>
                  </Link>
                </View>
              </View>

              <View className="mx-4 mt-4 bg-white rounded-2xl border border-slate-200 p-4">
                <Text className="text-sm font-ibm-bold text-slate-800 mb-1 border-b border-slate-100 pb-2">
                  ข้อมูลเพิ่มเติม (ไม่บังคับ)
                </Text>
                <Text className="text-[11px] font-ibm text-slate-400 mb-4 mt-2 leading-4">
                  แสดงเฉพาะในบัญชีของคุณ ไม่แสดงให้ผู้ใช้อื่นหรือผู้ขายเห็น
                </Text>

                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">เพศ</Text>
                <View className="flex-row bg-[#f5f6f4] rounded-xl border border-slate-200 p-1 mb-4">
                  {GENDER_OPTIONS.map((g) => {
                    const selected = gender === g.key;
                    return (
                      <TouchableOpacity
                        key={g.key}
                        onPress={() => setGender(g.key)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`เพศ ${g.label}`}
                        className={`flex-1 py-2 rounded-lg items-center ${selected ? 'bg-white' : ''}`}
                      >
                        <Text className={`text-xs ${selected ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-500'}`}>
                          {g.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View className="mb-4">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">วันเกิด (วว/ดด/ปปปป)</Text>
                  <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2">
                    <TextInput
                      className="text-slate-800 font-ibm-bold text-sm p-0"
                      placeholder="เช่น 15/08/2000"
                      placeholderTextColor="#a0aec0"
                      value={birthDate}
                      onChangeText={(t) => setBirthDate(maskBirthDateInput(t))}
                      keyboardType="number-pad"
                      maxLength={10}
                      accessibilityLabel="วันเกิด"
                    />
                  </View>
                </View>

                <View>
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">แนะนำตัว</Text>
                  <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2">
                    <TextInput
                      className="text-slate-800 font-ibm text-sm p-0 min-h-[56px]"
                      placeholder="เช่น เกษตรกรมือใหม่ ชื่นชอบผักออร์แกนิก"
                      placeholderTextColor="#a0aec0"
                      value={bio}
                      onChangeText={setBio}
                      multiline
                      maxLength={BIO_MAX}
                      textAlignVertical="top"
                      accessibilityLabel="แนะนำตัว"
                    />
                  </View>
                  <Text className="text-[10px] font-ibm text-slate-400 mt-1 text-right">
                    {bio.length}/{BIO_MAX}
                  </Text>
                </View>
              </View>
            </>
          ) : (
            <View className="mx-4 mt-4 bg-white rounded-2xl border border-slate-200 p-4">
              <Text className="text-sm font-ibm-bold text-slate-800 mb-3 border-b border-slate-100 pb-2">
                ที่อยู่จัดส่งสินค้า
              </Text>

              <View className="bg-[#eef5e8] border border-[#d5e6c9] rounded-xl p-3 mb-4">
                <View className="flex-row items-center mb-1">
                  <FontAwesome name="home" size={13} color="#5b8c4d" />
                  <Text className="text-xs font-ibm-bold text-slate-700 ml-1.5">ตัวอย่างที่อยู่จัดส่ง</Text>
                </View>
                {addressPreview ? (
                  <Text className="text-xs font-ibm text-slate-700 leading-5">{addressPreview}</Text>
                ) : (
                  <Text className="text-xs font-ibm text-slate-400">ยังไม่ได้กรอกที่อยู่จัดส่ง</Text>
                )}
                {phone ? <Text className="text-[11px] font-ibm-bold text-[#5b8c4d] mt-1">เบอร์ติดต่อ: {phone}</Text> : null}
              </View>

              <View className="flex-row mb-3" style={{ columnGap: 12 }}>
                <Field label="บ้านเลขที่" value={houseNumber} onChangeText={setHouseNumber} placeholder="เช่น 123/4" required />
                <Field label="หมู่บ้าน / หมู่ที่" value={village} onChangeText={setVillage} placeholder="เช่น หมู่ 5" />
              </View>
              <View className="flex-row mb-3" style={{ columnGap: 12 }}>
                <Field label="ซอย" value={soi} onChangeText={setSoi} placeholder="ถ้ามี" />
                <Field label="ถนน" value={road} onChangeText={setRoad} placeholder="ถ้ามี" />
              </View>
              <View className="flex-row mb-3" style={{ columnGap: 12 }}>
                <Field label="ตำบล / แขวง" value={subDistrict} onChangeText={setSubDistrict} placeholder="กรอกตำบล" required />
                <Field label="อำเภอ / เขต" value={district} onChangeText={setDistrict} placeholder="กรอกอำเภอ" required />
              </View>
              <View className="flex-row" style={{ columnGap: 12 }}>
                <Field label="จังหวัด" value={province} onChangeText={setProvince} placeholder="กรอกจังหวัด" required />
                <Field
                  label="รหัสไปรษณีย์"
                  value={postalCode}
                  onChangeText={setPostalCode}
                  placeholder="เช่น 11000"
                  keyboardType="number-pad"
                  maxLength={5}
                />
              </View>
            </View>
          )}

          <View className="mx-4 mt-6">
            <TouchableOpacity
              onPress={handleSave}
              disabled={isSaving}
              accessibilityRole="button"
              accessibilityLabel="บันทึกการเปลี่ยนแปลง"
              className={`rounded-xl py-3 items-center justify-center ${isSaving ? 'bg-slate-300' : 'bg-[#6b9649] active:bg-[#587d3c]'}`}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text className="text-base font-ibm-bold text-white tracking-wide">บันทึกการเปลี่ยนแปลง</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}
    </View>
  );
}
