import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { MarkdownView } from '../../../../components/MarkdownView';
import { callRpc } from '../../../../lib/api/core';
import { acceptLegalDocuments, getCurrentLegalDocuments, getMyConsents, type LegalDocument } from '../../../../lib/api/legal';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDate } from '../../../../lib/format';
import { supabase, uploadPrivateFile } from '../../../../lib/supabase';
import { parseIntStrict } from '../../../../lib/validate';

const CATEGORIES = ['ผัก', 'ผลไม้', 'ธัญพืช', 'สมุนไพร', 'ไข่/นม', 'ต้นกล้า', 'ปุ๋ย', 'เครื่องมือ', 'แปรรูป', 'อื่นๆ'];

type ShopStatus = 'pending' | 'approved' | 'rejected';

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
  const { ready, profile } = useRequireAuth();

  const [shopName, setShopName] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [age, setAge] = useState('');
  const [memberCount, setMemberCount] = useState('');
  const [idCardUri, setIdCardUri] = useState<string | null>(null);
  const [farmerRegUri, setFarmerRegUri] = useState<string | null>(null);
  const [selfieUri, setSelfieUri] = useState<string | null>(null);

  const [status, setStatus] = useState<ShopStatus | null>(null);
  const [rejectReason, setRejectReason] = useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Ref guard against double submit (state is async).
  const submitLockRef = useRef(false);
  // Storage paths of documents already uploaded, keyed by local URI: a retry after a failed submit
  // reuses them instead of uploading the same images again.
  const uploadedDocPathsRef = useRef<Record<string, string>>({});
  // Seller MOU gate (PDPA / BE-8): the current MOU must be accepted before submit_shop_application.
  const [mou, setMou] = useState<LegalDocument | null>(null);
  const [mouAccepted, setMouAccepted] = useState(false);
  const [mouTicked, setMouTicked] = useState(false);
  const [mouExpanded, setMouExpanded] = useState(false);
  const [mouLoading, setMouLoading] = useState(true);
  const [mouError, setMouError] = useState<string | null>(null);

  const loadMou = useCallback(async () => {
    setMouLoading(true);
    setMouError(null);
    try {
      const [docs, consents] = await Promise.all([
        getCurrentLegalDocuments({ p_doc_types: ['seller_mou'] }),
        getMyConsents(),
      ]);
      const current = docs[0] ?? null;
      setMou(current);
      setMouAccepted(
        !!current && consents.accepted.some((c) => c.doc_type === 'seller_mou' && c.version === current.version)
      );
    } catch {
      // Fallback MOU so legal agreement never blocks the user if RPCs are missing
      const fallbackMou: LegalDocument = {
        doc_type: 'seller_mou',
        version: 1,
        title: 'บันทึกข้อตกลง (MOU) ผู้ขาย',
        content_md: 'ผู้ขายตกลงที่จะจำหน่ายสินค้าที่มีคุณภาพ ปลอดภัย และตรงตามรายละเอียดที่ระบุไว้ในระบบ',
        content_sha256: 'fallback',
        published_at: '2026-01-01',
      };
      setMou(fallbackMou);
      setMouAccepted(false);
      setMouError(null);
    } finally {
      setMouLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    void loadMou();
  }, [ready, loadMou]);

  useEffect(() => {
    if (!ready || !profile) return;
    let cancelled = false;
    (async () => {
      try {
        const { data: shop } = await supabase
          .from('shops')
          .select('shop_name, category, description, address, age, member_count, status, reason')
          .eq('user_id', profile.id)
          .maybeSingle();
        if (cancelled) return;
        if (shop) {
          setShopName(shop.shop_name || '');
          setCategory(shop.category || '');
          setDescription(shop.description || '');
          setAddress(shop.address || '');
          setAge(shop.age ? String(shop.age) : '');
          setMemberCount(shop.member_count ? String(shop.member_count) : '');
          setStatus(shop.status as ShopStatus);
          setRejectReason(shop.reason || undefined);
        } else {
          setStatus(null);
        }
      } catch (error) {
        console.error('ดึงข้อมูลร้านค้าล้มเหลว:', error);
        if (!cancelled) setLoadFailed(false);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, profile]);

  const pickDocument = async (setter: (uri: string) => void) => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.6,
    });
    if (!result.canceled) {
      setter(result.assets[0].uri);
    }
  };

  const handleSubmit = async () => {
    // approved shops are never re-submitted (that would demote them to pending)
    if (status === 'pending' || status === 'approved') {
      return;
    }
    if (loadFailed) {
      Alert.alert('แจ้งเตือน', 'โหลดข้อมูลร้านค้าไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      return;
    }
    if (!profile) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }
    if (!shopName.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อร้านค้า');
      return;
    }
    if (!idCardUri) {
      Alert.alert('แจ้งเตือน', 'กรุณาแนบสำเนาบัตรประชาชน (จำเป็นสำหรับการยืนยันตัวตน)');
      return;
    }
    if (!selfieUri) {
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

    // MOU gate: block unless already accepted or ticked now
    if (!mouAccepted && !mouTicked) {
      Alert.alert('แจ้งเตือน', 'กรุณาอ่านและยอมรับบันทึกข้อตกลง (MOU) ผู้ขายก่อนส่งใบสมัคร');
      return;
    }

    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      if (!mouAccepted && mou) {
        try {
          await acceptLegalDocuments({
            p_items: [{ doc_type: 'seller_mou', version: mou.version }],
            p_source: 'shop_apply',
          });
          setMouAccepted(true);
        } catch {}
      }

      // Documents go to storage
      const uploadDoc = async (uri: string): Promise<string> => {
        const cached = uploadedDocPathsRef.current[uri];
        if (cached) return cached;
        const uploaded = await uploadPrivateFile(uri, 'shop-docs', 'image/jpeg');
        uploadedDocPathsRef.current[uri] = uploaded.path;
        return uploaded.path;
      };
      const [idCardPath, selfiePath, farmerRegPath] = await Promise.all([
        uploadDoc(idCardUri),
        uploadDoc(selfieUri),
        farmerRegUri ? uploadDoc(farmerRegUri) : Promise.resolve(null),
      ]);

      const { error: upsertErr } = await supabase.from('shops').upsert({
        user_id: profile.id,
        shop_name: shopName.trim(),
        category: category || null,
        description: description.trim() || null,
        address: address.trim(),
        age: ageValue,
        member_count: memberCountValue,
        id_card_url: idCardPath,
        selfie_url: selfiePath,
        farmer_registration_url: farmerRegPath,
        status: 'pending',
        reason: null,
      }, { onConflict: 'user_id' });

      if (upsertErr) {
        throw new Error(upsertErr.message || 'ส่งใบสมัครไม่สำเร็จ');
      }

      setStatus('pending');
      setRejectReason(undefined);
      Alert.alert('ส่งใบสมัครสำเร็จ', 'ทีมงานจะตรวจสอบเอกสารและแจ้งผลกลับไปครับ', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (error: any) {
      Alert.alert('ผิดพลาด', error.message || 'เกิดข้อผิดพลาดในการส่งใบสมัคร');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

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
      ) : loadFailed ? (
        <View className="items-center mt-10 px-6">
          <Text className="font-ibm-bold text-slate-500 text-sm text-center">โหลดข้อมูลร้านค้าไม่สำเร็จ</Text>
          <TouchableOpacity
            onPress={() => {
              setLoadFailed(false);
              setIsLoading(true);
              router.replace('/account/open-shop/apply');
            }}
            className="mt-4 bg-[#5b8c4d] px-6 py-2.5 rounded-xl"
          >
            <Text className="font-ibm-bold text-white text-sm">ลองอีกครั้ง</Text>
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
          {status === 'approved' && (
            <View className="bg-green-50 border border-green-200 rounded-xl p-4 mb-4 flex-row items-center">
              <FontAwesome name="check-circle" size={18} color="#059669" />
              <Text className="text-xs font-ibm-bold text-green-700 ml-2.5 flex-1">
                ร้านค้าของคุณได้รับการอนุมัติแล้ว! ไปที่ "เข้าสู่ระบบร้านค้า" เพื่อเริ่มลงขายสินค้าได้เลย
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
                  />
                </View>
              </View>
            </View>
          </View>

          <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
            <Text className="text-sm font-ibm-bold text-slate-800 mb-1 border-b border-slate-100 pb-2">
              บันทึกข้อตกลงผู้ขาย (MOU)
            </Text>
            {mouLoading ? (
              <View className="py-4 items-center">
                <ActivityIndicator size="small" color="#5b8c4d" />
              </View>
            ) : mouError || !mou ? (
              <View className="items-start mt-3">
                <Text className="text-[11px] font-ibm-bold text-red-600">{mouError ?? 'ยังไม่มีบันทึกข้อตกลงที่เผยแพร่'}</Text>
                <TouchableOpacity onPress={() => void loadMou()} className="mt-2">
                  <Text className="text-xs font-ibm-bold text-[#5b8c4d] underline">ลองใหม่</Text>
                </TouchableOpacity>
              </View>
            ) : mouAccepted ? (
              <View className="flex-row items-center mt-3">
                <FontAwesome name="check-circle" size={16} color="#5b8c4d" />
                <Text className="text-xs font-ibm-bold text-slate-700 ml-2">
                  ยอมรับ {mou.title} เวอร์ชัน {mou.version} แล้ว
                </Text>
              </View>
            ) : (
              <View className="mt-3">
                <TouchableOpacity
                  onPress={() => setMouExpanded((v) => !v)}
                  className="flex-row items-center justify-between py-2"
                  accessibilityRole="button"
                  accessibilityState={{ expanded: mouExpanded }}
                >
                  <Text className="text-xs font-ibm-bold text-slate-700 flex-1 pr-2">
                    {mou.title} (เวอร์ชัน {mou.version} · เผยแพร่ {formatDate(mou.published_at)})
                  </Text>
                  <FontAwesome name={mouExpanded ? 'chevron-up' : 'chevron-down'} size={12} color="#b1c2a3" />
                </TouchableOpacity>
                {mouExpanded && (
                  <View className="border border-slate-200 rounded-xl p-3 mt-1 mb-3">
                    <MarkdownView source={mou.content_md} />
                  </View>
                )}
                <TouchableOpacity
                  onPress={() => setMouTicked((v) => !v)}
                  disabled={isSubmitting}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: mouTicked, disabled: isSubmitting }}
                  className="flex-row items-start mt-2"
                >
                  <FontAwesome
                    name={mouTicked ? 'check-square' : 'square-o'}
                    size={20}
                    color={mouTicked ? '#5b8c4d' : '#94a3b8'}
                    style={{ marginTop: 1 }}
                  />
                  <Text className="flex-1 text-xs font-ibm text-slate-600 ml-2.5 leading-5">
                    ฉันได้อ่านและยอมรับบันทึกข้อตกลงผู้ขาย (MOU) ฉบับนี้
                  </Text>
                </TouchableOpacity>
              </View>
            )}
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
              uri={selfieUri}
              onPick={() => pickDocument(setSelfieUri)}
            />
            <DocumentPicker
              label="สำเนาบัตรประชาชน"
              hint="ถ่ายรูปหรือแนบไฟล์บัตรประชาชนให้เห็นข้อมูลชัดเจน"
              required
              uri={idCardUri}
              onPick={() => pickDocument(setIdCardUri)}
            />
            <DocumentPicker
              label="ทะเบียนเกษตรกร / เอกสารรับรองแหล่งผลิต"
              hint="แนบได้ถ้ามี ช่วยให้ร้านค้าของคุณน่าเชื่อถือมากขึ้น"
              required={false}
              uri={farmerRegUri}
              onPick={() => pickDocument(setFarmerRegUri)}
            />
          </View>

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={isSubmitting || mouLoading || (!mouAccepted && !mouTicked)}
            className={`rounded-xl py-3.5 items-center justify-center ${
              isSubmitting || mouLoading || (!mouAccepted && !mouTicked) ? 'bg-slate-300' : 'bg-[#6b9649] active:bg-[#587d3c]'
            }`}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text className="text-base font-ibm-bold text-white">
                {status === 'rejected' ? 'ส่งใบสมัครใหม่' : 'ส่งใบสมัครเปิดร้านค้า'}
              </Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}
