import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { getSession } from '../../../../lib/session';
import { supabase, uploadLocalFile, MAX_IMAGE_BYTES } from '../../../../lib/supabase';
import { parseIntStrict } from '../../../../lib/validate';

const CATEGORIES = ['ผัก', 'ผลไม้', 'ธัญพืช', 'สมุนไพร', 'ไข่/นม', 'ต้นกล้า', 'ปุ๋ย', 'เครื่องมือ', 'แปรรูป', 'อื่นๆ'];

type ShopStatus = 'pending' | 'approved' | 'rejected';

type PickedAsset = { uri: string; mimeType?: string | null };

function DocumentPicker({
  label,
  hint,
  required,
  uri,
  onPick,
}: {
  label: string;
  hint: string;
  required: boolean;
  uri: string | null;
  onPick: () => void;
}) {
  return (
    <View className="mb-4">
      <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">
        {label} {required && <Text className="text-red-500">*</Text>}
      </Text>
      <TouchableOpacity
        onPress={onPick}
        className="bg-[#f5f6f4] rounded-xl border border-dashed border-slate-300 overflow-hidden"
      >
        {uri ? (
          <Image source={{ uri }} style={{ width: '100%', height: 160 }} resizeMode="cover" />
        ) : (
          <View className="items-center justify-center py-6">
            <FontAwesome name="id-card-o" size={26} color="#b1c2a3" />
            <Text className="text-xs font-ibm-bold text-[#5b8c4d] mt-2">แตะเพื่อแนบไฟล์รูปภาพ</Text>
            <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5 px-4 text-center">{hint}</Text>
          </View>
        )}
      </TouchableOpacity>
    </View>
  );
}

