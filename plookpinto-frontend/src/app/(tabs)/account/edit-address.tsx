import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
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
import { getSession } from '../../../lib/session';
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
  const [userId, setUserId] = useState<string | null>(null);

  const [houseNumber, setHouseNumber] = useState('');
  const [village, setVillage] = useState('');
  const [soi, setSoi] = useState('');
  const [road, setRoad] = useState('');
  const [subDistrict, setSubDistrict] = useState('');
  const [district, setDistrict] = useState('');
  const [province, setProvince] = useState('');
  const [postalCode, setPostalCode] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const hasLoadedRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (hasLoadedRef.current) return;

      const fetchAddress = async () => {
        try {
          const session = await getSession();
          if (!session) {
            setIsLoading(false);
            hasLoadedRef.current = true;
            return;
          }

          const { data: user, error } = await supabase
            .from('users')
            .select('id, house_number, village, soi, road, sub_district, district, province, postal_code')
            .eq('id', Number(session.userId))
            .maybeSingle();

          if (error) {
            setLoadFailed(true);
            Alert.alert('ผิดพลาด', 'ไม่สามารถโหลดข้อมูลที่อยู่ได้ กรุณาลองใหม่อีกครั้ง');
            return;
          }

          if (user) {
            setUserId(String(user.id));
            setHouseNumber(user.house_number || '');
            setVillage(user.village || '');
            setSoi(user.soi || '');
            setRoad(user.road || '');
            setSubDistrict(user.sub_district || '');
            setDistrict(user.district || '');
            setProvince(user.province || '');
            setPostalCode(user.postal_code || '');
          }

          hasLoadedRef.current = true;
        } catch (error) {
          console.error('ดึงข้อมูลที่อยู่ล้มเหลว:', error);
          setLoadFailed(true);
        } finally {
          setIsLoading(false);
        }
      };

      fetchAddress();
    }, [])
  );

  const handleSaveAddress = async () => {
    if (!userId) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    if (loadFailed) {
      Alert.alert('ผิดพลาด', 'ไม่สามารถบันทึกได้เนื่องจากโหลดข้อมูลเดิมไม่สำเร็จ กรุณาลองเปิดหน้านี้ใหม่');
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
        .eq('id', userId)
        .select('id')
        .maybeSingle();

      if (error) {
        throw new Error(error.message);
      }

      if (!updated) {
        throw new Error('บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      }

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

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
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
            disabled={isSaving || loadFailed}
            className={`rounded-xl py-3.5 items-center justify-center ${
              loadFailed ? 'bg-slate-300' : 'bg-[#6b9649] active:bg-[#587d3c]'
            }`}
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
