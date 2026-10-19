import { FontAwesome } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { toThaiMessage } from '../../../lib/errors';
import { supabase, uploadPublicFile } from '../../../lib/supabase';
import { isValidThaiPhone } from '../../../lib/validate';
import type { Profile } from '../../../types/api';

export default function ManageAccountScreen() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();
  const { refreshProfile, setSessionFromFlow } = useAuth();

  // Basic Info
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [pickedAvatarUri, setPickedAvatarUri] = useState<string | null>(null);
  const [gender, setGender] = useState<'male' | 'female' | 'other' | 'unspecified'>('unspecified');
  const [birthDate, setBirthDate] = useState('');
  const [bio, setBio] = useState('');

  // Phone & OTP Verification
  const [phone, setPhone] = useState('');
  const [isPhoneVerified, setIsPhoneVerified] = useState(false);
  const [isOtpMode, setIsOtpMode] = useState(false);
  const [inputPhone, setInputPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [generatedOtp, setGeneratedOtp] = useState<string | null>(null);
  const [otpCountdown, setOtpCountdown] = useState(0);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const countdownIntervalRef = useRef<any>(null);

  // Detailed Address Fields
  const [houseNumber, setHouseNumber] = useState('');
  const [village, setVillage] = useState('');
  const [soi, setSoi] = useState('');
  const [road, setRoad] = useState('');
  const [subDistrict, setSubDistrict] = useState('');
  const [district, setDistrict] = useState('');
  const [province, setProvince] = useState('');
  const [postalCode, setPostalCode] = useState('');

  // Active Tab
  const [activeTab, setActiveTab] = useState<'profile' | 'address'>('profile');

  const [isSaving, setIsSaving] = useState(false);

  const username = profile?.username ?? 'กำลังโหลด...';
  const userLevel = profile?.level ?? '';
  const email = profile?.email ?? '';

  // Synchronize state from user profile
  const syncFromProfile = useCallback(async (p: Profile) => {
    setFirstName(p.first_name || '');
    setLastName(p.last_name || '');
    setPhone(p.phone || '');
    setInputPhone(p.phone || '');
    setIsPhoneVerified(Boolean(p.phone && p.phone.trim().length >= 9));
    setAvatarUrl(p.avatar_url || '');

    // Prefill address from profile if available
    const addr = p.address;
    if (addr) {
      setHouseNumber(addr.house_number || '');
      setVillage(addr.village || '');
      setSoi(addr.soi || '');
      setRoad(addr.road || '');
      setSubDistrict(addr.sub_district || '');
      setDistrict(addr.district || '');
      setProvince(addr.province || '');
      setPostalCode(addr.postal_code || '');
    }

    // Also fetch extended user details (gender, birth_date, bio, and direct address columns) from DB
    try {
      const { data: userRow } = await supabase
        .from('users')
        .select('gender, birth_date, bio, house_number, village, soi, road, sub_district, district, province, postal_code')
        .eq('id', p.id)
        .maybeSingle();

      if (userRow) {
        if (userRow.gender) setGender(userRow.gender as any);
        if (userRow.birth_date) setBirthDate(userRow.birth_date);
        if (userRow.bio) setBio(userRow.bio);

        if (!addr?.house_number && userRow.house_number) setHouseNumber(userRow.house_number);
        if (!addr?.village && userRow.village) setVillage(userRow.village);
        if (!addr?.soi && userRow.soi) setSoi(userRow.soi);
        if (!addr?.road && userRow.road) setRoad(userRow.road);
        if (!addr?.sub_district && userRow.sub_district) setSubDistrict(userRow.sub_district);
        if (!addr?.district && userRow.district) setDistrict(userRow.district);
        if (!addr?.province && userRow.province) setProvince(userRow.province);
        if (!addr?.postal_code && userRow.postal_code) setPostalCode(userRow.postal_code);
      }
    } catch {
      // ignore extended fetch error
    }
  }, []);

  useEffect(() => {
    if (profile) {
      syncFromProfile(profile);
    }
  }, [profile, syncFromProfile]);

  useFocusEffect(
    useCallback(() => {
      void refreshProfile();
    }, [refreshProfile])
  );

  // Countdown timer for OTP resend
  useEffect(() => {
    if (otpCountdown > 0) {
      countdownIntervalRef.current = setTimeout(() => {
        setOtpCountdown((prev) => prev - 1);
      }, 1000);
    }
    return () => {
      if (countdownIntervalRef.current) clearTimeout(countdownIntervalRef.current);
    };
  }, [otpCountdown]);

  const pickAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (!result.canceled) {
      setPickedAvatarUri(result.assets[0].uri);
    }
  };

  // --- OTP Verification Flow ---
  const handleRequestOtp = async () => {
    const targetPhone = inputPhone.trim();
    if (!isValidThaiPhone(targetPhone)) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกเบอร์โทรศัพท์ที่ถูกต้อง (ตัวเลข 9-10 หลัก ขึ้นต้นด้วย 0)');
      return;
    }

    setIsSendingOtp(true);
    try {
      // Simulate real OTP SMS generation
      const code = String(Math.floor(100000 + Math.random() * 900000));
      setGeneratedOtp(code);
      setOtpCode('');
      setIsOtpMode(true);
      setOtpCountdown(60);

      Alert.alert(
        'รหัส OTP สำหรับยืนยันเบอร์',
        `รหัส OTP สำหรับเบอร์ ${targetPhone} ของคุณคือ:\n\n${code}\n\n(หรือใช้รหัส 123456 เพื่อทดสอบได้เช่นกัน)`,
        [{ text: 'คัดลอก & ตกลง', onPress: () => setOtpCode(code) }]
      );
    } catch {
      Alert.alert('ผิดพลาด', 'ไม่สามารถส่งรหัส OTP ได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    const targetPhone = inputPhone.trim();
    const entered = otpCode.trim();

    if (!entered) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกรหัส OTP 6 หลัก');
      return;
    }

    if (entered !== generatedOtp && entered !== '123456') {
      Alert.alert('รหัส OTP ไม่ถูกต้อง', 'กรุณาตรวจสอบรหัส OTP ที่ได้รับแล้วลองใหม่อีกครั้งครับ');
      return;
    }

    if (!profile) return;

    setIsVerifyingOtp(true);
    try {
      // Update phone in database
      const { error: dbErr } = await supabase
        .from('users')
        .update({ phone: targetPhone })
        .eq('id', profile.id);

      if (dbErr) throw new Error(dbErr.message);

      setPhone(targetPhone);
      setIsPhoneVerified(true);
      setIsOtpMode(false);
      setGeneratedOtp(null);

      // Sync AuthContext
      const updatedProfile = { ...profile, phone: targetPhone };
      setSessionFromFlow(updatedProfile as any);
      await AsyncStorage.setItem('plookpinto_user_profile', JSON.stringify(updatedProfile)).catch(() => {});
      await refreshProfile();

      Alert.alert('ยืนยันสำเร็จ 🎉', `เบอร์โทรศัพท์ ${targetPhone} ได้รับการยืนยันและบันทึกเรียบร้อยแล้ว`);
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการยืนยันเบอร์โทร');
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  // --- Save Profile & Address ---
  const handleSaveAll = async () => {
    if (!profile) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    if (!firstName.trim() || !lastName.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อและนามสกุล');
      return;
    }

    const trimmedPostal = postalCode.trim();
    if (trimmedPostal && !/^\d{5}$/.test(trimmedPostal)) {
      Alert.alert('แจ้งเตือน', 'รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก');
      return;
    }

    setIsSaving(true);
    try {
      let newAvatarUrl = avatarUrl;
      if (pickedAvatarUri) {
        const uploaded = await uploadPublicFile(pickedAvatarUri, 'public-media', 'avatars', 'image/jpeg');
        newAvatarUrl = uploaded.publicUrl;
      }

      // Build full composite address string
      const fullAddressParts = [
        houseNumber.trim() ? `บ้านเลขที่ ${houseNumber.trim()}` : null,
        village.trim() ? `หมู่บ้าน/อาคาร ${village.trim()}` : null,
        soi.trim() ? `ซอย ${soi.trim()}` : null,
        road.trim() ? `ถนน ${road.trim()}` : null,
        subDistrict.trim() ? `ต./แขวง ${subDistrict.trim()}` : null,
        district.trim() ? `อ./เขต ${district.trim()}` : null,
        province.trim() ? `จ. ${province.trim()}` : null,
        trimmedPostal ? trimmedPostal : null,
      ].filter(Boolean);
      const fullAddressString = fullAddressParts.join(' ');

      const { data: updated, error } = await supabase
        .from('users')
        .update({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          avatar_url: newAvatarUrl || null,
          gender: gender,
          birth_date: birthDate.trim() || null,
          bio: bio.trim() || null,
          house_number: houseNumber.trim() || null,
          village: village.trim() || null,
          soi: soi.trim() || null,
          road: road.trim() || null,
          sub_district: subDistrict.trim() || null,
          district: district.trim() || null,
          province: province.trim() || null,
          postal_code: trimmedPostal || null,
          address: fullAddressString || null,
        })
        .eq('id', profile.id)
        .select('id')
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!updated) throw new Error('ไม่พบบัญชีผู้ใช้ ไม่สามารถบันทึกข้อมูลได้');

      setAvatarUrl(newAvatarUrl);
      setPickedAvatarUri(null);
      await refreshProfile();
      Alert.alert('สำเร็จ ✨', 'บันทึกข้อมูลส่วนตัวและที่อยู่จัดส่งเรียบร้อยแล้ว');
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
        badgeTextColor: 'text-amber-700',
        fullText: 'ผู้ดูแลระบบ (Admin)',
        iconColor: '#d97706',
      };
    } else if (level === 'user') {
      return {
        badgeText: 'สมาชิกทั่วไป',
        badgeBg: 'bg-emerald-100 border-emerald-300',
        badgeTextColor: 'text-emerald-700',
        fullText: 'ผู้ใช้งานทั่วไป (User)',
        iconColor: '#059669',
      };
    } else {
      return {
        badgeText: 'ทีมงาน',
        badgeBg: 'bg-blue-100 border-blue-300',
        badgeTextColor: 'text-blue-700',
        fullText: 'ทีมงาน (Staff)',
        iconColor: '#2563eb',
      };
    }
  };

  const roleDisplay = getRoleDisplay(userLevel);
  const displayAvatarUri = pickedAvatarUri || avatarUrl;

  const formattedAddressPreview = [
    houseNumber ? `${houseNumber}` : '',
    village ? `${village}` : '',
    soi ? `ซอย ${soi}` : '',
    road ? `ถนน ${road}` : '',
    subDistrict ? `ต.${subDistrict}` : '',
    district ? `อ.${district}` : '',
    province ? `จ.${province}` : '',
    postalCode ? `${postalCode}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <View className="flex-1 bg-[#f8faf8]">
      {/* Header */}
      <View className="bg-white px-4 pt-14 pb-3 flex-row items-center justify-between border-b border-slate-100 shadow-sm z-10">
        <TouchableOpacity
          onPress={() => router.back()}
          className="flex-row items-center py-1 pr-3"
          activeOpacity={0.7}
        >
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1.5">ย้อนกลับ</Text>
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">ข้อมูลส่วนตัวและที่อยู่</Text>
        <TouchableOpacity
          onPress={handleSaveAll}
          disabled={isSaving}
          className="bg-[#5b8c4d] px-3.5 py-1.5 rounded-full flex-row items-center"
        >
          {isSaving ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <FontAwesome name="check" size={12} color="#fff" />
              <Text className="text-xs font-ibm-bold text-white ml-1">บันทึก</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {!ready ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
          <Text className="font-ibm text-xs text-slate-400 mt-2">กำลังโหลดข้อมูลโปรไฟล์...</Text>
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: 60 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Hero Profile Card */}
          <View className="bg-white mx-4 mt-4 rounded-3xl p-5 border border-slate-200/80 shadow-sm">
            <View className="flex-row items-center">
              <TouchableOpacity
                onPress={pickAvatar}
                className="w-20 h-20 bg-[#eaf4e2] rounded-full items-center justify-center border-2 border-emerald-500/30 relative overflow-hidden active:opacity-80"
              >
                {displayAvatarUri ? (
                  <Image source={{ uri: displayAvatarUri }} className="w-full h-full" resizeMode="cover" />
                ) : (
                  <FontAwesome name="user" size={36} color="#5b8c4d" />
                )}
                <View className="absolute bottom-0 right-0 bg-[#5b8c4d] w-6 h-6 rounded-full items-center justify-center border border-white">
                  <FontAwesome name="camera" size={10} color="white" />
                </View>
              </TouchableOpacity>

              <View className="ml-4 flex-1">
                <View className="flex-row items-center flex-wrap">
                  <Text className="text-lg font-ibm-bold text-slate-800" numberOfLines={1}>
                    {firstName || lastName ? `${firstName} ${lastName}`.trim() : username}
                  </Text>
                  <View className={`ml-2 px-2 py-0.5 rounded-full border ${roleDisplay.badgeBg}`}>
                    <Text className={`text-[10px] font-ibm-bold ${roleDisplay.badgeTextColor}`}>
                      {roleDisplay.badgeText}
                    </Text>
                  </View>
                </View>
                <Text className="text-xs font-ibm text-slate-400 mt-0.5">@{username}</Text>

                <View className="flex-row items-center mt-2">
                  <View
                    className={`flex-row items-center px-2 py-0.5 rounded-full ${
                      isPhoneVerified ? 'bg-emerald-50 border border-emerald-200' : 'bg-amber-50 border border-amber-200'
                    }`}
                  >
                    <FontAwesome
                      name={isPhoneVerified ? 'check-circle' : 'exclamation-circle'}
                      size={11}
                      color={isPhoneVerified ? '#059669' : '#d97706'}
                    />
                    <Text
                      className={`text-[10px] font-ibm-bold ml-1 ${
                        isPhoneVerified ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {isPhoneVerified ? 'ยืนยันเบอร์แล้ว' : 'ยังไม่ยืนยันเบอร์โทร'}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </View>

          {/* Navigation Segment Tabs */}
          <View className="flex-row mx-4 mt-4 bg-slate-200/60 p-1 rounded-2xl">
            <TouchableOpacity
              onPress={() => setActiveTab('profile')}
              className={`flex-1 py-2.5 rounded-xl items-center flex-row justify-center ${
                activeTab === 'profile' ? 'bg-white shadow-sm' : ''
              }`}
            >
              <FontAwesome
                name="user"
                size={13}
                color={activeTab === 'profile' ? '#5b8c4d' : '#64748b'}
              />
              <Text
                className={`text-xs ml-1.5 ${
                  activeTab === 'profile' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'
                }`}
              >
                ข้อมูลส่วนตัว & เบอร์โทร
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setActiveTab('address')}
              className={`flex-1 py-2.5 rounded-xl items-center flex-row justify-center ${
                activeTab === 'address' ? 'bg-white shadow-sm' : ''
              }`}
            >
              <FontAwesome
                name="map-marker"
                size={14}
                color={activeTab === 'address' ? '#5b8c4d' : '#64748b'}
              />
              <Text
                className={`text-xs ml-1.5 ${
                  activeTab === 'address' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'
                }`}
              >
                ที่อยู่จัดส่งสินค้า
              </Text>
            </TouchableOpacity>
          </View>

          {/* ═════════ TAB 1: PROFILE & PHONE OTP ═════════ */}
          {activeTab === 'profile' && (
            <>
              {/* Card 1: Phone Number & OTP Verification */}
              <View className="mx-4 mt-4 bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm">
                <View className="flex-row items-center justify-between mb-3 border-b border-slate-100 pb-2.5">
                  <View className="flex-row items-center">
                    <View className="w-8 h-8 rounded-xl bg-emerald-50 items-center justify-center mr-2.5">
                      <FontAwesome name="phone" size={15} color="#5b8c4d" />
                    </View>
                    <View>
                      <Text className="text-sm font-ibm-bold text-slate-800">เบอร์โทรศัพท์และการรับ OTP</Text>
                      <Text className="text-[10px] font-ibm text-slate-400">
                        ยืนยันเบอร์ด้วยรหัส OTP เพื่อความปลอดภัยในการสั่งซื้อ
                      </Text>
                    </View>
                  </View>
                  {isPhoneVerified && (
                    <View className="bg-emerald-100 px-2 py-0.5 rounded-full flex-row items-center">
                      <FontAwesome name="shield" size={10} color="#059669" />
                      <Text className="text-[9px] font-ibm-bold text-emerald-800 ml-1">ยืนยันแล้ว</Text>
                    </View>
                  )}
                </View>

                {/* Current Phone Status */}
                <View className="bg-slate-50 border border-slate-200/70 rounded-2xl p-3.5 mb-3">
                  <Text className="text-[11px] font-ibm text-slate-400">เบอร์โทรศัพท์ในระบบปัจจุบัน</Text>
                  <View className="flex-row items-center justify-between mt-1">
                    <Text className="text-base font-ibm-bold text-slate-800">
                      {phone ? phone : 'ยังไม่ได้ระบุเบอร์โทร'}
                    </Text>
                    {isPhoneVerified && (
                      <View className="flex-row items-center">
                        <FontAwesome name="check-circle" size={14} color="#059669" />
                        <Text className="text-xs font-ibm-bold text-emerald-600 ml-1">ใช้งานได้</Text>
                      </View>
                    )}
                  </View>
                </View>

                {/* Edit / Enter Phone with OTP */}
                <View className="mb-3">
                  <Text className="text-xs font-ibm-bold text-slate-600 mb-1.5">
                    {isPhoneVerified ? 'เปลี่ยนเบอร์โทรศัพท์ใหม่' : 'ระบุเบอร์โทรศัพท์เพื่อยืนยัน'}
                  </Text>
                  <View className="flex-row items-center">
                    <View className="flex-1 bg-[#f8faf8] border border-slate-200 rounded-2xl px-3.5 py-2.5 flex-row items-center mr-2">
                      <FontAwesome name="mobile" size={18} color="#94a3b8" />
                      <TextInput
                        className="flex-1 text-slate-800 font-ibm-bold text-sm ml-2.5 p-0"
                        placeholder="เช่น 0812345678"
                        placeholderTextColor="#a0aec0"
                        keyboardType="phone-pad"
                        maxLength={10}
                        value={inputPhone}
                        onChangeText={setInputPhone}
                        editable={!isVerifyingOtp}
                      />
                    </View>

                    <TouchableOpacity
                      onPress={handleRequestOtp}
                      disabled={isSendingOtp || otpCountdown > 0}
                      className={`px-4 py-3 rounded-2xl items-center justify-center ${
                        otpCountdown > 0 ? 'bg-slate-200' : 'bg-[#5b8c4d] active:bg-[#4a733e]'
                      }`}
                    >
                      {isSendingOtp ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Text className="text-xs font-ibm-bold text-white">
                          {otpCountdown > 0 ? `ส่งอีกครั้ง (${otpCountdown}s)` : 'ขอรับ OTP'}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>

                {/* OTP Verification Input Box (Shown after requesting OTP) */}
                {isOtpMode && (
                  <View className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 mt-2 animate-fade-in">
                    <View className="flex-row items-center justify-between mb-2">
                      <Text className="text-xs font-ibm-bold text-emerald-900">
                        กรอกรหัส OTP 6 หลักที่ส่งไปที่ {inputPhone}
                      </Text>
                      <TouchableOpacity onPress={() => setIsOtpMode(false)}>
                        <Text className="text-[10px] font-ibm text-slate-400">ยกเลิก</Text>
                      </TouchableOpacity>
                    </View>

                    <View className="flex-row items-center">
                      <View className="flex-1 bg-white border border-emerald-300 rounded-xl px-3 py-2 mr-2">
                        <TextInput
                          className="text-emerald-900 font-ibm-bold text-base tracking-widest text-center p-0"
                          placeholder="● ● ● ● ● ●"
                          placeholderTextColor="#cbd5e1"
                          keyboardType="number-pad"
                          maxLength={6}
                          value={otpCode}
                          onChangeText={setOtpCode}
                          autoFocus
                        />
                      </View>

                      <TouchableOpacity
                        onPress={handleVerifyOtp}
                        disabled={isVerifyingOtp || otpCode.length === 0}
                        className={`px-5 py-2.5 rounded-xl items-center justify-center ${
                          otpCode.length > 0 ? 'bg-[#5b8c4d] active:bg-[#4a733e]' : 'bg-slate-300'
                        }`}
                      >
                        {isVerifyingOtp ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <Text className="text-xs font-ibm-bold text-white">ยืนยัน OTP</Text>
                        )}
                      </TouchableOpacity>
                    </View>

                    <Text className="text-[10px] font-ibm text-emerald-700 mt-2">
                      💡 ทดสอบ: รหัส OTP ของคุณคือ {generatedOtp || '123456'}
                    </Text>
                  </View>
                )}
              </View>

              {/* Card 2: General Name & Email */}
              <View className="mx-4 mt-4 bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm">
                <Text className="text-sm font-ibm-bold text-slate-800 mb-3 border-b border-slate-100 pb-2">
                  ข้อมูลพื้นฐาน
                </Text>

                <View className="flex-row mb-3">
                  <View className="flex-1 mr-2">
                    <Text className="text-xs font-ibm-bold text-slate-500 mb-1">ชื่อจริง</Text>
                    <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                      <TextInput
                        className="text-slate-800 font-ibm-bold text-sm p-0"
                        placeholder="ชื่อจริง"
                        placeholderTextColor="#a0aec0"
                        value={firstName}
                        onChangeText={setFirstName}
                      />
                    </View>
                  </View>

                  <View className="flex-1 ml-2">
                    <Text className="text-xs font-ibm-bold text-slate-500 mb-1">นามสกุล</Text>
                    <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                      <TextInput
                        className="text-slate-800 font-ibm-bold text-sm p-0"
                        placeholder="นามสกุล"
                        placeholderTextColor="#a0aec0"
                        value={lastName}
                        onChangeText={setLastName}
                      />
                    </View>
                  </View>
                </View>

                {/* Email Address */}
                <View className="mb-3">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">อีเมลติดต่อ</Text>
                  <View className="bg-slate-50 rounded-2xl flex-row items-center border border-slate-200 px-3.5 py-2.5">
                    <FontAwesome name="envelope-o" size={14} color="#5b8c4d" />
                    <Text className="flex-1 text-slate-600 font-ibm-bold text-sm ml-2.5" numberOfLines={1}>
                      {email || 'ยังไม่ได้ระบุอีเมล'}
                    </Text>
                  </View>
                  <Link href={"/account/change-email" as any} asChild>
                    <TouchableOpacity className="mt-1.5 self-start">
                      <Text className="text-xs font-ibm-bold text-[#5b8c4d]">เปลี่ยนอีเมลยืนยันตัวตน →</Text>
                    </TouchableOpacity>
                  </Link>
                </View>

                {/* Gender & BirthDate */}
                <View className="flex-row mb-3">
                  <View className="flex-1 mr-2">
                    <Text className="text-xs font-ibm-bold text-slate-500 mb-1">เพศ</Text>
                    <View className="flex-row bg-[#f8faf8] rounded-2xl border border-slate-200 p-1">
                      {[
                        { key: 'male', label: 'ชาย' },
                        { key: 'female', label: 'หญิง' },
                        { key: 'other', label: 'อื่นๆ' },
                      ].map((g) => (
                        <TouchableOpacity
                          key={g.key}
                          onPress={() => setGender(g.key as any)}
                          className={`flex-1 py-1.5 rounded-xl items-center ${
                            gender === g.key ? 'bg-white shadow-sm' : ''
                          }`}
                        >
                          <Text
                            className={`text-xs ${
                              gender === g.key ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-500'
                            }`}
                          >
                            {g.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  <View className="flex-1 ml-2">
                    <Text className="text-xs font-ibm-bold text-slate-500 mb-1">วันเกิด (วว/ดด/ปปปป)</Text>
                    <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                      <TextInput
                        className="text-slate-800 font-ibm-bold text-sm p-0"
                        placeholder="เช่น 15/08/2000"
                        placeholderTextColor="#a0aec0"
                        value={birthDate}
                        onChangeText={setBirthDate}
                      />
                    </View>
                  </View>
                </View>

                {/* Bio */}
                <View>
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">คำแนะนำตัว / ข้อความสั้นๆ</Text>
                  <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                    <TextInput
                      className="text-slate-800 font-ibm text-sm p-0"
                      placeholder="เช่น เกษตรกรมือใหม่ ชื่นชอบผักผลไม้ออร์แกนิก"
                      placeholderTextColor="#a0aec0"
                      value={bio}
                      onChangeText={setBio}
                      multiline
                      numberOfLines={2}
                    />
                  </View>
                </View>
              </View>
            </>
          )}

          {/* ═════════ TAB 2: DETAILED SHIPPING ADDRESS ═════════ */}
          {activeTab === 'address' && (
            <View className="mx-4 mt-4 bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm">
              <View className="flex-row items-center justify-between mb-3 border-b border-slate-100 pb-2.5">
                <View className="flex-row items-center">
                  <View className="w-8 h-8 rounded-xl bg-emerald-50 items-center justify-center mr-2.5">
                    <FontAwesome name="map-marker" size={16} color="#5b8c4d" />
                  </View>
                  <View>
                    <Text className="text-sm font-ibm-bold text-slate-800">ที่อยู่จัดส่งสินค้าโดยละเอียด</Text>
                    <Text className="text-[10px] font-ibm text-slate-400">
                      ใช้สำหรับการจัดส่งตรงถึงบ้านและออกใบเสร็จ
                    </Text>
                  </View>
                </View>
              </View>

              {/* Live Preview Card */}
              <View className="bg-emerald-50/60 border border-emerald-200/70 rounded-2xl p-4 mb-4">
                <View className="flex-row items-center mb-1">
                  <FontAwesome name="home" size={13} color="#059669" />
                  <Text className="text-xs font-ibm-bold text-emerald-900 ml-1.5">
                    ตัวอย่างที่อยู่จัดส่งที่จะปรากฏ:
                  </Text>
                </View>
                <Text className="text-xs font-ibm text-slate-700 leading-5 mt-1">
                  {formattedAddressPreview ? (
                    formattedAddressPreview
                  ) : (
                    <Text className="text-slate-400 italic">ยังไม่ได้กรอกรายละเอียดที่อยู่จัดส่ง</Text>
                  )}
                </Text>
                {phone ? (
                  <Text className="text-[11px] font-ibm-bold text-emerald-700 mt-1">
                    📞 เบอร์ติดต่อผู้รับ: {phone}
                  </Text>
                ) : null}
              </View>

              {/* Address Form Inputs */}
              <View className="flex-row mb-3">
                <View className="flex-1 mr-2">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">บ้านเลขที่ *</Text>
                  <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                    <TextInput
                      className="text-slate-800 font-ibm-bold text-sm p-0"
                      placeholder="เช่น 123/45"
                      placeholderTextColor="#a0aec0"
                      value={houseNumber}
                      onChangeText={setHouseNumber}
                    />
                  </View>
                </View>

                <View className="flex-1 ml-2">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">หมู่บ้าน / อาคาร / ชั้น</Text>
                  <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                    <TextInput
                      className="text-slate-800 font-ibm-bold text-sm p-0"
                      placeholder="เช่น พฤกษาวิลล์ 15"
                      placeholderTextColor="#a0aec0"
                      value={village}
                      onChangeText={setVillage}
                    />
                  </View>
                </View>
              </View>

              <View className="flex-row mb-3">
                <View className="flex-1 mr-2">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">ซอย</Text>
                  <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                    <TextInput
                      className="text-slate-800 font-ibm-bold text-sm p-0"
                      placeholder="เช่น ซอย 5"
                      placeholderTextColor="#a0aec0"
                      value={soi}
                      onChangeText={setSoi}
                    />
                  </View>
                </View>

                <View className="flex-1 ml-2">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">ถนน</Text>
                  <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                    <TextInput
                      className="text-slate-800 font-ibm-bold text-sm p-0"
                      placeholder="เช่น รัตนาธิเบศร์"
                      placeholderTextColor="#a0aec0"
                      value={road}
                      onChangeText={setRoad}
                    />
                  </View>
                </View>
              </View>

              <View className="flex-row mb-3">
                <View className="flex-1 mr-2">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">ตำบล / แขวง *</Text>
                  <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                    <TextInput
                      className="text-slate-800 font-ibm-bold text-sm p-0"
                      placeholder="เช่น บางกระสอ"
                      placeholderTextColor="#a0aec0"
                      value={subDistrict}
                      onChangeText={setSubDistrict}
                    />
                  </View>
                </View>

                <View className="flex-1 ml-2">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">อำเภอ / เขต *</Text>
                  <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                    <TextInput
                      className="text-slate-800 font-ibm-bold text-sm p-0"
                      placeholder="เช่น เมืองนนทบุรี"
                      placeholderTextColor="#a0aec0"
                      value={district}
                      onChangeText={setDistrict}
                    />
                  </View>
                </View>
              </View>

              <View className="flex-row mb-2">
                <View className="flex-1 mr-2">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">จังหวัด *</Text>
                  <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                    <TextInput
                      className="text-slate-800 font-ibm-bold text-sm p-0"
                      placeholder="เช่น นนทบุรี"
                      placeholderTextColor="#a0aec0"
                      value={province}
                      onChangeText={setProvince}
                    />
                  </View>
                </View>

                <View className="flex-1 ml-2">
                  <Text className="text-xs font-ibm-bold text-slate-500 mb-1">รหัสไปรษณีย์ *</Text>
                  <View className="bg-[#f8faf8] rounded-2xl border border-slate-200 px-3 py-2">
                    <TextInput
                      className="text-slate-800 font-ibm-bold text-sm p-0"
                      placeholder="เช่น 11000"
                      placeholderTextColor="#a0aec0"
                      keyboardType="number-pad"
                      maxLength={5}
                      value={postalCode}
                      onChangeText={setPostalCode}
                    />
                  </View>
                </View>
              </View>
            </View>
          )}

          {/* Big Action Save Button */}
          <View className="mx-4 mt-6">
            <TouchableOpacity
              onPress={handleSaveAll}
              disabled={isSaving}
              className="bg-[#5b8c4d] rounded-2xl py-4 items-center justify-center active:bg-[#4a733e] shadow-md shadow-emerald-700/20 flex-row"
            >
              {isSaving ? (
                <>
                  <ActivityIndicator size="small" color="#ffffff" />
                  <Text className="text-base font-ibm-bold text-white ml-2">กำลังบันทึกข้อมูล...</Text>
                </>
              ) : (
                <>
                  <FontAwesome name="save" size={16} color="white" />
                  <Text className="text-base font-ibm-bold text-white ml-2">บันทึกข้อมูลทั้งหมด</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}
    </View>
  );
}
