import { Ionicons } from '@expo/vector-icons';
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
import { uploadPrivateFile } from '../../../../lib/supabase';
import { parseIntStrict } from '../../../../lib/validate';

import { colors } from '../../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../../components/ui';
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
      <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">
        {label} {required && <Text className="text-sale">*</Text>}
      </Text>
      <TouchableOpacity
        onPress={onPick}
        className="bg-page rounded-card border border-dashed border-line overflow-hidden"
      >
        {uri ? (
          <Image source={{ uri }} style={{ width: '100%', height: 160 }} resizeMode="cover" />
        ) : (
          <View className="items-center justify-center py-6">
            <Ionicons name="id-card-outline" size={26} color={colors.ink4} />
            <Text className="text-small font-kanit-medium text-brand mt-2">แตะเพื่อแนบไฟล์รูปภาพ</Text>
            <Text className="text-caption font-kanit-medium text-ink-3 mt-0.5 px-4 text-center">{hint}</Text>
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
    } catch (err) {
      setMou(null);
      setMouError(toThaiMessage(err));
    } finally {
      setMouLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    void loadMou();
  }, [ready, loadMou]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      try {
        const shop = await callRpc<{
          shop_name: string | null;
          category: string | null;
          description: string | null;
          address: string | null;
          age: number | null;
          member_count: number | null;
          status: ShopStatus;
          reason: string | null;
        } | null>('get_my_shop');
        if (cancelled) return;
        if (shop) {
          setShopName(shop.shop_name || '');
          setCategory(shop.category || '');
          setDescription(shop.description || '');
          setAddress(shop.address || '');
          setAge(shop.age ? String(shop.age) : '');
          setMemberCount(shop.member_count ? String(shop.member_count) : '');
          setStatus(shop.status);
          setRejectReason(shop.reason || undefined);
        } else {
          setStatus(null);
        }
      } catch (error) {
        // A failed read must not look like "no shop yet": that would show an empty form and
        // let the user submit over an existing (possibly approved) shop.
        console.error('ดึงข้อมูลร้านค้าล้มเหลว:', error);
        if (!cancelled) setLoadFailed(true);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready]);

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

    // MOU gate: block unless the current MOU is already accepted or ticked now (accepted before submit).
    if (!mouAccepted && (!mou || !mouTicked)) {
      Alert.alert('แจ้งเตือน', mou ? 'กรุณาอ่านและยอมรับบันทึกข้อตกลง (MOU) ผู้ขายก่อนส่งใบสมัคร' : 'ยังโหลดบันทึกข้อตกลง (MOU) ไม่สำเร็จ กรุณาลองใหม่');
      return;
    }

    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      if (!mouAccepted && mou) {
        await acceptLegalDocuments({
          p_items: [{ doc_type: 'seller_mou', version: mou.version }],
          p_source: 'shop_apply',
        });
        setMouAccepted(true);
      }

      // Documents go to the private bucket (owner folder). Only storage paths are sent to the RPC.
      // Already-uploaded files (from an earlier failed attempt) are reused via uploadedDocPathsRef.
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

      // Status is always 'pending' server-side; a rejected shop may be re-submitted through this RPC.
      await callRpc('submit_shop_application', {
        p_shop: {
          shop_name: shopName.trim(),
          category: category || null,
          description: description.trim() || null,
          address: address.trim(),
          age: ageValue,
          member_count: memberCountValue,
          id_card_url: idCardPath,
          selfie_url: selfiePath,
          farmer_registration_url: farmerRegPath,
        },
      });

      setStatus('pending');
      setRejectReason(undefined);
      Alert.alert('ส่งใบสมัครสำเร็จ', 'ทีมงานจะตรวจสอบเอกสารและแจ้งผลกลับไปครับ', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title={'สมัครเปิดร้านค้า'}/>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : loadFailed ? (
        <View className="items-center mt-10 px-6">
          <Text className="font-kanit-medium text-ink-3 text-body text-center">โหลดข้อมูลร้านค้าไม่สำเร็จ</Text>
          <TouchableOpacity
            onPress={() => {
              setLoadFailed(false);
              setIsLoading(true);
              router.replace('/account/open-shop/apply');
            }}
            className="mt-4 bg-brand px-6 py-2.5 rounded-card"
          >
            <Text className="font-kanit-medium text-white text-body">ลองอีกครั้ง</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1 p-4" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }}>

          {status === 'pending' && (
            <View className="bg-warn-soft border border-amber-200 rounded-card p-4 mb-4 flex-row items-center">
              <Ionicons name="time-outline" size={18} color={colors.warn} />
              <Text className="text-small font-kanit-medium text-warn ml-2.5 flex-1">
                ใบสมัครของคุณอยู่ระหว่างรอการตรวจสอบจากแอดมิน
              </Text>
            </View>
          )}
          {status === 'approved' && (
            <View className="bg-brand-soft border border-green-200 rounded-card p-4 mb-4 flex-row items-center">
              <Ionicons name="checkmark-circle" size={18} color={colors.brand} />
              <Text className="text-small font-kanit-medium text-brand ml-2.5 flex-1">
                ร้านค้าของคุณได้รับการอนุมัติแล้ว! ไปที่ "เข้าสู่ระบบร้านค้า" เพื่อเริ่มลงขายสินค้าได้เลย
              </Text>
            </View>
          )}
          {status === 'rejected' && (
            <View className="bg-sale-soft border border-sale rounded-card p-4 mb-4">
              <View className="flex-row items-center">
                <Ionicons name="close-circle-outline" size={18} color={colors.sale} />
                <Text className="text-small font-kanit-medium text-sale ml-2.5">ใบสมัครไม่ได้รับการอนุมัติ</Text>
              </View>
              {rejectReason && (
                <Text className="text-caption font-kanit-medium text-sale mt-1.5 ml-[26px]">เหตุผล: {rejectReason}</Text>
              )}
              <Text className="text-caption font-kanit-medium text-ink-3 mt-1.5 ml-[26px]">แก้ไขข้อมูลด้านล่างแล้วส่งใหม่ได้เลยครับ</Text>
            </View>
          )}

          <View className="bg-white rounded-card border border-line p-4 mb-4">
            <Text className="text-body font-kanit-medium text-ink mb-4 border-b border-line pb-2">
              รายละเอียดร้านค้า
            </Text>

            <View className="mb-4">
              <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">ชื่อร้านค้า <Text className="text-sale">*</Text></Text>
              <View className="bg-page rounded-card border border-line px-3">
                <TextInput
                  className="text-ink font-kanit-medium text-body h-11"
                  placeholder="เช่น สวนผักอินทรีย์ของพีค"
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
                    <Text className={`text-small font-kanit-medium ${category === c ? 'text-white' : 'text-ink-2'}`}>
                      {c}
                    </Text>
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
                  placeholder="แนะนำร้านค้าของคุณสั้นๆ"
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
              <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">ที่อยู่ร้านค้า <Text className="text-sale">*</Text></Text>
              <View className="bg-page rounded-card border border-line px-3 py-2.5">
                <TextInput
                  className="text-ink font-kanit-medium text-body p-0"
                  placeholder="บ้านเลขที่ ตำบล อำเภอ จังหวัด"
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
                <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">อายุ <Text className="text-sale">*</Text></Text>
                <View className="bg-page rounded-card border border-line px-3">
                  <TextInput
                    className="text-ink font-kanit-medium text-body h-11"
                    placeholder="เช่น 35"
                    placeholderTextColor={colors.ink4}
                    value={age}
                    onChangeText={setAge}
                    keyboardType="number-pad"
                  />
                </View>
              </View>
              <View className="flex-1 ml-2">
                <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">จำนวนสมาชิกร่วมทำ</Text>
                <View className="bg-page rounded-card border border-line px-3">
                  <TextInput
                    className="text-ink font-kanit-medium text-body h-11"
                    placeholder="เช่น 3"
                    placeholderTextColor={colors.ink4}
                    value={memberCount}
                    onChangeText={setMemberCount}
                    keyboardType="number-pad"
                  />
                </View>
              </View>
            </View>
          </View>

          <View className="bg-white rounded-card border border-line p-4 mb-4">
            <Text className="text-body font-kanit-medium text-ink mb-1 border-b border-line pb-2">
              บันทึกข้อตกลงผู้ขาย (MOU)
            </Text>
            {mouLoading ? (
              <View className="py-4 items-center">
                <ActivityIndicator size="small" color={colors.brand} />
              </View>
            ) : mouError || !mou ? (
              <View className="items-start mt-3">
                <Text className="text-caption font-kanit-medium text-sale">{mouError ?? 'ยังไม่มีบันทึกข้อตกลงที่เผยแพร่'}</Text>
                <TouchableOpacity onPress={() => void loadMou()} className="mt-2">
                  <Text className="text-small font-kanit-medium text-brand underline">ลองใหม่</Text>
                </TouchableOpacity>
              </View>
            ) : mouAccepted ? (
              <View className="flex-row items-center mt-3">
                <Ionicons name="checkmark-circle" size={16} color={colors.brand} />
                <Text className="text-small font-kanit-medium text-ink-2 ml-2">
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
                  <Text className="text-small font-kanit-medium text-ink-2 flex-1 pr-2">
                    {mou.title} (เวอร์ชัน {mou.version} · เผยแพร่ {formatDate(mou.published_at)})
                  </Text>
                  <Ionicons name={mouExpanded ? 'chevron-up' : 'chevron-down'} size={12} color={colors.ink4} />
                </TouchableOpacity>
                {mouExpanded && (
                  <View className="border border-line rounded-card p-3 mt-1 mb-3">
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
                  <Ionicons
                    name={mouTicked ? 'checkbox' : 'square-outline'}
                    size={20}
                    color={mouTicked ? colors.brand : colors.ink4}
                    style={{ marginTop: 1 }}
                  />
                  <Text className="flex-1 text-small font-kanit text-ink-2 ml-2.5 leading-5">
                    ฉันได้อ่านและยอมรับบันทึกข้อตกลงผู้ขาย (MOU) ฉบับนี้
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          <View className="bg-white rounded-card border border-line p-4 mb-4">
            <Text className="text-body font-kanit-medium text-ink mb-1 border-b border-line pb-2">
              เอกสารยืนยันตัวตน
            </Text>
            <Text className="text-caption font-kanit-medium text-ink-3 mt-2 mb-3">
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
            className={`rounded-card py-3.5 items-center justify-center ${
              isSubmitting || mouLoading || (!mouAccepted && !mouTicked) ? 'bg-slate-300' : 'bg-brand active:bg-brand'
            }`}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color={colors.card} />
            ) : (
              <Text className="text-title font-kanit-medium text-white">
                {status === 'rejected' ? 'ส่งใบสมัครใหม่' : 'ส่งใบสมัครเปิดร้านค้า'}
              </Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}
