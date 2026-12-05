import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Link, useFocusEffect, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { updateMyProfileFields } from '../../../lib/api/profile';
import { toThaiMessage } from '../../../lib/errors';
import { supabase, uploadPublicFile } from '../../../lib/supabase';
import type { ProfileGender } from '../../../types/api';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
type Gender = ProfileGender;
type Tab = 'profile' | 'address';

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
      <Text className="text-small font-kanit-medium text-ink-3 mb-1">
        {label}
        {required ? ' *' : ''}
      </Text>
      <View className="bg-page rounded-card border border-line px-3 py-2">
        <TextInput
          className="text-ink font-kanit-medium text-body p-0"
          placeholder={placeholder}
          placeholderTextColor={colors.ink4}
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
    return { badgeText: 'แอดมิน', badgeBg: 'bg-warn-soft border-amber-300', badgeTextColor: 'text-warn' };
  }
  if (level === 'staff') {
    return { badgeText: 'ทีมงาน', badgeBg: 'bg-info-soft border-blue-300', badgeTextColor: 'text-info' };
  }
  if (level === 'user') {
    return { badgeText: 'ผู้ใช้ทั่วไป', badgeBg: 'bg-brand-soft border-green-300', badgeTextColor: 'text-brand' };
  }
  return { badgeText: 'ไม่ระบุ', badgeBg: 'bg-page border-line', badgeTextColor: 'text-ink-3' };
}

