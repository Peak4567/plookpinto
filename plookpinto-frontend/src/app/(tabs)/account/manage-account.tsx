import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';

export default function ManageAccountScreen() {
  const router = useRouter();
  
  const [username, setUsername] = useState('กำลังโหลด...'); 
  const [userLevel, setUserLevel] = useState(''); 
  
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  useFocusEffect(
    useCallback(() => {
      const fetchUserData = async () => {
        try {
          const storedName = await SecureStore.getItemAsync('username');
          
          if (storedName) {
            setUsername(storedName);
            
            const safeUsername = encodeURIComponent(storedName);
            const response = await fetch(`http://10.0.2.2:8000/api/users/${safeUsername}`);
            const data = await response.json();

            console.log('ข้อมูลที่ได้จากหลังบ้าน (จัดการบัญชี):', data);

            if (data.success) {
              setUserLevel(data.user.level);
            } else {
              setUserLevel('');
            }
          } else {
            setUsername('ผู้ใช้งาน');
            setUserLevel('');
          }
        } catch (error) {
          console.error('ดึงข้อมูลล้มเหลว:', error);
          setUserLevel(''); 
        }
      };

      fetchUserData();
    }, [])
  );

  const handleUpdateProfile = () => {
    Alert.alert('สำเร็จ', 'อัปเดตข้อมูลบัญชีเรียบร้อยแล้วครับ');
  };

  const getRoleDisplay = (level: string) => {
    if (level === 'admin') {
      return {
        badgeText: 'แอดมิน',
        badgeBg: 'bg-amber-100 border-amber-300',
        badgeTextColor: 'text-amber-600',
        fullText: 'ผู้ดูแลระบบ (Admin)',
        iconColor: '#fbbf24'
      };
    } else if (level === 'user') {
      return {
        badgeText: 'ผู้ใช้ทั่วไป',
        badgeBg: 'bg-green-100 border-green-300',
        badgeTextColor: 'text-[#5b8c4d]',
        fullText: 'ผู้ใช้งานทั่วไป (User)',
        iconColor: '#5b8c4d'
      };
    } else {
      return {
        badgeText: 'ไม่ระบุ',
        badgeBg: 'bg-slate-100 border-slate-300',
        badgeTextColor: 'text-slate-500',
        fullText: 'ไม่ระบุตำแหน่ง (Unspecified)',
        iconColor: '#94a3b8'
      };
    }
  };

  const roleDisplay = getRoleDisplay(userLevel);

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">ย้อนกลับ</Text>
        </TouchableOpacity>
        
        <View className="absolute left-0 right-0 top-14 items-center -z-10">
          <Text className="text-lg font-ibm-bold text-slate-800">จัดการบัญชี</Text>
        </View>
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 60 }}>
        {/* ส่วนแสดง Avatar และสถานะ */}
        <View className="items-center mt-6">
          <View className="w-24 h-24 bg-[#e2edd9] rounded-full items-center justify-center border-4 border-white shadow-sm">
            <FontAwesome name="user" size={48} color="#5b8c4d" />
          </View>
          
          <View className="flex-row items-center mt-3">
            <Text className="text-lg font-ibm-bold text-slate-800">{username}</Text>
            <View className={`ml-2 px-2.5 py-0.5 rounded-full border ${roleDisplay.badgeBg}`}>
              <Text className={`text-[10px] font-ibm-bold ${roleDisplay.badgeTextColor}`}>
                {roleDisplay.badgeText}
              </Text>
            </View>
          </View>
          <Text className="text-xs font-ibm-bold text-slate-400 mt-1">ผู้ใช้งานระบบ Plook Pinto</Text>
        </View>

        {/* ฟอร์มกรอกข้อมูล */}
        <View className="mx-4 mt-6 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <Text className="text-sm font-ibm-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">
            ข้อมูลส่วนตัว
          </Text>

          <View className="mb-4">
            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ชื่อบัญชีผู้ใช้</Text>
            <View className="bg-slate-50 rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-2.5">
              <FontAwesome name="user-o" size={16} color="#94a3b8" />
              <Text className="text-slate-500 font-ibm-bold text-sm ml-2.5">{username}</Text>
            </View>
          </View>
          
          <View className="mb-4">
            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">สถานะบัญชี (ตำแหน่ง)</Text>
            <View className="bg-slate-100 rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-2.5">
              <FontAwesome name="shield" size={16} color={roleDisplay.iconColor} />
              <Text className="text-slate-500 font-ibm-bold text-sm ml-2.5">
                {roleDisplay.fullText}
              </Text>
            </View>
          </View>

          <View className="mb-4">
            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">อีเมล</Text>
            <View className="bg-[#f5f6f4] rounded-xl flex-row items-center border border-slate-200 overflow-hidden px-3 py-1">
              <FontAwesome name="envelope-o" size={15} color="#5b8c4d" />
              <TextInput
                className="flex-1 text-slate-800 font-ibm-bold text-sm h-9 ml-2.5 p-0"
                placeholder="กรอกอีเมลของคุณ"
                placeholderTextColor="#a0aec0"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
              />
            </View>
          </View>

          <TouchableOpacity 
            onPress={handleUpdateProfile}
            className="bg-[#6b9649] rounded-xl py-3 items-center justify-center shadow-sm active:bg-[#587d3c]"
          >
            <Text className="text-base font-ibm-bold text-white tracking-wide">บันทึกการเปลี่ยนแปลง</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}