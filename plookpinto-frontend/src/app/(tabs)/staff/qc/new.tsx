import { FontAwesome, Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  listQcCriteria,
  QC_REASON_LABEL,
  QC_REASONS,
  staffListQcRecords,
  staffRecordQc,
  staffSearchProducts,
  type QcCriterion,
  type QcProductRow,
  type QcReason,
  type QcRecordRow,
  type StaffRecordQcOutput,
} from '../../../../lib/api/qc';
import { toThaiMessage } from '../../../../lib/errors';
import { formatThaiDateShort, formatTimeHM } from '../../../../lib/format';
import { prepareProductImage } from '../../../../lib/image';
import { uploadPrivateFile } from '../../../../lib/supabase';

import { colors } from '../../../../theme/tokens';
import { ScreenHeader } from '../../../../components/ui';
/** Server limits (DESIGN-V3 C.9): qty 0..100000 each, 1–5 photos when rejected > 0. */
const MAX_QTY = 100_000;
const MAX_PHOTOS = 5;
const SEARCH_DEBOUNCE_MS = 300;

interface PickedPhoto {
  uri: string;
}

/** Keeps only digits and clamps to 0..MAX_QTY. */
function toQty(text: string): number {
  const digits = text.replace(/\D/g, '').slice(0, 6);
  if (digits === '') return 0;
  return Math.min(MAX_QTY, parseInt(digits, 10));
}

