import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { callRpc } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase } from '../../../../lib/supabase';
import { parseIntStrict } from '../../../../lib/validate';

import { colors } from '../../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../../components/ui';
interface ShopRow {
  id: number;
  shop_name: string | null;
  category: string | null;
  description: string | null;
  address: string | null;
  age: number | null;
  member_count: number | null;
}

const CATEGORIES = ['ผัก', 'ผลไม้', 'ธัญพืช', 'สมุนไพร', 'ไข่/นม', 'ต้นกล้า', 'ปุ๋ย', 'เครื่องมือ', 'แปรรูป', 'อื่นๆ'];

export default function EditShopScreen() {
  const router = useRouter();
  const { ready } = useRequireAuth();
  const [shopId, setShopId] = useState<number | null>(null);

  const [shopName, setShopName] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [age, setAge] = useState('');
  const [memberCount, setMemberCount] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      try {
        const shop = await callRpc<ShopRow | null>('get_my_shop');
        if (cancelled || !shop) return;
        setShopId(shop.id);
        setShopName(shop.shop_name || '');
        setCategory(shop.category || '');
        setDescription(shop.description || '');
        setAddress(shop.address || '');
        setAge(shop.age ? String(shop.age) : '');
        setMemberCount(shop.member_count ? String(shop.member_count) : '');
      } catch (error) {
        console.error('ดึงข้อมูลร้านค้าล้มเหลว:', error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready]);

  const handleSave = async () => {
    if (shopId == null) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    if (!shopName.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อร้านค้า');
      return;
    }
    const ageValue = age.trim() ? parseIntStrict(age, { min: 18, max: 120 }) : null;
    if (age.trim() && ageValue === null) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกอายุให้ถูกต้อง (18-120 ปี)');
      return;
    }
    const memberValue = memberCount.trim() ? parseIntStrict(memberCount, { min: 1, max: 10000 }) : null;
    if (memberCount.trim() && memberValue === null) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกจำนวนสมาชิกให้ถูกต้อง (1-10000)');
      return;
    }

    setIsSaving(true);
    try {
      // RLS: own shop only; status/reason/age/documents are not updatable by the owner (design D shops).
      const { data: updated, error } = await supabase
        .from('shops')
        .update({
          shop_name: shopName.trim(),
          category: category || null,
          description: description.trim() || null,
          address: address.trim() || null,
          member_count: memberValue,
        })
        .eq('id', shopId)
        .select('id')
        .maybeSingle();

      if (error || !updated) {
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
    <View className="flex-1 bg-page">
      <ScreenHeader title={'แก้ไขร้านค้า'}/>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1 p-4" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }}>
          <View className="bg-white rounded-card border border-line p-4">
            <View className="mb-4">
              <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">ชื่อร้านค้า <Text className="text-sale">*</Text></Text>
              <View className="bg-page rounded-card border border-line px-3">
                <TextInput
                  className="text-ink font-kanit-medium text-body h-11"
                  placeholderTextColor={colors.ink4}
                  value={shopName}
                  onChangeText={setShopName}
                />
              </View>
            </View>

            <View className="mb-4">
              <Text className="text-small font-kanit-medium text-ink-3 mb-2">หมวดหมู่สินค้าหลัก</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {CATEGORIES.map((c) => (
                  <TouchableOpacity
                    key={c}
                    onPress={() => setCategory(c)}
                    className={`px-3.5 py-2 rounded-full border mr-2 ${
                      category === c ? 'bg-brand border-brand' : 'bg-white border-line'
                    }`}
                  >
                    <Text className={`text-small font-kanit-medium ${category === c ? 'text-white' : 'text-ink-2'}`}>{c}</Text>
                  </TouchableOpacity>
                ))}
                <DoodleFill />
              </ScrollView>
            </View>

            <View className="mb-4">
              <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">รายละเอียดร้านค้า</Text>
              <View className="bg-page rounded-card border border-line px-3 py-2.5">
                <TextInput
                  className="text-ink font-kanit-medium text-body p-0"
                  placeholderTextColor={colors.ink4}
                  value={description}
                  onChangeText={setDescription}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                />
              </View>
            </View>

            <View className="mb-4">
              <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">ที่อยู่ร้านค้า</Text>
              <View className="bg-page rounded-card border border-line px-3 py-2.5">
                <TextInput
                  className="text-ink font-kanit-medium text-body p-0"
                  placeholderTextColor={colors.ink4}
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
                <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">อายุ</Text>
                <View className="bg-page rounded-card border border-line px-3">
                  <TextInput
                    className="text-ink font-kanit-medium text-body h-11"
                    placeholderTextColor={colors.ink4}
                    value={age}
                    editable={false}
                    keyboardType="number-pad"
                  />
                </View>
              </View>
              <View className="flex-1 ml-2">
                <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">จำนวนสมาชิกร่วมทำ</Text>
                <View className="bg-page rounded-card border border-line px-3">
                  <TextInput
                    className="text-ink font-kanit-medium text-body h-11"
                    placeholderTextColor={colors.ink4}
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
            className="bg-brand rounded-card py-3.5 items-center justify-center active:bg-brand mt-4"
          >
            {isSaving ? <ActivityIndicator size="small" color={colors.card} /> : (
              <Text className="text-title font-kanit-medium text-white">บันทึกการเปลี่ยนแปลง</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}
