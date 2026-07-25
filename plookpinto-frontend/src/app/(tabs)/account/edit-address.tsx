import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';

const API_BASE_URL = 'http://10.0.2.2:8001/api';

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

  useFocusEffect(
    useCallback(() => {
      const fetchAddress = async () => {
        try {
          const storedName = await SecureStore.getItemAsync('username');
          if (!storedName) {
            setIsLoading(false);
            return;
          }

          const response = await fetch(`${API_BASE_URL}/users/${encodeURIComponent(storedName)}`);
          const data = await response.json();

          if (data.success) {
            setUserId(String(data.user.id));
            setHouseNumber(data.user.house_number || '');
            setVillage(data.user.village || '');
            setSoi(data.user.soi || '');
            setRoad(data.user.road || '');
            setSubDistrict(data.user.sub_district || '');
            setDistrict(data.user.district || '');
            setProvince(data.user.province || '');
            setPostalCode(data.user.postal_code || '');
          }
        } catch (error) {
          console.error('ดึงข้อมูลที่อยู่ล้มเหลว:', error);
        } finally {
          setIsLoading(false);
        }
      };

      setIsLoading(true);
      fetchAddress();
    }, [])
  );

  const handleSaveAddress = async () => {
    if (!userId) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    if (!houseNumber.trim() || !subDistrict.trim() || !district.trim() || !province.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกที่อยู่ให้ครบทุกช่องด้วยครับ พีค');
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch(`${API_BASE_URL}/users/${userId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          house_number: houseNumber.trim(),
          village: village.trim(),
          soi: soi.trim(),
          road: road.trim(),
          sub_district: subDistrict.trim(),
          district: district.trim(),
          province: province.trim(),
          postal_code: postalCode.trim(),
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'บันทึกที่อยู่ไม่สำเร็จ');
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