/** Staff QC form: pick a product, record accepted/rejected quantities, evidence photos when rejecting. */
export default function StaffQcNewScreen() {
  const router = useRouter();

  // Product search
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<QcProductRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [product, setProduct] = useState<QcProductRow | null>(null);

  // Form
  const [accepted, setAccepted] = useState(0);
  const [rejected, setRejected] = useState(0);
  const [reason, setReason] = useState<QcReason | null>(null);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);

  // Criteria guidance
  const [criteria, setCriteria] = useState<QcCriterion[] | null>(null);
  const [criteriaError, setCriteriaError] = useState(false);
  const [showCriteria, setShowCriteria] = useState(false);

  // Submit
  const [submitting, setSubmitting] = useState(false);
  const submitRef = useRef(false);
  const [result, setResult] = useState<StaffRecordQcOutput | null>(null);

  // Recent records (this staff member's latest checks)
  const [recent, setRecent] = useState<QcRecordRow[]>([]);

  // C5: one idempotency key per form. A retry after a network failure re-sends the same key, so the
  // server returns the original record instead of deducting stock twice. Regenerated after a successful
  // submit, on reset, and when the product changes.
  const requestIdRef = useRef<string>(Crypto.randomUUID());
  // C5: photo uri -> uploaded storage path, so a retry does not re-upload photos that already went up.
  const uploadedPathsRef = useRef<Map<string, string>>(new Map());
  // Fingerprint of the payload last sent. If the user edits the form after a failed attempt, the key is
  // regenerated so the server cannot "replay" the old payload for a different record.
  const lastPayloadKeyRef = useRef<string | null>(null);

  const startNewForm = () => {
    requestIdRef.current = Crypto.randomUUID();
    uploadedPathsRef.current = new Map();
    lastPayloadKeyRef.current = null;
  };

  const isRejecting = rejected > 0;

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchText.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  // Product search through the RPC (staff only; limit 20). Skipped while a product is selected.
  useEffect(() => {
    if (product || query === '') {
      setResults([]);
      setSearchError(null);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    setSearchError(null);
    staffSearchProducts({ p_query: query, p_limit: 20 })
      .then((rows) => {
        if (active) setResults(rows);
      })
      .catch((err) => {
        if (active) {
          setSearchError(toThaiMessage(err));
          setResults([]);
        }
      })
      .finally(() => {
        if (active) setSearching(false);
      });
    return () => {
      active = false;
    };
  }, [query, product]);

  const loadRecent = () => {
    staffListQcRecords({ p_limit: 5 })
      .then(setRecent)
      .catch(() => setRecent([]));
  };

  useEffect(() => {
    let active = true;
    listQcCriteria()
      .then((rows) => {
        if (active) setCriteria(rows);
      })
      .catch(() => {
        if (active) setCriteriaError(true);
      });
    loadRecent();
    return () => {
      active = false;
    };
  }, []);

  const criteriaByCategory = useMemo(() => {
    const map = new Map<string, QcCriterion[]>();
    for (const c of criteria ?? []) {
      const list = map.get(c.category) ?? [];
      list.push(c);
      map.set(c.category, list);
    }
    return Array.from(map.entries());
  }, [criteria]);

  const selectProduct = (p: QcProductRow) => {
    startNewForm();
    setProduct(p);
    setSearchText('');
    setQuery('');
    setResults([]);
    setResult(null);
  };

  const clearProduct = () => {
    startNewForm();
    setProduct(null);
    setAccepted(0);
    setRejected(0);
    setReason(null);
    setNote('');
    setPhotos([]);
    setResult(null);
  };

  // Image picker calls can throw (permissions, device errors); surface them instead of crashing.
  const pickPhotoFromLibrary = async () => {
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (!picked.canceled && picked.assets[0]) {
        setPhotos((prev) => [...prev, { uri: picked.assets[0].uri }].slice(0, MAX_PHOTOS));
      }
    } catch (err) {
      Alert.alert('เลือกรูปไม่สำเร็จ', toThaiMessage(err));
    }
  };

  const pickPhotoFromCamera = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('ต้องการสิทธิ์เข้าถึงกล้อง', 'กรุณาอนุญาตให้แอปใช้กล้องเพื่อถ่ายรูปหลักฐาน');
        return;
      }
      const picked = await ImagePicker.launchCameraAsync({ quality: 0.9 });
      if (!picked.canceled && picked.assets[0]) {
        setPhotos((prev) => [...prev, { uri: picked.assets[0].uri }].slice(0, MAX_PHOTOS));
      }
    } catch (err) {
      Alert.alert('ถ่ายรูปไม่สำเร็จ', toThaiMessage(err));
    }
  };

  const handleAddPhoto = () => {
    if (photos.length >= MAX_PHOTOS) {
      Alert.alert('แนบรูปครบแล้ว', `แนบรูปหลักฐานได้สูงสุด ${MAX_PHOTOS} รูป`);
      return;
    }
    Alert.alert('เพิ่มรูปหลักฐาน', 'เลือกวิธีเพิ่มรูปภาพ', [
      { text: 'ถ่ายรูป', onPress: () => void pickPhotoFromCamera() },
      { text: 'เลือกจากคลังภาพ', onPress: () => void pickPhotoFromLibrary() },
      { text: 'ยกเลิก', style: 'cancel' },
    ]);
  };

  const removePhoto = (index: number) => {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const resetForm = () => {
    startNewForm();
    setProduct(null);
    setAccepted(0);
    setRejected(0);
    setReason(null);
    setNote('');
    setPhotos([]);
    setResult(null);
  };

  const handleSubmit = async () => {
    if (submitRef.current) return;
    if (!product) {
      Alert.alert('แจ้งเตือน', 'กรุณาเลือกสินค้าก่อนบันทึก');
      return;
    }
    if (accepted + rejected <= 0) {
      Alert.alert('แจ้งเตือน', 'กรุณาระบุจำนวนรับผ่านหรือตีกลับอย่างน้อย 1 ชิ้น');
      return;
    }
    if (isRejecting) {
      if (!reason) {
        Alert.alert('แจ้งเตือน', 'กรุณาเลือกเหตุผลที่ตีกลับ');
        return;
      }
      if (photos.length < 1) {
        Alert.alert('แจ้งเตือน', 'กรุณาแนบรูปหลักฐานอย่างน้อย 1 รูป');
        return;
      }
    }

    const payloadKey = JSON.stringify([
      product.id,
      accepted,
      rejected,
      isRejecting ? reason : null,
      isRejecting && note.trim() ? note.trim() : null,
      isRejecting ? photos.map((p) => p.uri) : [],
    ]);
    if (lastPayloadKeyRef.current !== null && lastPayloadKeyRef.current !== payloadKey) {
      requestIdRef.current = Crypto.randomUUID(); // changed payload = new record, not a retry
    }
    lastPayloadKeyRef.current = payloadKey;

    submitRef.current = true;
    setSubmitting(true);
    try {
      // Photos are only needed (and only uploaded) when something was rejected.
      const photoPaths: string[] = [];
      if (isRejecting) {
        for (const photo of photos) {
          const already = uploadedPathsRef.current.get(photo.uri);
          if (already) {
            photoPaths.push(already); // C5: uploaded by an earlier attempt of this same form
            continue;
          }
          const prepared = await prepareProductImage(photo.uri);
          const { path } = await uploadPrivateFile(prepared.uri, 'qc', prepared.mimeType);
          uploadedPathsRef.current.set(photo.uri, path);
          photoPaths.push(path);
        }
      }

      const res = await staffRecordQc({
        p_product_id: product.id,
        p_accepted_qty: accepted,
        p_rejected_qty: rejected,
        p_reason: isRejecting ? reason : null,
        p_note: isRejecting && note.trim() ? note.trim() : null,
        p_photo_paths: photoPaths,
        p_client_request_id: requestIdRef.current,
      });
      setResult(res);
      setProduct((prev) => (prev ? { ...prev, stock: res.stock_after } : prev));
      setPhotos([]);
      setAccepted(0);
      setRejected(0);
      setReason(null);
      setNote('');
      startNewForm(); // C5: the next record is a new form
      loadRecent();
    } catch (err) {
      Alert.alert('บันทึกไม่สำเร็จ', toThaiMessage(err));
    } finally {
      submitRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title="บันทึกการตรวจรับ" />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        {/* 1. Product */}
        <Text className="font-kanit-medium text-body text-ink-2 mb-2">1. เลือกสินค้า</Text>
        {product ? (
          <View className="bg-white rounded-card border border-brand p-3.5 flex-row items-center">
            {product.image_url ? (
              <Image
                source={{ uri: product.image_url }}
                className="w-14 h-14 rounded-card mr-3"
                resizeMode="cover"
                accessibilityLabel={product.name}
              />
            ) : (
              <View className="w-14 h-14 rounded-card bg-page items-center justify-center mr-3">
                <Ionicons name="image-outline" size={18} color={colors.ink4} />
              </View>
            )}
            <View className="flex-1 mr-2">
              <Text className="font-kanit-medium text-body text-ink" numberOfLines={2}>{product.name}</Text>
              <Text className="font-kanit text-caption text-ink-3 mt-0.5">{product.shop_name ?? 'ไม่ระบุร้าน'}</Text>
              <Text className="font-kanit-medium text-small text-brand mt-1">สต็อกคงเหลือ {product.stock} ชิ้น</Text>
            </View>
            <TouchableOpacity onPress={clearProduct} className="bg-page rounded-card px-2.5 py-1.5" accessibilityRole="button">
              <Text className="font-kanit-medium text-caption text-ink-2">เปลี่ยน</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View>
            <View className="flex-row items-center bg-white border border-line rounded-card px-3">
              <Ionicons name="search-outline" size={14} color={colors.ink4} />
              <TextInput
                value={searchText}
                onChangeText={setSearchText}
                placeholder="พิมพ์ชื่อสินค้า"
                placeholderTextColor={colors.ink4}
                className="flex-1 ml-2 py-2.5 font-kanit text-body text-ink"
                maxLength={100}
                accessibilityLabel="ค้นหาสินค้า"
              />
              {searching && <ActivityIndicator size="small" color={colors.brand} />}
            </View>
            {searchError && <Text className="font-kanit-medium text-small text-sale mt-2">{searchError}</Text>}
            {query !== '' && !searching && results.length === 0 && !searchError && (
              <Text className="font-kanit text-small text-ink-3 mt-2">ไม่พบสินค้าที่ชื่อนี้</Text>
            )}
            {results.map((p) => (
              <TouchableOpacity
                key={p.id}
                onPress={() => selectProduct(p)}
                accessibilityRole="button"
                className="bg-white rounded-card border border-line p-3 mt-2 flex-row items-center active:bg-page"
              >
                <View className="flex-1 mr-2">
                  <Text className="font-kanit-medium text-body text-ink" numberOfLines={1}>{p.name}</Text>
                  <Text className="font-kanit text-caption text-ink-3" numberOfLines={1}>
                    {p.shop_name ?? 'ไม่ระบุร้าน'} · สต็อก {p.stock}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={12} color={colors.ink4} />
              </TouchableOpacity>
            ))}
          </View>
        )}

        {product && (
          <>
            {/* 2. Quantities */}
            <Text className="font-kanit-medium text-body text-ink-2 mt-6 mb-2">2. จำนวน</Text>
            <View className="bg-white rounded-card border border-line p-4" style={{ gap: 14 }}>
              <QtyStepper label="รับผ่าน (ชิ้น)" value={accepted} onChange={setAccepted} tone="green" />
              <QtyStepper label="ตีกลับ (ชิ้น)" value={rejected} onChange={setRejected} tone="red" />
              {isRejecting && rejected > product.stock && (
                <Text className="font-kanit text-caption text-warn">
                  สต็อกคงเหลือ {product.stock} ชิ้น ส่วนที่เกินจะถูกแจ้งให้แอดมินจัดการออเดอร์
                </Text>
              )}
            </View>

            {isRejecting && (
              <>
                {/* 3. Reason */}
                <Text className="font-kanit-medium text-body text-ink-2 mt-6 mb-2">3. เหตุผลที่ตีกลับ</Text>
                <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                  {QC_REASONS.map((r) => {
                    const active = reason === r;
                    return (
                      <TouchableOpacity
                        key={r}
                        onPress={() => setReason(r)}
                        accessibilityRole="button"
                        className={`px-3 py-2 rounded-full border ${active ? 'bg-sale border-sale' : 'bg-white border-line'}`}
                      >
                        <Text className={`font-kanit-medium text-small ${active ? 'text-white' : 'text-ink-2'}`}>
                          {QC_REASON_LABEL[r]}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text className="font-kanit-medium text-small text-ink-2 mt-4 mb-1.5">หมายเหตุ (ไม่บังคับ)</Text>
                <TextInput
                  value={note}
                  onChangeText={setNote}
                  placeholder="รายละเอียดเพิ่มเติม"
                  placeholderTextColor={colors.ink4}
                  multiline
                  maxLength={500}
                  textAlignVertical="top"
                  className="bg-white border border-line rounded-card px-4 py-3 font-kanit text-body text-ink"
                  style={{ minHeight: 80 }}
                />

                {/* 4. Photos */}
                <Text className="font-kanit-medium text-body text-ink-2 mt-6 mb-2">
                  4. รูปหลักฐาน ({photos.length}/{MAX_PHOTOS})
                </Text>
                <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                  {photos.map((photo, index) => (
                    <View key={`${photo.uri}-${index}`}>
                      <Image
                        source={{ uri: photo.uri }}
                        style={{ width: 84, height: 84, borderRadius: 10 }}
                        accessibilityLabel={`รูปหลักฐานที่ ${index + 1}`}
                      />
                      <TouchableOpacity
                        onPress={() => removePhoto(index)}
                        className="absolute -top-2 -right-2 bg-white rounded-full"
                        accessibilityRole="button"
                        accessibilityLabel="ลบรูปนี้"
                      >
                        <Ionicons name="close-circle-outline" size={20} color={colors.sale} />
                      </TouchableOpacity>
                    </View>
                  ))}
                  {photos.length < MAX_PHOTOS && (
                    <TouchableOpacity
                      onPress={handleAddPhoto}
                      accessibilityRole="button"
                      className="w-[84px] h-[84px] rounded-card border border-dashed border-line bg-white items-center justify-center"
                    >
                      <Ionicons name="camera-outline" size={20} color={colors.brand} />
                      <Text className="font-kanit-medium text-caption text-brand mt-1">เพิ่มรูป</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <Text className="font-kanit text-caption text-ink-3 mt-1.5">ต้องแนบอย่างน้อย 1 รูป และไม่เกิน {MAX_PHOTOS} รูป</Text>
              </>
            )}
          </>
        )}

        {/* Criteria guidance */}
        <TouchableOpacity
          onPress={() => setShowCriteria((v) => !v)}
          accessibilityRole="button"
          className="mt-6 bg-white rounded-card border border-line px-4 py-3.5 flex-row items-center justify-between"
        >
          <Text className="font-kanit-medium text-body text-ink-2">เกณฑ์การคัดทิ้ง</Text>
          <FontAwesome name={showCriteria ? 'chevron-up' : 'chevron-down'} size={12} color={colors.ink4} />
        </TouchableOpacity>
        {showCriteria && (
          <View className="bg-white rounded-b-xl border border-t-0 border-line px-4 pb-4 -mt-1">
            {criteriaError && <Text className="font-kanit-medium text-small text-sale mt-3">โหลดเกณฑ์ไม่สำเร็จ</Text>}
            {criteria === null && !criteriaError && <ActivityIndicator size="small" color={colors.brand} style={{ marginTop: 12 }} />}
            {criteria !== null && criteria.length === 0 && (
              <Text className="font-kanit text-small text-ink-3 mt-3">ยังไม่มีเกณฑ์ตรวจรับ</Text>
            )}
            {criteriaByCategory.map(([category, items]) => (
              <View key={category} className="mt-3">
                <Text className="font-kanit-medium text-small text-brand mb-1.5">{category}</Text>
                {items.map((c) => (
                  <View key={c.id} className="mb-3">
                    <Text className="font-kanit-medium text-small text-ink">{c.title}</Text>
                    {c.description ? <Text className="font-kanit text-caption text-ink-3 mt-0.5">{c.description}</Text> : null}
                    {c.example_image_url ? (
                      <Image
                        source={{ uri: c.example_image_url }}
                        style={{ width: '100%', height: 140, borderRadius: 8, marginTop: 6 }}
                        resizeMode="cover"
                        accessibilityLabel={`ตัวอย่าง: ${c.title}`}
                      />
                    ) : null}
                  </View>
                ))}
              </View>
            ))}
          </View>
        )}

        {/* Submit */}
        {product && (
          <TouchableOpacity
            onPress={handleSubmit}
            disabled={submitting}
            accessibilityRole="button"
            className={`mt-6 rounded-card py-4 items-center ${submitting ? 'bg-slate-300' : isRejecting ? 'bg-sale' : 'bg-brand'}`}
          >
            {submitting ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text className="font-kanit-medium text-title text-white">
                {isRejecting ? 'บันทึกและตีกลับสินค้า' : 'บันทึกการตรวจรับ'}
              </Text>
            )}
          </TouchableOpacity>
        )}

        {/* Result */}
        {result && (
          <View className="mt-5 bg-brand-soft border border-emerald-200 rounded-card p-4">
            <Text className="font-kanit-medium text-body text-brand">
              {result.replayed ? 'รายการนี้ถูกบันทึกไปแล้ว' : 'บันทึกการตรวจรับแล้ว'} (#{result.qc_id})
            </Text>
            <Text className="font-kanit text-small text-ink-2 mt-1.5">
              สต็อก {result.stock_before} → {result.stock_after} ชิ้น
              {result.stock_deducted > 0 ? ` (ตัดออก ${result.stock_deducted} ชิ้น)` : ''}
            </Text>
            {result.warning && (
              <View className="bg-warn-soft border border-amber-300 rounded-card p-2.5 mt-2.5">
                <Text className="font-kanit-medium text-small text-warn">{result.warning}</Text>
              </View>
            )}
            <TouchableOpacity
              onPress={resetForm}
              accessibilityRole="button"
              className="mt-3 bg-white border border-emerald-300 rounded-card py-2.5 items-center"
            >
              <Text className="font-kanit-medium text-small text-brand">บันทึกรายการถัดไป</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Recent records */}
        {recent.length > 0 && (
          <>
            <Text className="font-kanit-medium text-body text-ink-2 mt-8 mb-2">บันทึกล่าสุดของฉัน</Text>
            {recent.map((r) => (
              <View key={r.id} className="bg-white rounded-card border border-line p-3 mb-2">
                <Text className="font-kanit-medium text-small text-ink" numberOfLines={1}>{r.product_name}</Text>
                <Text className="font-kanit text-caption text-ink-3 mt-0.5">
                  ผ่าน {r.accepted_qty} · ตีกลับ {r.rejected_qty}
                  {r.reason ? ` (${QC_REASON_LABEL[r.reason]})` : ''} · {formatThaiDateShort(r.recorded_at)} {formatTimeHM(r.recorded_at)}
                </Text>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function QtyStepper({
  label,
  value,
  onChange,
  tone,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  tone: 'green' | 'red';
}) {
  const color = tone === 'green' ? colors.brand : colors.sale;
  return (
    <View>
      <Text className="font-kanit-medium text-small text-ink-2 mb-1.5">{label}</Text>
      <View className="flex-row items-center" style={{ gap: 10 }}>
        <TouchableOpacity
          onPress={() => onChange(Math.max(0, value - 1))}
          className="w-12 h-12 rounded-card bg-page items-center justify-center"
          accessibilityRole="button"
          accessibilityLabel={`ลด${label}`}
        >
          <Ionicons name="remove" size={16} color={colors.ink2} />
        </TouchableOpacity>
        <TextInput
          value={String(value)}
          onChangeText={(t) => onChange(toQty(t))}
          keyboardType="number-pad"
          selectTextOnFocus
          className="flex-1 h-12 text-center rounded-card border border-line font-kanit-medium text-h1"
          style={{ color }}
          accessibilityLabel={label}
        />
        <TouchableOpacity
          onPress={() => onChange(Math.min(MAX_QTY, value + 1))}
          className="w-12 h-12 rounded-card bg-page items-center justify-center"
          accessibilityRole="button"
          accessibilityLabel={`เพิ่ม${label}`}
        >
          <Ionicons name="add" size={16} color={colors.ink2} />
        </TouchableOpacity>
      </View>
    </View>
  );
}
