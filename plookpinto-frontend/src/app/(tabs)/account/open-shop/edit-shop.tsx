import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { getSession } from '../../../../lib/session';
import { supabase } from '../../../../lib/supabase';
import { parseIntStrict } from '../../../../lib/validate';

const CATEGORIES = ['ผัก', 'ผลไม้', 'ธัญพืช', 'สมุนไพร', 'ไข่/นม', 'ต้นกล้า', 'ปุ๋ย', 'เครื่องมือ', 'แปรรูป', 'อื่นๆ'];

export default function EditShopScreen() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);

  const [shopName, setShopName] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [age, setAge] = useState('');
  const [memberCount, setMemberCount] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const fetchShop = async () => {
        try {
          const session = await getSession();
          if (!session) {
            router.replace('/login');
            return;
          }
          setUserId(session.userId);

          const { data: shop, error } = await supabase
            .from('shops')
            .select('shop_name, category, description, address, age, member_count, status')
            .eq('user_id', Number(session.userId))
            .maybeSingle();

          if (error) {
            Alert.alert('ผิดพลาด', 'ไม่สามารถดึงข้อมูลร้านค้าได้');
            router.back();
            return;
          }

          if (!shop || shop.status !== 'approved') {
            Alert.alert('แจ้งเตือน', 'คุณยังไม่มีร้านค้าที่ได้รับการอนุมัติ');
            router.replace('/account/open-shop');
            return;
          }

          setShopName(shop.shop_name || '');
          setCategory(shop.category || '');
          setDescription(shop.description || '');
          setAddress(shop.address || '');
          setAge(shop.age ? String(shop.age) : '');
          setMemberCount(shop.member_count ? String(shop.member_count) : '');
        } catch (error) {
          console.error('ดึงข้อมูลร้านค้าล้มเหลว:', error);
          Alert.alert('ผิดพลาด', 'ไม่สามารถดึงข้อมูลร้านค้าได้');
          router.back();
        } finally {
          setIsLoading(false);
        }
      };

      setIsLoading(true);
      fetchShop();
    }, [router])
  );

  const handleSave = async () => {
    if (!userId) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    if (!shopName.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อร้านค้า');
      return;
    }
    if (!address.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกที่อยู่ร้านค้า');
      return;
    }
    const ageValue = parseIntStrict(age, { min: 18, max: 120 });
    if (ageValue === null) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกอายุให้ถูกต้อง (18-120 ปี)');
      return;
    }
    const memberCountValue = parseIntStrict(memberCount, { min: 1, max: 10000 });
    if (memberCountValue === null) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกจำนวนสมาชิกให้ถูกต้อง (1-10000)');
      return;
    }

    setIsSaving(true);
    try {
      const { data, error } = await supabase
        .from('shops')
        .update({
          shop_name: shopName.trim(),
          category: category || null,
          description: description.trim() || null,
          address: address.trim(),
          age: ageValue,
          member_count: memberCountValue,
        })
        .eq('user_id', Number(userId))
        .select('id');

      if (error || !data || data.length === 0) {
        throw new Error('บันทึกข้อมูลไม่สำเร็จ');
      }

      Alert.alert('สำเร็จ', 'แก้ไขข้อมูลร้านค้าเรียบร้อยแล้ว', [{ text: 'ตกลง', onPress: () => router.back() }]);
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถบันทึกข้อมูลได้');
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
          <Text className="text-lg font-ibm-bold text-slate-800">แก้ไขร้านค้า</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1 p-4" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
          <View className="bg-white rounded-xl border border-slate-200 p-4">
            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ชื่อร้านค้า <Text className="text-red-500">*</Text></Text>
              <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                <TextInput
                  className="text-slate-800 font-ibm-bold text-sm h-11"
                  placeholderTextColor="#a0aec0"
                  value={shopName}
                  onChangeText={setShopName}
                />
              </View>
            </View>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-2">หมวดหมู่สินค้าหลัก</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {CATEGORIES.map((c) => (
                  <TouchableOpacity
                    key={c}
                    onPress={() => setCategory(c)}
                    className={`px-3.5 py-2 rounded-full border mr-2 ${
                      category === c ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'
                    }`}
                  >
                    <Text className={`text-xs font-ibm-bold ${category === c ? 'text-white' : 'text-slate-600'}`}>{c}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">รายละเอียดร้านค้า</Text>
              <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2.5">
                <TextInput
                  className="text-slate-800 font-ibm-bold text-sm p-0"
                  placeholderTextColor="#a0aec0"
                  value={description}
                  onChangeText={setDescription}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                />
              </View>
            </View>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ที่อยู่ร้านค้า <Text className="text-red-500">*</Text></Text>
              <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2.5">
                <TextInput
                  className="text-slate-800 font-ibm-bold text-sm p-0"
                  placeholderTextColor="#a0aec0"
                  value={address}
                  onChangeText={setAddress}
                  multiline
                  numberOfLines={2}
                  textAlignVertical="top"
                />
              </View>
            </View>

            <View className="flex-row">
              <View className="flex-1 mr-2">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">อายุ <Text className="text-red-500">*</Text></Text>
                <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                  <TextInput
                    className="text-slate-800 font-ibm-bold text-sm h-11"
                    placeholderTextColor="#a0aec0"
                    value={age}
                    onChangeText={setAge}
                    keyboardType="number-pad"
                  />
                </View>
              </View>
              <View className="flex-1 ml-2">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">จำนวนสมาชิกร่วมทำ <Text className="text-red-500">*</Text></Text>
                <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                  <TextInput
                    className="text-slate-800 font-ibm-bold text-sm h-11"
                    placeholderTextColor="#a0aec0"
                    value={memberCount}
                    onChangeText={setMemberCount}
                    keyboardType="number-pad"
                  />
                </View>
              </View>
            </View>
          </View>

          <TouchableOpacity
            onPress={handleSave}
            disabled={isSaving}
            className="bg-[#6b9649] rounded-xl py-3.5 items-center justify-center active:bg-[#587d3c] mt-4"
          >
            {isSaving ? <ActivityIndicator size="small" color="#ffffff" /> : (
              <Text className="text-base font-ibm-bold text-white">บันทึกการเปลี่ยนแปลง</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}
