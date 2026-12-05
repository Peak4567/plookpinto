/**
 * Buyer review screen for one order (DESIGN-REVIEWS.md E, Buyer). Lists the eligible product lines
 * of the order (`list_my_reviewable_items(p_order_id)`) and lets the buyer rate, comment, attach up
 * to 3 photos, update within 7 days, or delete each line's review.
 */
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { StarRating } from '../../../components/StarRating';
import {
  deleteMyReview,
  listMyReviewableItems,
  REVIEW_MAX_COMMENT,
  REVIEW_MAX_PHOTOS,
  reviewPhotoUrl,
  upsertProductReview,
  type ReviewableItem,
} from '../../../lib/api/reviews';
import { ApiError } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { prepareProductImage } from '../../../lib/image';
import { formatThaiDateShort } from '../../../lib/format';
import { getPublicSettings } from '../../../lib/settings';
import { uploadPublicFile } from '../../../lib/supabase';
import { firstParam, parseIntStrict } from '../../../lib/validate';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
type PhotoItem = { kind: 'remote'; path: string } | { kind: 'local'; uri: string };

/** FORBIDDEN from the server carries a specific Thai reason in `details` (e.g. admin-hidden review). */
function reviewErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.code === 'FORBIDDEN' && err.details) return err.details;
  return toThaiMessage(err);
}

/** Per-line editable state. `reviewId` is null until the line has a saved review. */
interface LineDraft {
  rating: number;
  comment: string;
  photos: PhotoItem[];
  reviewId: number | null;
  /** false when the 7-day edit window has passed (read-only; delete still allowed). */
  editable: boolean;
  /** true when the admin hid the review: read-only for the buyer, cannot be edited or deleted. */
  hiddenByAdmin: boolean;
}

function draftFromItem(item: ReviewableItem): LineDraft {
  const r = item.review;
  return {
    rating: r?.rating ?? 0,
    comment: r?.comment ?? '',
    photos: (r?.photo_paths ?? []).map((path) => ({ kind: 'remote' as const, path })),
    reviewId: r?.id ?? null,
    editable: r ? r.editable : true,
    hiddenByAdmin: r?.hidden_by_admin ?? false,
  };
}

const lineKey = (productId: number) => String(productId);

