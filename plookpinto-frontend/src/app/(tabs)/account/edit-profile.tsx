import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
export default function EditProfileScreen() {
  const router = useRouter();
  const [name, setName] = useState('พีค ศรัณยกร'); // พีคสามารถเปลี่ยนค่าเริ่มต้นตรงนี้ได้ครับ

  const handleSaveProfile = () => {
    if (!name.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อผู้ใช้งานด้วยครับ');
      return;
    }
    // ตรงนี้ในอนาคตเอาไว้ใส่ฟังก์ชันยิงไปหลังบ้านเซฟลง PostgreSQL นะครับ
    Alert.alert('สำเร็จ', 'บันทึกข้อมูลโปรไฟล์เรียบร้อยแล้วครับ!', [
      { text: 'ตกลง', onPress: () => router.back() }
    ]);
  };

  return (
    <View className="flex-1 bg-page">
      {/* ส่วนหัว Header */}
      <ScreenHeader title={'แก้ไขโปรไฟล์'}/>

      <ScrollView className="flex-1 p-4" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
        {/* โซนแก้ไขรูปภาพโปรไฟล์ */}
        <View className="items-center my-6">
          <TouchableOpacity className="w-28 h-28 bg-page rounded-full items-center justify-center border border-dashed border-line relative">
            <Ionicons name="person-outline" size={48} color={colors.ink4} />
            <View className="absolute bottom-0 right-0">
              <Ionicons name="camera-outline" size={12} color="white" />
            </View>
          </TouchableOpacity>
          <Text className="text-small font-kanit-medium text-brand mt-3">แตะเพื่อเปลี่ยนรูปโปรไฟล์</Text>
        </View>

        {/* ฟอร์มกรอกชื่อ */}
        <View className="bg-white rounded-card border border-line p-4 mb-6">
          <Text className="text-small font-kanit-medium text-ink-3 mb-2">ชื่อบัญชีผู้ใช้งาน</Text>
          <View className="bg-page rounded-card flex-row items-center border border-line overflow-hidden px-3">
            <Ionicons name="person-outline" size={16} color={colors.brand} className="mr-2" />
            <TextInput
              className="flex-1 text-ink font-kanit-medium text-body h-11"
              placeholder="กรอกชื่อของคุณ"
              value={name}
              onChangeText={setName}
            />
          </View>
        </View>

        {/* ปุ่มบันทึกข้อมูล */}
        <TouchableOpacity 
          onPress={handleSaveProfile}
          className="bg-brand rounded-card py-3.5 items-center justify-center active:bg-brand"
        >
          <Text className="text-title font-kanit-medium text-white">บันทึกโปรไฟล์</Text>
        </TouchableOpacity>
        <DoodleFill />
      </ScrollView>
    </View>
  );
}