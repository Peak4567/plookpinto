import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Redirect, useFocusEffect, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MarkdownView } from '../../../../components/MarkdownView';
import { useAuth } from '../../../../context/AuthContext';
import { acceptLegalDocuments, getCurrentLegalDocuments, type LegalDocument } from '../../../../lib/api/legal';
import { ApiError } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { prepareImage } from '../../../../lib/image';
import { getMyShop, submitShopApplication } from '../../../../lib/api/seller';
import { uploadPrivateFile } from '../../../../lib/supabase';
import { parseIntStrict } from '../../../../lib/validate';
import type { MyShop, ShopDocumentInput } from '../../../../types/api';

const CATEGORIES = ['ผัก', 'ผลไม้', 'ธัญพืช', 'สมุนไพร', 'ไข่/นม', 'ต้นกล้า', 'ปุ๋ย', 'เครื่องมือ', 'แปรรูป', 'อื่นๆ'];

type DocType = ShopDocumentInput['doc_type'];
type PickedAsset = { uri: string; mimeType?: string | null };

function DocumentPicker({
  label,
  hint,
  required,
  localUri,
  hasExisting,
  onPick,
  disabled,
}: {
  label: string;
  hint: string;
  required: boolean;
  localUri: string | null;
  hasExisting: boolean;
  onPick: () => void;
  disabled: boolean;
}) {
  return (
    <View className="mb-4">
      <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">
        {label} {required && <Text className="text-red-500">*</Text>}
      </Text>
      <TouchableOpacity
        onPress={onPick}
        disabled={disabled}
        className="bg-[#f5f6f4] rounded-xl border border-dashed border-slate-300 overflow-hidden"
      >
        {localUri ? (
          <Image source={{ uri: localUri }} style={{ width: '100%', height: 160 }} resizeMode="cover" />
        ) : hasExisting ? (
          <View className="items-center justify-center py-6">
            <FontAwesome name="check-circle" size={26} color="#5b8c4d" />
            <Text className="text-xs font-ibm-bold text-[#5b8c4d] mt-2">อัปโหลดไว้แล้ว (แตะเพื่อเปลี่ยนไฟล์)</Text>
          </View>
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
  const { status } = useAuth();

  const [shopName, setShopName] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [age, setAge] = useState('');
  const [memberCount, setMemberCount] = useState('');

  const [idCardAsset, setIdCardAsset] = useState<PickedAsset | null>(null);
  const [farmerRegAsset, setFarmerRegAsset] = useState<PickedAsset | null>(null);
  const [selfieAsset, setSelfieAsset] = useState<PickedAsset | null>(null);

  const [existingDocs, setExistingDocs] = useState<Record<DocType, string | null>>({
    id_card: null,
    selfie: null,
    farmer_registration: null,
  });

  const [shopStatus, setShopStatus] = useState<MyShop['status'] | null>(null);
  const [rejectReason, setRejectReason] = useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoadError, setHasLoadError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchShop = useCallback(async () => {
    setIsLoading(true);
    setHasLoadError(false);
    try {
      const info = await getMyShop();
      if (!info) {
        setShopStatus(null);
        return;
      }
      if (info.shop.status === 'approved') {
        router.replace('/account/open-shop/manage');
        return;
      }
      setShopName(info.shop.shop_name || '');
      setCategory(info.shop.category || '');
      setDescription(info.shop.description || '');
      setAddress(info.shop.address || '');
      setAge(info.shop.age ? String(info.shop.age) : '');
      setMemberCount(info.shop.member_count ? String(info.shop.member_count) : '');
      setShopStatus(info.shop.status);
      setRejectReason(info.shop.reason || undefined);

      const docsByType: Record<DocType, string | null> = { id_card: null, selfie: null, farmer_registration: null };
      for (const doc of info.documents) {
        if (doc.doc_type === 'id_card' || doc.doc_type === 'selfie' || doc.doc_type === 'farmer_registration') {
          docsByType[doc.doc_type] = doc.storage_path;
        }
      }
      setExistingDocs(docsByType);
    } catch (error) {
      console.error('ดึงข้อมูลร้านค้าล้มเหลว:', error);
      setHasLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      if (status === 'signedIn') fetchShop();
    }, [fetchShop, status])
  );

  // --- MOU (seller_mou, DESIGN-V3 C.1 / E.4): must be read to the end and ticked before submit.
  const [mou, setMou] = useState<LegalDocument | null>(null);
  const [mouLoading, setMouLoading] = useState(true);
  const [mouError, setMouError] = useState(false);
  const [mouExpanded, setMouExpanded] = useState(false);
  const [mouReadToEnd, setMouReadToEnd] = useState(false);
  const [mouTicked, setMouTicked] = useState(false);
  const [mouViewportH, setMouViewportH] = useState(0);
  const [mouContentH, setMouContentH] = useState(0);
  const [consentError, setConsentError] = useState<string | null>(null);

  const loadMou = useCallback(async () => {
    setMouLoading(true);
    setMouError(false);
    try {
      const docs = await getCurrentLegalDocuments({ p_doc_types: ['seller_mou'] });
      const current = docs.find((d) => d.doc_type === 'seller_mou') ?? null;
      setMou(current);
      setMouReadToEnd(false);
      setMouTicked(false);
    } catch {
      setMou(null);
      setMouError(true);
    } finally {
      setMouLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMou();
  }, [loadMou]);

  // A short MOU fits the box entirely: count it as read once it is rendered.
  useEffect(() => {
    if (mouExpanded && mouViewportH > 0 && mouContentH > 0 && mouContentH <= mouViewportH + 4) {
      setMouReadToEnd(true);
    }
  }, [mouExpanded, mouViewportH, mouContentH]);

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

  const pickDocument = async (setter: (asset: PickedAsset) => void) => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
    });
    if (!result.canceled) {
      const asset = result.assets[0];
      setter({ uri: asset.uri, mimeType: asset.mimeType });
    }
  };

  const handleSubmit = async () => {
    if (shopStatus === 'pending') return;
    setConsentError(null);
    if (!mou || !mouTicked) {
      Alert.alert('แจ้งเตือน', 'กรุณาอ่านและยอมรับบันทึกข้อตกลง (MOU) สำหรับผู้ขายก่อนส่งใบสมัคร');
      return;
    }
    if (!shopName.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อร้านค้า');
      return;
    }
    if (!idCardAsset && !existingDocs.id_card) {
      Alert.alert('แจ้งเตือน', 'กรุณาแนบสำเนาบัตรประชาชน (จำเป็นสำหรับการยืนยันตัวตน)');
      return;
    }
    if (!selfieAsset && !existingDocs.selfie) {
      Alert.alert('แจ้งเตือน', 'กรุณาแนบภาพถ่ายหน้าตัวเอง (จำเป็นสำหรับการยืนยันตัวตน)');
      return;
    }
    let ageValue: number | null = null;
    if (age.trim()) {
      ageValue = parseIntStrict(age, { min: 18, max: 120 });
      if (ageValue === null) {
        Alert.alert('แจ้งเตือน', 'กรุณากรอกอายุให้ถูกต้อง (18-120 ปี)');
        return;
      }
    }
    let memberCountValue: number | null = null;
    if (memberCount.trim()) {
      memberCountValue = parseIntStrict(memberCount, { min: 1, max: 10000 });
      if (memberCountValue === null) {
        Alert.alert('แจ้งเตือน', 'กรุณากรอกจำนวนสมาชิกให้ถูกต้อง (1-10000)');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      // Record the MOU acceptance (version from the contract) before the application itself.
      await acceptLegalDocuments({
        p_items: [{ doc_type: 'seller_mou', version: mou.version }],
        p_source: 'shop_apply',
      });

      const uploadDoc = async (
        asset: PickedAsset | null,
        existingPath: string | null
      ): Promise<string | null> => {
        if (!asset) return existingPath;
        const prepared = await prepareImage(asset.uri, 'document');
        const { path } = await uploadPrivateFile(prepared.uri, 'shop-docs', prepared.mimeType);
        return path;
      };

      const [idCardPath, selfiePath, farmerRegPath] = await Promise.all([
        uploadDoc(idCardAsset, existingDocs.id_card),
        uploadDoc(selfieAsset, existingDocs.selfie),
        uploadDoc(farmerRegAsset, existingDocs.farmer_registration),
      ]);

      const documents: ShopDocumentInput[] = [];
      if (idCardPath) documents.push({ doc_type: 'id_card', storage_path: idCardPath });
      if (selfiePath) documents.push({ doc_type: 'selfie', storage_path: selfiePath });
      if (farmerRegPath) documents.push({ doc_type: 'farmer_registration', storage_path: farmerRegPath });

      await submitShopApplication({
        p_shop: {
          shop_name: shopName.trim(),
          category: category || undefined,
          description: description.trim() || undefined,
          address: address.trim() || undefined,
          age: ageValue ?? undefined,
          member_count: memberCountValue ?? undefined,
        },
        p_documents: documents,
      });

      setShopStatus('pending');
      setRejectReason(undefined);
      Alert.alert('ส่งใบสมัครสำเร็จ', 'ทีมงานจะตรวจสอบเอกสารและแจ้งผลกลับไปครับ', [
        { text: 'ตกลง', onPress: () => (router.canGoBack() ? router.back() : router.replace('/account')) },
      ]);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CONSENT_OUTDATED') {
        // A newer MOU was published while the form was open: re-read it and ask to tick again.
        setMouTicked(false);
        setMouReadToEnd(false);
        setMouExpanded(true);
        loadMou();
        setConsentError(toThaiMessage(error));
      } else if (error instanceof ApiError && error.code === 'CONSENT_REQUIRED') {
        setConsentError(toThaiMessage(error));
      } else {
        Alert.alert('ผิดพลาด', toThaiMessage(error));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const showForm = shopStatus === null || shopStatus === 'rejected';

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

          {shopStatus === 'pending' && (
            <View className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-4 flex-row items-center">
              <FontAwesome name="clock-o" size={18} color="#d97706" />
              <Text className="text-xs font-ibm-bold text-amber-700 ml-2.5 flex-1">
                ใบสมัครของคุณอยู่ระหว่างรอการตรวจสอบจากแอดมิน
              </Text>
            </View>
          )}
          {shopStatus === 'rejected' && (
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
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ที่อยู่ร้านค้า</Text>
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
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">อายุ</Text>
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
              จำเป็นสำหรับการเปิดร้านค้าออนไลน์ เพื่อยืนยันตัวตนผู้ขายและป้องกันการฉ้อโกง ไฟล์เอกสารจะถูกเก็บเป็นความลับ
            </Text>

            <DocumentPicker
              label="ภาพถ่ายหน้าตัวเอง"
              hint="ถ่ายรูปหน้าตรงให้เห็นใบหน้าชัดเจนเพื่อยืนยันตัวตน"
              required
              localUri={selfieAsset?.uri ?? null}
              hasExisting={!!existingDocs.selfie}
              onPick={() => pickDocument(setSelfieAsset)}
              disabled={!showForm}
            />
            <DocumentPicker
              label="สำเนาบัตรประชาชน"
              hint="ถ่ายรูปหรือแนบไฟล์บัตรประชาชนให้เห็นข้อมูลชัดเจน"
              required
              localUri={idCardAsset?.uri ?? null}
              hasExisting={!!existingDocs.id_card}
              onPick={() => pickDocument(setIdCardAsset)}
              disabled={!showForm}
            />
            <DocumentPicker
              label="ทะเบียนเกษตรกร / เอกสารรับรองแหล่งผลิต"
              hint="แนบได้ถ้ามี ช่วยให้ร้านค้าของคุณน่าเชื่อถือมากขึ้น"
              required={false}
              localUri={farmerRegAsset?.uri ?? null}
              hasExisting={!!existingDocs.farmer_registration}
              onPick={() => pickDocument(setFarmerRegAsset)}
              disabled={!showForm}
            />
          </View>

          {showForm && (
            <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
              <Text className="text-sm font-ibm-bold text-slate-800 mb-1 border-b border-slate-100 pb-2">
                บันทึกข้อตกลง (MOU) ผู้ขาย
              </Text>

              {mouLoading ? (
                <View className="items-center py-4">
                  <ActivityIndicator size="small" color="#5b8c4d" />
                </View>
              ) : mouError || !mou ? (
                <View className="items-center py-4">
                  <Text className="text-xs font-ibm-bold text-red-500 text-center">โหลด MOU ไม่สำเร็จ</Text>
                  <TouchableOpacity onPress={loadMou} className="mt-2 py-1">
                    <Text className="text-xs font-ibm-bold text-[#5b8c4d]">ลองใหม่</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View className="mt-3">
                  <TouchableOpacity
                    onPress={() => setMouExpanded((v) => !v)}
                    className="flex-row items-center justify-between bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2.5"
                  >
                    <Text className="text-xs font-ibm-bold text-slate-700 flex-1 pr-2">
                      {mouExpanded ? 'ซ่อนเนื้อหา MOU' : 'อ่าน MOU'} (เวอร์ชัน {mou.version})
                    </Text>
                    <FontAwesome name={mouExpanded ? 'chevron-up' : 'chevron-down'} size={12} color="#5b8c4d" />
                  </TouchableOpacity>

                  {mouExpanded && (
                    <View className="mt-2 border border-slate-200 rounded-xl bg-white overflow-hidden">
                      <ScrollView
                        style={{ maxHeight: 280 }}
                        nestedScrollEnabled
                        onLayout={(e) => setMouViewportH(e.nativeEvent.layout.height)}
                        onContentSizeChange={(_w, h) => setMouContentH(h)}
                        onScroll={(e) => {
                          const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
                          if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 24) {
                            setMouReadToEnd(true);
                          }
                        }}
                        scrollEventThrottle={100}
                        contentContainerStyle={{ padding: 12 }}
                      >
                        <MarkdownView source={mou.content_md} />
                      </ScrollView>
                    </View>
                  )}

                  {!mouReadToEnd && (
                    <Text className="text-[10px] font-ibm-bold text-slate-400 mt-2">
                      กรุณาอ่าน MOU จนจบก่อนจึงจะติ๊กยอมรับได้
                    </Text>
                  )}

                  <TouchableOpacity
                    onPress={() => setMouTicked((v) => !v)}
                    disabled={!mouReadToEnd || isSubmitting}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: mouTicked, disabled: !mouReadToEnd }}
                    className="flex-row items-start mt-3"
                  >
                    <FontAwesome
                      name={mouTicked ? 'check-square' : 'square-o'}
                      size={20}
                      color={mouReadToEnd ? (mouTicked ? '#5b8c4d' : '#94a3b8') : '#cbd5e1'}
                      style={{ marginTop: 1 }}
                    />
                    <Text
                      className={`flex-1 text-xs font-ibm-bold ml-2.5 leading-5 ${
                        mouReadToEnd ? 'text-slate-700' : 'text-slate-400'
                      }`}
                    >
                      ฉันยอมรับบันทึกข้อตกลง (MOU) สำหรับผู้ขาย (เวอร์ชัน {mou.version})
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity onPress={() => router.push('/legal/seller_mou' as Href)} className="mt-2 self-start py-1">
                    <Text className="text-xs font-ibm-bold text-[#5b8c4d] underline">อ่าน MOU ฉบับเต็ม</Text>
                  </TouchableOpacity>
                </View>
              )}

              {consentError && (
                <View className="bg-red-50 border border-red-200 rounded-xl p-3 mt-3">
                  <Text className="text-xs font-ibm-bold text-red-600">{consentError}</Text>
                </View>
              )}
            </View>
          )}

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={isSubmitting || shopStatus === 'pending' || !mou || !mouTicked}
            className={`rounded-xl py-3.5 items-center justify-center ${
              shopStatus === 'pending' || !mouTicked ? 'bg-slate-300' : 'bg-[#6b9649] active:bg-[#587d3c]'
            }`}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text className="text-base font-ibm-bold text-white">
                {shopStatus === 'pending'
                  ? 'รอการตรวจสอบ'
                  : shopStatus === 'rejected'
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
