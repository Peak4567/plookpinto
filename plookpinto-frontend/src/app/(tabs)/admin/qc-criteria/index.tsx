import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { adminUpsertQcCriteria, listQcCriteria, type QcCriterion } from '../../../../lib/api/qc';
import { toThaiMessage } from '../../../../lib/errors';
import { prepareProductImage } from '../../../../lib/image';
import { uploadPublicFile } from '../../../../lib/supabase';
import { parseIntStrict } from '../../../../lib/validate';

/** DESIGN-V3 B.11 / C.9 / E.4 (FE-5): QC acceptance criteria with an optional example image. */
const CATEGORY_MAX = 60;
const TITLE_MAX = 120;
const DESCRIPTION_MAX = 1000;
const URL_PREFIX = '/storage/v1/object/public/public-media/';

interface FormState {
  id: number | null;
  category: string;
  title: string;
  description: string;
  sortOrder: string;
  isActive: boolean;
  /** Public URL of the example image, or null. */
  imageUrl: string | null;
  /** Local URI picked in this session, uploaded on save. */
  pickedUri: string | null;
}

const EMPTY_FORM: FormState = {
  id: null,
  category: '',
  title: '',
  description: '',
  sortOrder: '0',
  isActive: true,
  imageUrl: null,
  pickedUri: null,
};