export default function ReviewOrderScreen() {
  const params = useLocalSearchParams<{ orderId: string | string[] }>();
  const orderId = parseIntStrict(firstParam(params.orderId));

  const [items, setItems] = useState<ReviewableItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, LineDraft>>({});
  const [reviewsEnabled, setReviewsEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Per-line double-submit guard (ref for synchronous check) + state for disabling the UI.
  const busyRef = useRef<Set<string>>(new Set());
  const [busyKeys, setBusyKeys] = useState<string[]>([]);

  const load = useCallback(async () => {
    if (orderId === null) {
      setLoadError('ไม่พบคำสั่งซื้อ');
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [rows, settings] = await Promise.all([
        listMyReviewableItems({ p_order_id: orderId }),
        getPublicSettings().catch(() => null),
      ]);
      setReviewsEnabled(settings?.allow_customer_reviews !== false);
      setItems(rows);
      setDrafts(Object.fromEntries(rows.map((r) => [lineKey(r.product_id), draftFromItem(r)])));
    } catch (err) {
      setLoadError(toThaiMessage(err));
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const patchDraft = (productId: number, patch: Partial<LineDraft>) => {
    setDrafts((prev) => {
      const current = prev[lineKey(productId)];
      if (!current) return prev;
      return { ...prev, [lineKey(productId)]: { ...current, ...patch } };
    });
  };

  const setBusy = (key: string, on: boolean) => {
    if (on) busyRef.current.add(key);
    else busyRef.current.delete(key);
    setBusyKeys(Array.from(busyRef.current));
  };

  const pickPhoto = async (item: ReviewableItem) => {
    const draft = drafts[lineKey(item.product_id)];
    if (!draft || !draft.editable || !reviewsEnabled) return;
    if (draft.photos.length >= REVIEW_MAX_PHOTOS) {
      Alert.alert('แนบรูปได้สูงสุด', `แนบได้ไม่เกิน ${REVIEW_MAX_PHOTOS} รูป`);
      return;
    }
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.9,
      });
      if (!result.canceled && result.assets[0]) {
        patchDraft(item.product_id, {
          photos: [...draft.photos, { kind: 'local', uri: result.assets[0].uri }],
        });
      }
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    }
  };

  const removePhoto = (item: ReviewableItem, index: number) => {
    const draft = drafts[lineKey(item.product_id)];
    if (!draft || !draft.editable) return;
    patchDraft(item.product_id, { photos: draft.photos.filter((_, i) => i !== index) });
  };

  const submitLine = async (item: ReviewableItem) => {
    const key = lineKey(item.product_id);
    if (busyRef.current.has(key)) return;
    const draft = drafts[key];
    if (!draft || orderId === null) return;
    if (!reviewsEnabled) {
      Alert.alert('ระบบรีวิวปิดอยู่ชั่วคราว', 'ขณะนี้ยังไม่เปิดให้รีวิวสินค้า');
      return;
    }
    if (!Number.isInteger(draft.rating) || draft.rating < 1 || draft.rating > 5) {
      Alert.alert('ข้อมูลไม่ครบ', 'กรุณาให้คะแนน 1–5 ดาว');
      return;
    }
    const comment = draft.comment.trim();
    if (comment.length > REVIEW_MAX_COMMENT) {
      Alert.alert('ข้อความยาวเกินไป', `ความคิดเห็นต้องไม่เกิน ${REVIEW_MAX_COMMENT} ตัวอักษร`);
      return;
    }

    setBusy(key, true);
    try {
      // Upload new local photos first (sequentially, keeping the order the buyer chose). Each upload
      // is written back into the draft as a `remote` entry immediately, so if the RPC below fails a
      // retry reuses those paths instead of uploading (and orphaning) the same files again.
      const finalPaths: string[] = [];
      for (let i = 0; i < draft.photos.length; i++) {
        const photo = draft.photos[i];
        if (photo.kind === 'remote') {
          finalPaths.push(photo.path);
        } else {
          const prepared = await prepareProductImage(photo.uri);
          const { path } = await uploadPublicFile(prepared.uri, 'public-media', 'reviews', prepared.mimeType);
          finalPaths.push(path);
          setDrafts((prev) => {
            const current = prev[key];
            if (!current) return prev;
            const photos = current.photos.map((p, idx) =>
              idx === i && p.kind === 'local' && p.uri === photo.uri ? { kind: 'remote' as const, path } : p
            );
            return { ...prev, [key]: { ...current, photos } };
          });
        }
      }

      const result = await upsertProductReview({
        p_order_id: orderId,
        p_product_id: item.product_id,
        p_rating: draft.rating,
        p_comment: comment === '' ? null : comment,
        p_photo_paths: finalPaths,
      });

      patchDraft(item.product_id, {
        reviewId: result.id,
        editable: true,
        comment,
        photos: finalPaths.map((path) => ({ kind: 'remote' as const, path })),
      });
      Alert.alert('สำเร็จ', result.created ? 'ส่งรีวิวเรียบร้อยแล้ว ขอบคุณที่รีวิวสินค้า' : 'บันทึกการแก้ไขรีวิวแล้ว');
    } catch (err) {
      Alert.alert('ผิดพลาด', reviewErrorMessage(err));
    } finally {
      setBusy(key, false);
    }
  };

  const confirmDelete = (item: ReviewableItem) => {
    const key = lineKey(item.product_id);
    const draft = drafts[key];
    if (!draft || draft.reviewId === null) return;
    Alert.alert('ลบรีวิว', 'ต้องการลบรีวิวสินค้านี้ใช่หรือไม่?', [
      { text: 'ไม่ลบ', style: 'cancel' },
      {
        text: 'ลบรีวิว',
        style: 'destructive',
        onPress: async () => {
          if (busyRef.current.has(key)) return;
          const reviewId = draft.reviewId;
          if (reviewId === null) return;
          setBusy(key, true);
          try {
            await deleteMyReview(reviewId);
            patchDraft(item.product_id, { reviewId: null, rating: 0, comment: '', photos: [], editable: true });
          } catch (err) {
            Alert.alert('ผิดพลาด', reviewErrorMessage(err));
          } finally {
            setBusy(key, false);
          }
        },
      },
    ]);
  };

  const renderLine = (item: ReviewableItem) => {
    const key = lineKey(item.product_id);
    const draft = drafts[key];
    if (!draft) return null;
    const busy = busyKeys.includes(key);
    const canEdit = reviewsEnabled && draft.editable && !busy;
    const hasSavedReview = draft.reviewId !== null;
    const submitLabel = hasSavedReview ? 'บันทึกการแก้ไข' : 'ส่งรีวิว';

    return (
      <View key={key} className="bg-white rounded-card border border-line p-4 mb-4">
        {/* Product */}
        <View className="flex-row items-center mb-3">
          {item.image_url ? (
            <Image source={{ uri: item.image_url }} style={{ width: 52, height: 52, borderRadius: 10 }} resizeMode="cover" className="bg-page" />
          ) : (
            <View style={{ width: 52, height: 52, borderRadius: 10 }} className="bg-page items-center justify-center">
              <Ionicons name="image-outline" size={16} color={colors.ink4} />
            </View>
          )}
          <View className="ml-3 flex-1">
            <Text className="font-kanit-medium text-body text-ink" numberOfLines={2}>{item.product_name}</Text>
            <Text className="font-kanit text-caption text-ink-3 mt-0.5" numberOfLines={1}>{item.shop_name}</Text>
            {item.deadline_at ? (
              <Text className="font-kanit text-caption text-ink-3 mt-0.5">
                รีวิวได้ถึง {formatThaiDateShort(item.deadline_at)}
              </Text>
            ) : null}
          </View>
        </View>

        {/* Rating */}
        <Text className="font-kanit-medium text-small text-ink-2 mb-1">ให้คะแนน</Text>
        <StarRating
          value={draft.rating}
          onChange={(n) => patchDraft(item.product_id, { rating: n })}
          disabled={!canEdit}
        />

        {/* Comment */}
        <Text className="font-kanit-medium text-small text-ink-2 mt-3 mb-1">ความคิดเห็น (ไม่บังคับ)</Text>
        <TextInput
          value={draft.comment}
          onChangeText={(text) => patchDraft(item.product_id, { comment: text })}
          editable={canEdit}
          multiline
          maxLength={REVIEW_MAX_COMMENT}
          placeholder="เล่าประสบการณ์การใช้สินค้านี้..."
          placeholderTextColor={colors.ink4}
          accessibilityLabel="ความคิดเห็นต่อสินค้า"
          className="font-kanit text-body text-ink bg-page border border-line rounded-card px-3 py-2.5"
          style={{ minHeight: 88, textAlignVertical: 'top' }}
        />
        <Text className="font-kanit text-caption text-ink-3 text-right mt-1">
          {draft.comment.length}/{REVIEW_MAX_COMMENT}
        </Text>

        {/* Photos */}
        <Text className="font-kanit-medium text-small text-ink-2 mt-2 mb-2">
          รูปภาพ (สูงสุด {REVIEW_MAX_PHOTOS} รูป)
        </Text>
        <View className="flex-row flex-wrap" style={{ gap: 8 }}>
          {draft.photos.map((photo, index) => {
            const uri = photo.kind === 'remote' ? reviewPhotoUrl(photo.path) : photo.uri;
            return (
              <View key={`${photo.kind}-${index}-${uri}`} style={{ width: 80, height: 80 }}>
                <Image source={{ uri }} accessibilityLabel={`รูปที่ ${index + 1}`} style={{ width: 80, height: 80, borderRadius: 8 }} resizeMode="cover" className="bg-page" />
                {draft.editable && reviewsEnabled ? (
                  <TouchableOpacity
                    onPress={() => removePhoto(item, index)}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={`ลบรูปที่ ${index + 1}`}
                    className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-slate-700 items-center justify-center"
                  >
                    <Ionicons name="close" size={11} color={colors.card} />
                  </TouchableOpacity>
                ) : null}
              </View>
            );
          })}
          {canEdit && draft.photos.length < REVIEW_MAX_PHOTOS ? (
            <TouchableOpacity
              onPress={() => void pickPhoto(item)}
              accessibilityRole="button"
              accessibilityLabel="เพิ่มรูปภาพ"
              className="w-20 h-20 rounded-card border border-dashed border-brand items-center justify-center bg-brand-soft"
            >
              <Ionicons name="camera-outline" size={16} color={colors.brand} />
              <Text className="font-kanit text-caption text-brand mt-1">เพิ่มรูป</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Status / actions */}
        {hasSavedReview && draft.hiddenByAdmin ? (
          <Text className="font-kanit text-caption text-sale mt-4">
            ผู้ดูแลระบบซ่อนรีวิวนี้แล้ว จึงแก้ไขหรือลบเองไม่ได้
          </Text>
        ) : hasSavedReview && !draft.editable ? (
          <Text className="font-kanit text-caption text-ink-3 mt-4">
            แก้ไขรีวิวได้ภายใน 7 วันหลังรีวิว ตอนนี้ดูได้อย่างเดียว
          </Text>
        ) : null}

        {draft.editable && reviewsEnabled ? (
          <TouchableOpacity
            onPress={() => void submitLine(item)}
            disabled={busy || draft.rating < 1}
            style={busy || draft.rating < 1 ? { opacity: 0.5 } : undefined}
            className="bg-brand py-3 rounded-card items-center mt-4"
          >
            {busy ? (
              <ActivityIndicator size="small" color={colors.card} />
            ) : (
              <Text className="font-kanit-medium text-body text-white">{submitLabel}</Text>
            )}
          </TouchableOpacity>
        ) : null}

        {hasSavedReview && !draft.hiddenByAdmin ? (
          <TouchableOpacity
            onPress={() => confirmDelete(item)}
            disabled={busy}
            style={busy ? { opacity: 0.5 } : undefined}
            className="bg-white border border-sale py-3 rounded-card items-center mt-2"
          >
            <Text className="font-kanit-medium text-body text-sale">ลบรีวิว</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title={'รีวิวสินค้า'}/>

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : loadError ? (
        <View className="flex-1 items-center justify-center px-8">
          <Ionicons name="alert-circle-outline" size={40} color={colors.ink4} />
          <Text className="font-kanit-medium text-ink-3 text-body mt-4 text-center">{loadError}</Text>
          <TouchableOpacity onPress={() => void load()} className="mt-5 bg-brand px-6 py-2.5 rounded-card">
            <Text className="font-kanit-medium text-white text-body">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {!reviewsEnabled ? (
            <View className="bg-warn-soft border border-amber-200 rounded-card p-3 mb-4">
              <Text className="font-kanit-medium text-small text-warn">ระบบรีวิวปิดอยู่ชั่วคราว</Text>
              <Text className="font-kanit text-small text-warn mt-1">ตอนนี้ยังไม่สามารถเขียนหรือแก้ไขรีวิวได้</Text>
            </View>
          ) : null}

          {items.length === 0 ? (
            <View className="items-center justify-center py-20">
              <Ionicons name="star-outline" size={28} color={colors.ink4} />
              <Text className="text-small font-kanit-medium text-ink-3 mt-2 text-center">
                ไม่มีสินค้าในคำสั่งซื้อนี้ที่รีวิวได้ในขณะนี้
              </Text>
            </View>
          ) : (
            items.map(renderLine)
          )}
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
