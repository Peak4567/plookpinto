import { FontAwesome } from '@expo/vector-icons';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../../context/AuthContext';
import { toThaiMessage } from '../../../../lib/errors';
import { getMyShop } from '../../../../lib/api/seller';
import { supabase } from '../../../../lib/supabase';
import { parseIntStrict } from '../../../../lib/validate';

const CATEGORIES = ['ผัก', 'ผลไม้', 'ธัญพืช', 'สมุนไพร', 'ไข่/นม', 'ต้นกล้า', 'ปุ๋ย', 'เครื่องมือ', 'แปรรูป', 'อื่นๆ'];

export default function EditShopScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const [shopId, setShopId] = useState<number | null>(null);

  const [shopName, setShopName] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [age, setAge] = useState<number | null>(null);
  const [memberCount, setMemberCount] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (status !== 'signedIn') return;
      const fetchShop = async () => {
        try {
          const shopInfo = await getMyShop();
          if (!shopInfo || shopInfo.shop.status !== 'approved') {
            Alert.alert('แจ้งเตือน', 'คุณยังไม่มีร้านค้าที่ได้รับการอนุมัติ');
            router.replace('/account/open-shop');
            return;
          }

          setShopId(shopInfo.shop.id);
          setShopName(shopInfo.shop.shop_name || '');
          setCategory(shopInfo.shop.category || '');
          setDescription(shopInfo.shop.description || '');
          setAddress(shopInfo.shop.address || '');
          setAge(shopInfo.shop.age ?? null);
          setMemberCount(shopInfo.shop.member_count ? String(shopInfo.shop.member_count) : '');
        } catch (error) {
          console.error('ดึงข้อมูลร้านค้าล้มเหลว:', error);
          Alert.alert('ผิดพลาด', toThaiMessage(error));
          router.back();
        } finally {
          setIsLoading(false);
        }
      };

      setIsLoading(true);
      fetchShop();
    }, [router, status])
  );

  if (status === 'loading') {
    return (
      <View className="flex-1 bg-[#f8f9fa] items-center justify-center">
        <ActivityIndicator size="small" color="#5b8c4d" />
      </View>
    );
  }
  if (status === 'signedOut') {
    return <Redirect href="/login" />;
  }

  const handleSave = async () => {
    if (!shopId) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลร้านค้า กรุณาลองใหม่อีกครั้ง');
      return;
    }
    if (!shopName.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อร้านค้า');
      return;
    }
    let memberCountValue: number | null = null;
    if (memberCount.trim()) {
      memberCountValue = parseIntStrict(memberCount, { min: 1, max: 10000 });
      if (memberCountValue === null) {
        Alert.alert('แจ้งเตือน', 'กรุณากรอกจำนวนสมาชิกให้ถูกต้อง (1-10000)');
        return;
      }
    }

    setIsSaving(true);
    try {
      // Note (D "shops" row): the owner's UPDATE grant covers shop_name/category/description/
      // address/member_count only — `age` can only be set via `submit_shop_application` at
      // application time, so it is intentionally not editable here.
      const { data, error } = await supabase
        .from('shops')
        .update({
          shop_name: shopName.trim(),
          category: category || null,
          description: description.trim() || null,
          address: address.trim() || null,
          member_count: memberCountValue,
        })
        .eq('id', shopId)
        .select('id');

      if (error || !data || data.length === 0) {
        throw new Error('บันทึกข้อมูลไม่สำเร็จ');
      }

      Alert.alert('สำเร็จ', 'แก้ไขข้อมูลร้านค้าเรียบร้อยแล้ว', [{ text: 'ตกลง', onPress: () => router.back() }]);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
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
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ที่อยู่ร้านค้า</Text>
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
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">อายุ</Text>
                <View className="bg-slate-100 rounded-xl border border-slate-200 px-3 h-11 justify-center">
                  <Text className="text-slate-500 font-ibm-bold text-sm">{age ? `${age} ปี` : 'ไม่ระบุ'}</Text>
                </View>
              </View>
              <View className="flex-1 ml-2">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">จำนวนสมาชิกร่วมทำ</Text>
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
            <Text className="text-[10px] font-ibm-bold text-slate-400 mt-1.5">
              แก้ไขอายุได้เฉพาะตอนส่งใบสมัครเปิดร้านใหม่เท่านั้น
            </Text>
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