export default function AdminQcCriteriaScreen() {
  const router = useRouter();
  const [criteria, setCriteria] = useState<QcCriterion[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [pickingImage, setPickingImage] = useState(false);

  const fetchCriteria = useCallback(async () => {
    setIsFetching(true);
    setLoadError(false);
    try {
      setCriteria(await listQcCriteria({ p_include_inactive: true }));
    } catch {
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchCriteria();
  }, [fetchCriteria]);

  const grouped = useMemo(() => {
    const map = new Map<string, QcCriterion[]>();
    for (const c of criteria) {
      const list = map.get(c.category) ?? [];
      list.push(c);
      map.set(c.category, list);
    }
    return Array.from(map.entries());
  }, [criteria]);

  const startEdit = (c: QcCriterion) => {
    setForm({
      id: c.id,
      category: c.category,
      title: c.title,
      description: c.description ?? '',
      sortOrder: String(c.sort_order),
      isActive: c.is_active,
      imageUrl: c.example_image_url,
      pickedUri: null,
    });
  };

  const pickImage = async () => {
    if (pickingImage) return;
    setPickingImage(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        setForm((prev) => ({ ...prev, pickedUri: result.assets[0].uri, imageUrl: null }));
      }
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setPickingImage(false);
    }
  };

  const previewUri = form.pickedUri ?? form.imageUrl;

  const handleSave = async () => {
    if (saving) return;
    const category = form.category.trim();
    const title = form.title.trim();
    const description = form.description.trim();

    if (category.length < 1 || category.length > CATEGORY_MAX) {
      Alert.alert('ข้อผิดพลาด', `กรุณากรอกหมวดหมู่ (1-${CATEGORY_MAX} ตัวอักษร)`);
      return;
    }
    if (title.length < 1 || title.length > TITLE_MAX) {
      Alert.alert('ข้อผิดพลาด', `กรุณากรอกหัวข้อเกณฑ์ (1-${TITLE_MAX} ตัวอักษร)`);
      return;
    }
    if (description.length > DESCRIPTION_MAX) {
      Alert.alert('ข้อผิดพลาด', `คำอธิบายต้องไม่เกิน ${DESCRIPTION_MAX} ตัวอักษร`);
      return;
    }
    const sortOrder = parseIntStrict(form.sortOrder, { min: 0, max: 9999 });
    if (sortOrder === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกลำดับการแสดงผลเป็นจำนวนเต็ม 0-9999');
      return;
    }

    setSaving(true);
    try {
      let exampleUrl = form.imageUrl;
      if (form.pickedUri) {
        const prepared = await prepareProductImage(form.pickedUri);
        const uploaded = await uploadPublicFile(prepared.uri, 'public-media', 'admin/qc-criteria', prepared.mimeType);
        exampleUrl = uploaded.publicUrl;
        if (!exampleUrl.includes(URL_PREFIX)) {
          throw new Error('ลิงก์รูปตัวอย่างไม่ถูกต้อง');
        }
      }

      await adminUpsertQcCriteria({
        p_id: form.id,
        p_category: category,
        p_title: title,
        p_description: description === '' ? null : description,
        p_example_image_url: exampleUrl,
        p_sort_order: sortOrder,
        p_is_active: form.isActive,
      });
      setForm(EMPTY_FORM);
      await fetchCriteria();
      Alert.alert('สำเร็จ', 'บันทึกเกณฑ์เรียบร้อยแล้ว');
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', err instanceof Error && err.message ? err.message : toThaiMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const header = (
    <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
      <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
        <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
      </TouchableOpacity>
      <View className="flex-row items-center">
        <FontAwesome name="check-square-o" size={18} color="#5b8c4d" />
        <Text className="font-ibm-bold text-base text-slate-800 ml-2">เกณฑ์ตรวจรับสินค้า (QC)</Text>
      </View>
      <View className="w-14" />
    </View>
  );

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        {header}
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      </View>
    );
  }

  if (loadError) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        {header}
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดเกณฑ์ไม่สำเร็จ</Text>
          <TouchableOpacity onPress={fetchCriteria} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const isEditing = form.id !== null;

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {header}
      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <View className="flex-row items-center justify-between mb-3">
            <Text className="font-ibm-bold text-sm text-slate-800">{isEditing ? 'แก้ไขเกณฑ์' : 'เพิ่มเกณฑ์ใหม่'}</Text>
            {isEditing && (
              <TouchableOpacity onPress={() => setForm(EMPTY_FORM)}>
                <Text className="font-ibm-bold text-xs text-slate-500">+ เพิ่มใหม่</Text>
              </TouchableOpacity>
            )}
          </View>

          <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หมวดหมู่ (เช่น ผักใบ, ผลไม้)</Text>
          <TextInput
            value={form.category}
            onChangeText={(v) => setForm((p) => ({ ...p, category: v }))}
            maxLength={CATEGORY_MAX}
            className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-3"
          />

          <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หัวข้อเกณฑ์</Text>
          <TextInput
            value={form.title}
            onChangeText={(v) => setForm((p) => ({ ...p, title: v }))}
            maxLength={TITLE_MAX}
            className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-3"
          />

          <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">คำอธิบาย (ไม่บังคับ, สูงสุด {DESCRIPTION_MAX} ตัวอักษร)</Text>
          <TextInput
            value={form.description}
            onChangeText={(v) => setForm((p) => ({ ...p, description: v }))}
            multiline
            maxLength={DESCRIPTION_MAX}
            textAlignVertical="top"
            className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-3"
            style={{ minHeight: 80 }}
          />

          <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ลำดับการแสดงผล (0-9999, น้อยก่อน)</Text>
          <TextInput
            value={form.sortOrder}
            onChangeText={(v) => setForm((p) => ({ ...p, sortOrder: v }))}
            keyboardType="number-pad"
            className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-3"
          />

          <View className="flex-row items-center justify-between mb-4">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">เปิดใช้งาน</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">เกณฑ์ที่ปิดจะไม่แสดงให้เจ้าหน้าที่เห็น</Text>
            </View>
            <Switch
              trackColor={{ false: '#cbd5e1', true: '#86efac' }}
              thumbColor={form.isActive ? '#10b981' : '#f1f5f9'}
              value={form.isActive}
              onValueChange={(v) => setForm((p) => ({ ...p, isActive: v }))}
            />
          </View>

          <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">รูปตัวอย่าง (ไม่บังคับ)</Text>
          <View className="flex-row items-center mb-4" style={{ gap: 10 }}>
            <TouchableOpacity
              onPress={pickImage}
              disabled={pickingImage}
              className="w-24 h-24 bg-slate-100 rounded-xl border-2 border-dashed border-slate-300 items-center justify-center overflow-hidden"
            >
              {previewUri ? (
                <Image source={{ uri: previewUri }} className="w-full h-full" resizeMode="cover" />
              ) : (
                <FontAwesome name="image" size={22} color="#94a3b8" />
              )}
            </TouchableOpacity>
            <View className="flex-1">
              <TouchableOpacity onPress={pickImage} disabled={pickingImage} className="bg-white border border-slate-200 rounded-xl py-2.5 items-center mb-2">
                <Text className="font-ibm-bold text-xs text-slate-700">{previewUri ? 'เปลี่ยนรูป' : 'เลือกรูป'}</Text>
              </TouchableOpacity>
              {previewUri && (
                <TouchableOpacity
                  onPress={() => setForm((p) => ({ ...p, pickedUri: null, imageUrl: null }))}
                  className="bg-red-50 border border-red-100 rounded-xl py-2.5 items-center"
                >
                  <Text className="font-ibm-bold text-xs text-red-500">ลบรูปตัวอย่าง</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          <TouchableOpacity
            onPress={handleSave}
            disabled={saving}
            className={`py-4 rounded-xl items-center ${saving ? 'bg-slate-400' : 'bg-[#6b9649]'}`}
          >
            {saving ? <ActivityIndicator color="white" /> : <Text className="font-ibm-bold text-sm text-white">บันทึกเกณฑ์</Text>}
          </TouchableOpacity>
        </View>

        <Text className="font-ibm-bold text-sm text-slate-800 mb-2">เกณฑ์ทั้งหมด ({criteria.length})</Text>
        {criteria.length === 0 ? (
          <View className="bg-white rounded-xl border border-slate-200 p-6 items-center">
            <Text className="font-ibm text-xs text-slate-400">ยังไม่มีเกณฑ์</Text>
          </View>
        ) : (
          grouped.map(([category, items]) => (
            <View key={category} className="mb-4">
              <Text className="font-ibm-bold text-xs text-[#5b8c4d] mb-2 ml-1">{category}</Text>
              {items.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  onPress={() => startEdit(c)}
                  className={`bg-white rounded-xl border p-3.5 mb-2 flex-row items-center justify-between ${
                    form.id === c.id ? 'border-emerald-400' : 'border-slate-200'
                  }`}
                  style={{ opacity: c.is_active ? 1 : 0.5 }}
                >
                  <View className="flex-1 pr-3">
                    <Text className="font-ibm-bold text-sm text-slate-800">{c.title}</Text>
                    {c.description ? (
                      <Text className="font-ibm text-[11px] text-slate-500 mt-0.5" numberOfLines={2}>{c.description}</Text>
                    ) : null}
                    <Text className="font-ibm text-[10px] text-slate-400 mt-1">
                      ลำดับ {c.sort_order} · {c.is_active ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}
                      {c.example_image_url ? ' · มีรูปตัวอย่าง' : ''}
                    </Text>
                  </View>
                  <FontAwesome name="pencil" size={14} color="#64748b" />
                </TouchableOpacity>
              ))}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}
