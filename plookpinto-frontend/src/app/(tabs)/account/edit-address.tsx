import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { supabase } from '../../../lib/supabase';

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
  const { status, profile, refreshProfile, lastError } = useAuth();

  const [houseNumber, setHouseNumber] = useState('');
  const [village, setVillage] = useState('');
  const [soi, setSoi] = useState('');
  const [road, setRoad] = useState('');
  const [subDistrict, setSubDistrict] = useState('');
  const [district, setDistrict] = useState('');
  const [province, setProvince] = useState('');
  const [postalCode, setPostalCode] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!profile) return;
    const addr = profile.address;
    setHouseNumber(addr.house_number ?? '');
    setVillage(addr.village ?? '');
    setSoi(addr.soi ?? '');
    setRoad(addr.road ?? '');
    setSubDistrict(addr.sub_district ?? '');
    setDistrict(addr.district ?? '');
    setProvince(addr.province ?? '');
    setPostalCode(addr.postal_code ?? '');
  }, [profile]);

  const handleSaveAddress = async () => {
    if (savingRef.current) return;
    if (!profile) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }

    const missing: string[] = [];
    if (!houseNumber.trim()) missing.push('บ้านเลขที่');
    if (!subDistrict.trim()) missing.push('ตำบล/แขวง');
    if (!district.trim()) missing.push('อำเภอ/เขต');
    if (!province.trim()) missing.push('จังหวัด');

    if (missing.length > 0) {
      Alert.alert('แจ้งเตือน', `กรุณากรอกข้อมูลที่จำเป็นให้ครบ: ${missing.join(', ')}`);
      return;
    }

    const trimmedPostal = postalCode.trim();
    if (trimmedPostal && !/^\d{5}$/.test(trimmedPostal)) {
      Alert.alert('แจ้งเตือน', 'รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก');
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    try {
      // RLS (D): buyers may update their own address columns directly.
      const { error } = await supabase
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
        .eq('id', profile.id);

      if (error) throw new Error(error.message);

      await refreshProfile();
      Alert.alert('สำเร็จ', 'บันทึกที่อยู่จัดส่งเรียบร้อยแล้ว!', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      savingRef.current = false;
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

      {!profile ? (
        status === 'signedOut' ? (
          <View className="items-center mt-10 px-8">
            <FontAwesome name="user-circle-o" size={40} color="#cbd5e1" />
            <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">
              กรุณาเข้าสู่ระบบเพื่อแก้ไขที่อยู่จัดส่ง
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
              โหลดข้อมูลที่อยู่ไม่สำเร็จ กรุณาลองใหม่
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
        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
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
            className="rounded-xl py-3.5 items-center justify-center bg-[#6b9649] active:bg-[#587d3c]"
          >
            {isSaving ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text className="text-base font-ibm-bold text-white">บันทึกที่อยู่</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}