export default function ManageAccountScreen() {
  const { ready, profile: baseProfile } = useRequireAuth();
  const { refreshProfile } = useAuth();
  const profile = baseProfile;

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
      await updateMyProfileFields({
        gender: gender === 'unspecified' ? null : gender,
        birthDate: birth.iso,
        bio: bio.trim() || null,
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
    <View className="flex-1 bg-page">
      <ScreenHeader title={'จัดการบัญชี'}/>

      {!ready ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 60 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View className="bg-white mx-4 mt-4 rounded-sheet p-4 border border-line flex-row items-center">
            <TouchableOpacity
              onPress={pickAvatar}
              className="w-20 h-20 bg-brand-soft rounded-full items-center justify-center border-2 border-white relative overflow-hidden"
              accessibilityRole="button"
              accessibilityLabel="เปลี่ยนรูปโปรไฟล์"
            >
              {displayAvatarUri ? (
                <Image source={{ uri: displayAvatarUri }} className="w-full h-full" resizeMode="cover" />
              ) : (
                <Ionicons name="person-outline" size={36} color={colors.brand} />
              )}
              <View className="absolute bottom-0 right-0 bg-brand w-6 h-6 rounded-full items-center justify-center">
                <Ionicons name="camera-outline" size={10} color="white" />
              </View>
            </TouchableOpacity>

            <View className="ml-4 flex-1">
              <Text className="text-title font-kanit-medium text-ink" numberOfLines={1}>
                {displayName}
              </Text>
              <Text className="text-small font-kanit text-ink-3 mt-0.5" numberOfLines={1}>
                @{username}
              </Text>
              <View className={`mt-2 self-start px-2.5 py-0.5 rounded-full border ${roleDisplay.badgeBg}`}>
                <Text className={`text-caption font-kanit-medium ${roleDisplay.badgeTextColor}`}>{roleDisplay.badgeText}</Text>
              </View>
              <Text className="text-caption font-kanit text-brand mt-2">แตะที่รูปเพื่อเปลี่ยนรูปโปรไฟล์</Text>
            </View>
          </View>

          <View className="flex-row mx-4 mt-4 bg-slate-200/60 p-1 rounded-sheet">
            {(
              [
                { key: 'profile', label: 'ข้อมูลส่วนตัว', icon: 'person-outline' },
                { key: 'address', label: 'ที่อยู่จัดส่ง', icon: 'location-outline' },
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
                  className={`flex-1 py-2.5 rounded-card items-center flex-row justify-center ${active ? 'bg-white' : ''}`}
                >
                  <Ionicons name={tab.icon} size={14} color={active ? colors.brand : colors.ink3} />
                  <Text className={`text-small ml-1.5 ${active ? 'font-kanit-medium text-brand' : 'font-kanit text-ink-2'}`}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {activeTab === 'profile' ? (
            <>
              <View className="mx-4 mt-4 bg-white rounded-sheet border border-line p-4">
                <Text className="text-body font-kanit-medium text-ink mb-4 border-b border-line pb-2">
                  ข้อมูลส่วนตัว
                </Text>

                <View className="flex-row mb-4" style={{ columnGap: 12 }}>
                  <Field label="ชื่อ" value={firstName} onChangeText={setFirstName} placeholder="ชื่อจริง" />
                  <Field label="นามสกุล" value={lastName} onChangeText={setLastName} placeholder="นามสกุล" />
                </View>

                <View className="mb-4">
                  <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">อีเมล</Text>
                  <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden px-3 py-2.5">
                    <Ionicons name="mail-outline" size={15} color={colors.brand} />
                    <Text className="flex-1 text-ink-2 font-kanit-medium text-body ml-2.5" numberOfLines={1}>
                      {email || 'ยังไม่ได้ระบุอีเมล'}
                    </Text>
                  </View>
                  <Link href="/account/change-email" asChild>
                    <TouchableOpacity className="mt-2 self-start" accessibilityRole="link" accessibilityLabel="เปลี่ยนอีเมล">
                      <Text className="text-small font-kanit-medium text-brand">เปลี่ยนอีเมล</Text>
                    </TouchableOpacity>
                  </Link>
                </View>

                <View className="mb-4">
                  <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">เบอร์โทรศัพท์</Text>
                  <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden px-3 py-2.5">
                    <Ionicons name="call-outline" size={16} color={colors.brand} />
                    <Text className="flex-1 text-ink-2 font-kanit-medium text-body ml-2.5" numberOfLines={1}>
                      {phone || 'ยังไม่ได้ระบุเบอร์โทรศัพท์'}
                    </Text>
                  </View>
                  <Link href={'/account/change-phone' as Href} asChild>
                    <TouchableOpacity className="mt-2 self-start" accessibilityRole="link" accessibilityLabel="เปลี่ยนเบอร์โทรศัพท์">
                      <Text className="text-small font-kanit-medium text-brand">เปลี่ยนเบอร์โทรศัพท์</Text>
                    </TouchableOpacity>
                  </Link>
                </View>
              </View>

              <View className="mx-4 mt-4 bg-white rounded-sheet border border-line p-4">
                <Text className="text-body font-kanit-medium text-ink mb-1 border-b border-line pb-2">
                  ข้อมูลเพิ่มเติม (ไม่บังคับ)
                </Text>
                <Text className="text-caption font-kanit text-ink-3 mb-4 mt-2 leading-4">
                  แสดงเฉพาะในบัญชีของคุณ ไม่แสดงให้ผู้ใช้อื่นหรือผู้ขายเห็น
                </Text>

                <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">เพศ</Text>
                <View className="flex-row bg-page rounded-card border border-line p-1 mb-4">
                  {GENDER_OPTIONS.map((g) => {
                    const selected = gender === g.key;
                    return (
                      <TouchableOpacity
                        key={g.key}
                        onPress={() => setGender(g.key)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`เพศ ${g.label}`}
                        className={`flex-1 py-2 rounded-card items-center ${selected ? 'bg-white' : ''}`}
                      >
                        <Text className={`text-small ${selected ? 'font-kanit-medium text-brand' : 'font-kanit text-ink-3'}`}>
                          {g.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View className="mb-4">
                  <Text className="text-small font-kanit-medium text-ink-3 mb-1">วันเกิด (วว/ดด/ปปปป)</Text>
                  <View className="bg-page rounded-card border border-line px-3 py-2">
                    <TextInput
                      className="text-ink font-kanit-medium text-body p-0"
                      placeholder="เช่น 15/08/2000"
                      placeholderTextColor={colors.ink4}
                      value={birthDate}
                      onChangeText={(t) => setBirthDate(maskBirthDateInput(t))}
                      keyboardType="number-pad"
                      maxLength={10}
                      accessibilityLabel="วันเกิด"
                    />
                  </View>
                </View>

                <View>
                  <Text className="text-small font-kanit-medium text-ink-3 mb-1">แนะนำตัว</Text>
                  <View className="bg-page rounded-card border border-line px-3 py-2">
                    <TextInput
                      className="text-ink font-kanit text-body p-0 min-h-[56px]"
                      placeholder="เช่น เกษตรกรมือใหม่ ชื่นชอบผักออร์แกนิก"
                      placeholderTextColor={colors.ink4}
                      value={bio}
                      onChangeText={setBio}
                      multiline
                      maxLength={BIO_MAX}
                      textAlignVertical="top"
                      accessibilityLabel="แนะนำตัว"
                    />
                  </View>
                  <Text className="text-caption font-kanit text-ink-3 mt-1 text-right">
                    {bio.length}/{BIO_MAX}
                  </Text>
                </View>
              </View>
            </>
          ) : (
            <View className="mx-4 mt-4 bg-white rounded-sheet border border-line p-4">
              <Text className="text-body font-kanit-medium text-ink mb-3 border-b border-line pb-2">
                ที่อยู่จัดส่งสินค้า
              </Text>

              <View className="bg-brand-soft border border-brand-line rounded-card p-3 mb-4">
                <View className="flex-row items-center mb-1">
                  <Ionicons name="home-outline" size={13} color={colors.brand} />
                  <Text className="text-small font-kanit-medium text-ink-2 ml-1.5">ตัวอย่างที่อยู่จัดส่ง</Text>
                </View>
                {addressPreview ? (
                  <Text className="text-small font-kanit text-ink-2 leading-5">{addressPreview}</Text>
                ) : (
                  <Text className="text-small font-kanit text-ink-3">ยังไม่ได้กรอกที่อยู่จัดส่ง</Text>
                )}
                {phone ? <Text className="text-caption font-kanit-medium text-brand mt-1">เบอร์ติดต่อ: {phone}</Text> : null}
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
              className={`rounded-card py-3 items-center justify-center ${isSaving ? 'bg-slate-300' : 'bg-brand active:bg-brand'}`}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color={colors.card} />
              ) : (
                <Text className="text-title font-kanit-medium text-white tracking-wide">บันทึกการเปลี่ยนแปลง</Text>
              )}
            </TouchableOpacity>
          </View>
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
