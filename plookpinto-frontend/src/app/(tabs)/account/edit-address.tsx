import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { supabase } from '../../../lib/supabase';
import { toThaiMessage } from '../../../lib/errors';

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
      <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">{label}</Text>
      <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
        <TextInput
          className="text-slate-800 font-ibm-bold text-sm h-11"
          placeholder={placeholder}
          placeholderTextColor="#a0aec0"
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
      const fullAddressString = [
        `บ้านเลขที่ ${houseNumber.trim()}`,
        village.trim() ? `หมู่บ้าน/อาคาร ${village.trim()}` : null,
        soi.trim() ? `ซอย ${soi.trim()}` : null,
        road.trim() ? `ถนน ${road.trim()}` : null,
        `ต./แขวง ${subDistrict.trim()}`,
        `อ./เขต ${district.trim()}`,
        `จ. ${province.trim()}`,
        trimmedPostal || null,
      ].filter(Boolean).join(' ');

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
          address: fullAddressString,
        })
        .eq('id', profile.id)
        .select('id')
        .maybeSingle();

      if (error) {
        throw new Error(error.message);
      }
      if (!updated) {
        throw new Error('ไม่พบบัญชีผู้ใช้ ไม่สามารถบันทึกที่อยู่ได้');
      }

      await refreshProfile();
      Alert.alert('สำเร็จ ✨', 'บันทึกที่อยู่จัดส่งเรียบร้อยแล้ว!', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถบันทึกที่อยู่ได้');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">ยกเลิก</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">แก้ไขที่อยู่จัดส่ง</Text>
        </View>
        <View className="w-10" />
      </View>

      {!ready ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1 p-4" showsVerticalScrollIndicator={false}>
          <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
            <AddressField label="บ้านเลขที่" placeholder="เช่น 123/4" value={houseNumber} onChangeText={setHouseNumber} />
            <AddressField label="หมู่บ้าน / หมู่ที่" placeholder="เช่น หมู่บ้านพฤกษา หมู่ 5" value={village} onChangeText={setVillage} />
            <AddressField label="ซอย" placeholder="กรอกซอย (ถ้ามี)" value={soi} onChangeText={setSoi} />
            <AddressField label="ถนน" placeholder="กรอกถนน (ถ้ามี)" value={road} onChangeText={setRoad} />
            <AddressField label="ตำบล / แขวง" placeholder="กรอกตำบล" value={subDistrict} onChangeText={setSubDistrict} />
            <AddressField label="อำเภอ / เขต" placeholder="กรอกอำเภอ" value={district} onChangeText={setDistrict} />
            <AddressField label="จังหวัด" placeholder="กรอกจังหวัด" value={province} onChangeText={setProvince} />
            <View>
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">รหัสไปรษณีย์</Text>
              <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                <TextInput
                  className="text-slate-800 font-ibm-bold text-sm h-11"
                  placeholder="กรอกรหัสไปรษณีย์"
                  placeholderTextColor="#a0aec0"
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
            className="bg-[#6b9649] rounded-xl py-3.5 items-center justify-center active:bg-[#587d3c]"
          >
            {isSaving ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text className="text-base font-ibm-bold text-white">บันทึกที่อยู่</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}