export default function ApplyShopScreen() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);

  const [shopName, setShopName] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [age, setAge] = useState('');
  const [memberCount, setMemberCount] = useState('');

  const [idCardAsset, setIdCardAsset] = useState<PickedAsset | null>(null);
  const [farmerRegAsset, setFarmerRegAsset] = useState<PickedAsset | null>(null);
  const [selfieAsset, setSelfieAsset] = useState<PickedAsset | null>(null);

  const [existingIdCardUrl, setExistingIdCardUrl] = useState<string | null>(null);
  const [existingSelfieUrl, setExistingSelfieUrl] = useState<string | null>(null);
  const [existingFarmerRegUrl, setExistingFarmerRegUrl] = useState<string | null>(null);

  const [status, setStatus] = useState<ShopStatus | null>(null);
  const [rejectReason, setRejectReason] = useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoadError, setHasLoadError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchShop = useCallback(async () => {
    setIsLoading(true);
    setHasLoadError(false);
    try {
      const session = await getSession();
      if (!session) {
        router.replace('/login');
        return;
      }
      setUserId(session.userId);

      const { data: shop, error } = await supabase
        .from('shops')
        .select(
          'shop_name, category, description, address, age, member_count, status, reason, id_card_url, selfie_url, farmer_registration_url'
        )
        .eq('user_id', Number(session.userId))
        .maybeSingle();

      if (error) {
        setHasLoadError(true);
        return;
      }

      if (shop) {
        if (shop.status === 'approved') {
          router.replace('/account/open-shop/manage');
          return;
        }
        setShopName(shop.shop_name || '');
        setCategory(shop.category || '');
        setDescription(shop.description || '');
        setAddress(shop.address || '');
        setAge(shop.age ? String(shop.age) : '');
        setMemberCount(shop.member_count ? String(shop.member_count) : '');
        setStatus(shop.status);
        setRejectReason(shop.reason || undefined);
        setExistingIdCardUrl(shop.id_card_url || null);
        setExistingSelfieUrl(shop.selfie_url || null);
        setExistingFarmerRegUrl(shop.farmer_registration_url || null);
      } else {
        setStatus(null);
      }
    } catch (error) {
      console.error('ดึงข้อมูลร้านค้าล้มเหลว:', error);
      setHasLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      fetchShop();
    }, [fetchShop])
  );

  const pickDocument = async (setter: (asset: PickedAsset) => void) => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.6,
    });
    if (!result.canceled) {
      const asset = result.assets[0];
      setter({ uri: asset.uri, mimeType: asset.mimeType });
    }
  };

  const handleSubmit = async () => {
    if (status === 'pending') {
      return;
    }
    if (!userId) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    if (!shopName.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อร้านค้า');
      return;
    }
    if (!idCardAsset && !existingIdCardUrl) {
      Alert.alert('แจ้งเตือน', 'กรุณาแนบสำเนาบัตรประชาชน (จำเป็นสำหรับการยืนยันตัวตน)');
      return;
    }
    if (!selfieAsset && !existingSelfieUrl) {
      Alert.alert('แจ้งเตือน', 'กรุณาแนบภาพถ่ายหน้าตัวเอง (จำเป็นสำหรับการยืนยันตัวตน)');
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
    let memberCountValue = 1;
    if (memberCount.trim()) {
      const parsed = parseIntStrict(memberCount, { min: 1, max: 10000 });
      if (parsed === null) {
        Alert.alert('แจ้งเตือน', 'กรุณากรอกจำนวนสมาชิกให้ถูกต้อง (1-10000)');
        return;
      }
      memberCountValue = parsed;
    }

    setIsSubmitting(true);
    try {
      const [idCardUrl, selfieUrl, farmerRegUrl] = await Promise.all([
        idCardAsset
          ? uploadLocalFile(idCardAsset.uri, 'shops', idCardAsset.mimeType, { maxBytes: MAX_IMAGE_BYTES })
          : Promise.resolve(existingIdCardUrl),
        selfieAsset
          ? uploadLocalFile(selfieAsset.uri, 'shops', selfieAsset.mimeType, { maxBytes: MAX_IMAGE_BYTES })
          : Promise.resolve(existingSelfieUrl),
        farmerRegAsset
          ? uploadLocalFile(farmerRegAsset.uri, 'shops', farmerRegAsset.mimeType, { maxBytes: MAX_IMAGE_BYTES })
          : Promise.resolve(existingFarmerRegUrl),
      ]);

      const { error } = await supabase.from('shops').upsert(
        {
          user_id: Number(userId),
          shop_name: shopName.trim(),
          category: category || null,
          description: description.trim() || null,
          address: address.trim(),
          age: ageValue,
          member_count: memberCountValue,
          id_card_url: idCardUrl,
          selfie_url: selfieUrl,
          farmer_registration_url: farmerRegUrl,
          status: 'pending',
          reason: null,
        },
        { onConflict: 'user_id' }
      );

      if (error) {
        throw new Error('ส่งใบสมัครไม่สำเร็จ');
      }

      setStatus('pending');
      setRejectReason(undefined);
      Alert.alert('ส่งใบสมัครสำเร็จ', 'ทีมงานจะตรวจสอบเอกสารและแจ้งผลกลับไปครับ', [
        { text: 'ตกลง', onPress: () => (router.canGoBack() ? router.back() : router.replace('/account')) },
      ]);
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถส่งใบสมัครได้');
    } finally {
      setIsSubmitting(false);
    }
  };

  const showForm = status === null || status === 'rejected';

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">สมัครเปิดร้านค้า</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : hasLoadError ? (
        <View className="items-center mt-10 px-8">
          <Text className="text-sm font-ibm-bold text-slate-600 text-center mb-4">
            ไม่สามารถดึงข้อมูลร้านค้าได้ กรุณาลองใหม่อีกครั้ง
          </Text>
          <TouchableOpacity onPress={fetchShop} className="bg-[#5b8c4d] rounded-xl px-6 py-3 active:bg-[#4a733e]">
            <Text className="text-sm font-ibm-bold text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1 p-4" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>

          {status === 'pending' && (
            <View className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-4 flex-row items-center">
              <FontAwesome name="clock-o" size={18} color="#d97706" />
              <Text className="text-xs font-ibm-bold text-amber-700 ml-2.5 flex-1">
                ใบสมัครของคุณอยู่ระหว่างรอการตรวจสอบจากแอดมิน
              </Text>
            </View>
          )}
          {status === 'rejected' && (
            <View className="bg-red-50 border border-red-200 rounded-xl p-4 mb-4">
              <View className="flex-row items-center">
                <FontAwesome name="times-circle" size={18} color="#dc2626" />
                <Text className="text-xs font-ibm-bold text-red-700 ml-2.5">ใบสมัครไม่ได้รับการอนุมัติ</Text>
              </View>
              {rejectReason && (
                <Text className="text-[11px] font-ibm-bold text-red-500 mt-1.5 ml-[26px]">เหตุผล: {rejectReason}</Text>
              )}
              <Text className="text-[11px] font-ibm-bold text-slate-500 mt-1.5 ml-[26px]">แก้ไขข้อมูลด้านล่างแล้วส่งใหม่ได้เลยครับ</Text>
            </View>
          )}

          <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
            <Text className="text-sm font-ibm-bold text-slate-800 mb-4 border-b border-slate-100 pb-2">
              รายละเอียดร้านค้า
            </Text>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ชื่อร้านค้า <Text className="text-red-500">*</Text></Text>
              <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                <TextInput
                  className="text-slate-800 font-ibm-bold text-sm h-11"
                  placeholder="เช่น สวนผักอินทรีย์ของพีค"
                  placeholderTextColor="#a0aec0"
                  value={shopName}
                  onChangeText={setShopName}
                  editable={showForm}
                />
              </View>
            </View>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-2">หมวดหมู่สินค้าหลัก</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {CATEGORIES.map((c) => (
                  <TouchableOpacity
                    key={c}
                    onPress={() => showForm && setCategory(c)}
                    className={`px-3.5 py-2 rounded-full border mr-2 ${
                      category === c ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'
                    }`}
                  >
                    <Text className={`text-xs font-ibm-bold ${category === c ? 'text-white' : 'text-slate-600'}`}>
                      {c}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">รายละเอียดร้านค้า</Text>
              <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2.5">
                <TextInput
                  className="text-slate-800 font-ibm-bold text-sm p-0"
                  placeholder="แนะนำร้านค้าของคุณสั้นๆ"
                  placeholderTextColor="#a0aec0"
                  value={description}
                  onChangeText={setDescription}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                  editable={showForm}
                />
              </View>
            </View>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ที่อยู่ร้านค้า <Text className="text-red-500">*</Text></Text>
              <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2.5">
                <TextInput
                  className="text-slate-800 font-ibm-bold text-sm p-0"
                  placeholder="บ้านเลขที่ ตำบล อำเภอ จังหวัด"
                  placeholderTextColor="#a0aec0"
                  value={address}
                  onChangeText={setAddress}
                  multiline
                  numberOfLines={2}
                  textAlignVertical="top"
                  editable={showForm}
                />
              </View>
            </View>

            <View className="flex-row">
              <View className="flex-1 mr-2">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">อายุ <Text className="text-red-500">*</Text></Text>
                <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                  <TextInput
                    className="text-slate-800 font-ibm-bold text-sm h-11"
                    placeholder="เช่น 35"
                    placeholderTextColor="#a0aec0"
                    value={age}
                    onChangeText={setAge}
                    keyboardType="number-pad"
                    editable={showForm}
                  />
                </View>
              </View>
              <View className="flex-1 ml-2">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">จำนวนสมาชิกร่วมทำ</Text>
                <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                  <TextInput
                    className="text-slate-800 font-ibm-bold text-sm h-11"
                    placeholder="เช่น 3"
                    placeholderTextColor="#a0aec0"
                    value={memberCount}
                    onChangeText={setMemberCount}
                    keyboardType="number-pad"
                    editable={showForm}
                  />
                </View>
              </View>
            </View>
          </View>

          <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
            <Text className="text-sm font-ibm-bold text-slate-800 mb-1 border-b border-slate-100 pb-2">
              เอกสารยืนยันตัวตน
            </Text>
            <Text className="text-[11px] font-ibm-bold text-slate-400 mt-2 mb-3">
              จำเป็นสำหรับการเปิดร้านค้าออนไลน์ เพื่อยืนยันตัวตนผู้ขายและป้องกันการฉ้อโกง
            </Text>

            <DocumentPicker
              label="ภาพถ่ายหน้าตัวเอง"
              hint="ถ่ายรูปหน้าตรงให้เห็นใบหน้าชัดเจนเพื่อยืนยันตัวตน"
              required
              uri={selfieAsset?.uri || existingSelfieUrl}
              onPick={() => showForm && pickDocument(setSelfieAsset)}
            />
            <DocumentPicker
              label="สำเนาบัตรประชาชน"
              hint="ถ่ายรูปหรือแนบไฟล์บัตรประชาชนให้เห็นข้อมูลชัดเจน"
              required
              uri={idCardAsset?.uri || existingIdCardUrl}
              onPick={() => showForm && pickDocument(setIdCardAsset)}
            />
            <DocumentPicker
              label="ทะเบียนเกษตรกร / เอกสารรับรองแหล่งผลิต"
              hint="แนบได้ถ้ามี ช่วยให้ร้านค้าของคุณน่าเชื่อถือมากขึ้น"
              required={false}
              uri={farmerRegAsset?.uri || existingFarmerRegUrl}
              onPick={() => showForm && pickDocument(setFarmerRegAsset)}
            />
          </View>

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={isSubmitting || status === 'pending'}
            className={`rounded-xl py-3.5 items-center justify-center ${
              status === 'pending' ? 'bg-slate-300' : 'bg-[#6b9649] active:bg-[#587d3c]'
            }`}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text className="text-base font-ibm-bold text-white">
                {status === 'pending'
                  ? 'รอการตรวจสอบ'
                  : status === 'rejected'
                  ? 'ส่งใบสมัครใหม่'
                  : 'ส่งใบสมัครเปิดร้านค้า'}
              </Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}
