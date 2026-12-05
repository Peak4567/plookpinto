import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { supabase } from '../../../lib/supabase';
import { toThaiMessage } from '../../../lib/errors';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
function AddressField({
  label,
  placeholder,
  value,
  onChangeText,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
}) {
  return (
    <View className="mb-4">
      <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">{label}</Text>
      <View className="bg-page rounded-card border border-line px-3">
        <TextInput
          className="text-ink font-kanit-medium text-body h-11"
          placeholder={placeholder}
          placeholderTextColor={colors.ink4}
          value={value}
          onChangeText={onChangeText}
        />
      </View>
    </View>
  );
}

export default function EditAddressScreen() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();
  const { refreshProfile } = useAuth();

  const [houseNumber, setHouseNumber] = useState('');
  const [village, setVillage] = useState('');
  const [soi, setSoi] = useState('');
  const [road, setRoad] = useState('');
  const [subDistrict, setSubDistrict] = useState('');
  const [district, setDistrict] = useState('');
  const [province, setProvince] = useState('');
  const [postalCode, setPostalCode] = useState('');

  const [isSaving, setIsSaving] = useState(false);

  // Prefill from the server-verified profile (no SecureStore identity).
  useEffect(() => {
    if (!profile) return;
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

  const handleSaveAddress = async () => {
    if (!profile) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    if (!houseNumber.trim() || !subDistrict.trim() || !district.trim() || !province.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกข้อมูลที่อยู่ให้ครบถ้วน');
      return;
    }

    const trimmedPostal = postalCode.trim();
    if (trimmedPostal && !/^\d{5}$/.test(trimmedPostal)) {
      Alert.alert('แจ้งเตือน', 'รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก');
      return;
    }

    setIsSaving(true);
    try {
      const { data: updated, error } = await supabase
        .from('users')
        .update({
          house_number: houseNumber.trim(),
          village: village.trim() || null,
          soi: soi.trim() || null,
          road: road.trim() || null,
          sub_district: subDistrict.trim(),
          district: district.trim(),
          province: province.trim(),
          postal_code: trimmedPostal || null,
        })
        .eq('id', profile.id)
        .select('id')
        .maybeSingle();

      if (error) {
        throw new Error(error.message);
      }
      // RLS or a missing row makes the update affect 0 rows without an error
      if (!updated) {
        throw new Error('ไม่พบบัญชีผู้ใช้ ไม่สามารถบันทึกที่อยู่ได้');
      }

      await refreshProfile();
      Alert.alert('สำเร็จ', 'บันทึกที่อยู่จัดส่งเรียบร้อยแล้ว!', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถบันทึกที่อยู่ได้');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title={'แก้ไขที่อยู่จัดส่ง'}/>

      {!ready ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1 p-4" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
          <View className="bg-white rounded-card border border-line p-4 mb-6">
            <AddressField label="บ้านเลขที่" placeholder="เช่น 123/4" value={houseNumber} onChangeText={setHouseNumber} />
            <AddressField label="หมู่บ้าน / หมู่ที่" placeholder="เช่น หมู่บ้านพฤกษา หมู่ 5" value={village} onChangeText={setVillage} />
            <AddressField label="ซอย" placeholder="กรอกซอย (ถ้ามี)" value={soi} onChangeText={setSoi} />
            <AddressField label="ถนน" placeholder="กรอกถนน (ถ้ามี)" value={road} onChangeText={setRoad} />
            <AddressField label="ตำบล / แขวง" placeholder="กรอกตำบล" value={subDistrict} onChangeText={setSubDistrict} />
            <AddressField label="อำเภอ / เขต" placeholder="กรอกอำเภอ" value={district} onChangeText={setDistrict} />
            <AddressField label="จังหวัด" placeholder="กรอกจังหวัด" value={province} onChangeText={setProvince} />
            <View>
              <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">รหัสไปรษณีย์</Text>
              <View className="bg-page rounded-card border border-line px-3">
                <TextInput
                  className="text-ink font-kanit-medium text-body h-11"
                  placeholder="กรอกรหัสไปรษณีย์"
                  placeholderTextColor={colors.ink4}
                  value={postalCode}
                  onChangeText={setPostalCode}
                  keyboardType="number-pad"
                  maxLength={5}
                />
              </View>
            </View>
          </View>

          <TouchableOpacity
            onPress={handleSaveAddress}
            disabled={isSaving}
            className="bg-brand rounded-card py-3.5 items-center justify-center active:bg-brand"
          >
            {isSaving ? (
              <ActivityIndicator size="small" color={colors.card} />
            ) : (
              <Text className="text-title font-kanit-medium text-white">บันทึกที่อยู่</Text>
            )}
          </TouchableOpacity>
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
