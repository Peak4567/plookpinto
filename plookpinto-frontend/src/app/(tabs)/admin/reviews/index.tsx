/**
 * Admin review moderation (DESIGN-REVIEWS.md rule 6). Lists all reviews with a status filter and
 * search (`admin_list_reviews`); hide (with a required-looking note) or unhide (`admin_moderate_review`).
 */
import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ReviewList } from '../../../../components/ReviewList';
import {
  adminListReviews,
  adminModerateReview,
  type AdminReviewItem,
  type ReviewVisibilityStatus,
} from '../../../../lib/api/reviews';
import { toThaiMessage } from '../../../../lib/errors';

type StatusFilter = ReviewVisibilityStatus | null;

const STATUS_TABS: { key: StatusFilter; label: string }[] = [
  { key: null, label: 'ทั้งหมด' },
  { key: 'visible', label: 'แสดงอยู่' },
  { key: 'hidden', label: 'ถูกซ่อน' },
  { key: 'deleted', label: 'ถูกลบโดยผู้ใช้' },
];

const STATUS_BADGE: Record<ReviewVisibilityStatus, { label: string; bg: string; text: string }> = {
  visible: { label: 'แสดงอยู่', bg: 'bg-emerald-50', text: 'text-emerald-700' },
  hidden: { label: 'ถูกซ่อน', bg: 'bg-red-50', text: 'text-red-600' },
  deleted: { label: 'ถูกลบ', bg: 'bg-slate-100', text: 'text-slate-500' },
};

const PAGE_SIZE = 50;
const NOTE_MAX = 300;

export default function AdminReviewsScreen() {
  const router = useRouter();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState<string | null>(null);
  const [items, setItems] = useState<AdminReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const reqRef = useRef(0);

  // Hide modal
  const [hideTarget, setHideTarget] = useState<AdminReviewItem | null>(null);
  const [hideNote, setHideNote] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const moderateRef = useRef(false);

  const loadList = useCallback(
    async (offset: number, status: StatusFilter, query: string | null) => {
      const reqId = ++reqRef.current;
      const isFirstPage = offset === 0;
      if (isFirstPage) {
        setLoading(true);
        setError(null);
      } else {
        setLoadingMore(true);
      }
      try {
        const res = await adminListReviews({
          p_status: status,
          p_limit: PAGE_SIZE,
          p_offset: offset,
          p_search: query,
        });
        if (reqId !== reqRef.current) return;
        setItems((prev) => (isFirstPage ? res.items : [...prev, ...res.items]));
        setHasMore(res.items.length === PAGE_SIZE);
      } catch (err) {
        if (reqId !== reqRef.current) return;
        if (isFirstPage) setError(toThaiMessage(err));
      } finally {
        if (reqId === reqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    void loadList(0, statusFilter, search);
  }, [loadList, statusFilter, search]);

  const submitSearch = () => {
    const q = searchInput.trim();
    setItems([]);
    setHasMore(false);
    setSearch(q === '' ? null : q);
  };

  const changeStatus = (next: StatusFilter) => {
    if (next === statusFilter) return;
    setItems([]);
    setHasMore(false);
    setStatusFilter(next);
  };

  const applyModeration = async (review: AdminReviewItem, status: 'visible' | 'hidden', note: string | null) => {
    if (moderateRef.current) return;
    moderateRef.current = true;
    setBusyId(review.id);
    try {
      const res = await adminModerateReview({ p_review_id: review.id, p_status: status, p_note: note });
      setItems((prev) =>
        prev.map((r) =>
          r.id === review.id
            ? { ...r, status: res.status, moderation_note: status === 'hidden' ? note : null }
            : r
        )
      );
      setHideTarget(null);
      setHideNote('');
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      moderateRef.current = false;
      setBusyId(null);
    }
  };

  const confirmUnhide = (review: AdminReviewItem) => {
    Alert.alert('แสดงรีวิวอีกครั้ง', 'ต้องการให้รีวิวนี้แสดงในหน้าสินค้าอีกครั้งใช่หรือไม่?', [
      { text: 'ยกเลิก', style: 'cancel' },
      { text: 'แสดงรีวิว', onPress: () => void applyModeration(review, 'visible', null) },
    ]);
  };

  const openHide = (review: AdminReviewItem) => {
    setHideTarget(review);
    setHideNote(review.moderation_note ?? '');
  };

  const submitHide = () => {
    if (!hideTarget || moderateRef.current) return;
    const note = hideNote.trim();
    if (note.length > NOTE_MAX) {
      Alert.alert('ข้อความยาวเกินไป', `หมายเหตุต้องไม่เกิน ${NOTE_MAX} ตัวอักษร`);
      return;
    }
    void applyModeration(hideTarget, 'hidden', note === '' ? null : note);
  };

  const renderFooter = (review: AdminReviewItem) => {
    const badge = STATUS_BADGE[review.status];
    const busy = busyId === review.id;
    return (
      <View>
        <View className="flex-row items-center justify-between mb-1.5">
          <View className={`rounded-full px-2.5 py-1 ${badge.bg}`}>
            <Text className={`font-ibm-bold text-[10px] ${badge.text}`}>{badge.label}</Text>
          </View>
          <Text className="font-ibm text-[10px] text-slate-400">#{review.order_id}</Text>
        </View>
        <Text className="font-ibm text-[10px] text-slate-500" numberOfLines={1}>
          สินค้า: {review.product_name}
        </Text>
        <Text className="font-ibm text-[10px] text-slate-500" numberOfLines={1}>
          ร้าน: {review.shop_name}
        </Text>
        {review.moderation_note ? (
          <Text className="font-ibm text-[10px] text-red-500 mt-1">หมายเหตุ: {review.moderation_note}</Text>
        ) : null}

        {review.status === 'visible' ? (
          <TouchableOpacity
            onPress={() => openHide(review)}
            disabled={busy}
            style={busy ? { opacity: 0.5 } : undefined}
            className="self-start flex-row items-center border border-red-300 rounded-lg px-3 py-1.5 mt-2"
          >
            <FontAwesome name="eye-slash" size={11} color="#dc2626" />
            <Text className="font-ibm-bold text-xs text-red-600 ml-1.5">ซ่อนรีวิว</Text>
          </TouchableOpacity>
        ) : null}
        {review.status === 'hidden' ? (
          <TouchableOpacity
            onPress={() => confirmUnhide(review)}
            disabled={busy}
            style={busy ? { opacity: 0.5 } : undefined}
            className="self-start flex-row items-center border border-[#5b8c4d] rounded-lg px-3 py-1.5 mt-2"
          >
            <FontAwesome name="eye" size={11} color="#5b8c4d" />
            <Text className="font-ibm-bold text-xs text-[#5b8c4d] ml-1.5">แสดงรีวิว</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="font-ibm-bold text-base text-slate-800">รีวิวสินค้า</Text>
        <View className="w-14" />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="bg-white border-b border-slate-200" style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ paddingHorizontal: 8, alignItems: 'center' }}>
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <TouchableOpacity
              key={tab.label}
              onPress={() => changeStatus(tab.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className={`py-3 px-3 border-b-2 ${active ? 'border-[#5b8c4d]' : 'border-transparent'}`}
            >
              <Text className={`text-xs ${active ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm-bold text-slate-500'}`}>{tab.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <View className="flex-row items-center px-4 py-3" style={{ gap: 8 }}>
        <TextInput
          value={searchInput}
          onChangeText={setSearchInput}
          onSubmitEditing={submitSearch}
          returnKeyType="search"
          placeholder="ค้นหาจากความคิดเห็น / ชื่อสินค้า / ชื่อร้าน"
          placeholderTextColor="#94a3b8"
          accessibilityLabel="ค้นหารีวิว"
          className="flex-1 font-ibm text-sm text-slate-800 bg-white border border-slate-200 rounded-xl px-3 py-2"
        />
        <TouchableOpacity onPress={submitSearch} className="bg-[#5b8c4d] px-4 py-2.5 rounded-xl">
          <Text className="font-ibm-bold text-xs text-white">ค้นหา</Text>
        </TouchableOpacity>
      </View>

      {loading && items.length === 0 ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <ReviewList
            items={items}
            loading={loading}
            loadingMore={loadingMore}
            hasMore={hasMore}
            error={error !== null}
            onRetry={() => void loadList(0, statusFilter, search)}
            onLoadMore={() => void loadList(items.length, statusFilter, search)}
            emptyText="ไม่พบรีวิวตามเงื่อนไขที่เลือก"
            renderItemFooter={renderFooter}
          />
        </ScrollView>
      )}

      <Modal visible={hideTarget !== null} transparent animationType="fade" onRequestClose={() => !busyId && setHideTarget(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 justify-center bg-black/40 px-6">
          <View className="bg-white rounded-2xl p-5">
            <Text className="font-ibm-bold text-base text-slate-800">ซ่อนรีวิว</Text>
            <Text className="font-ibm text-xs text-slate-500 mt-1">
              รีวิวที่ถูกซ่อนจะไม่แสดงในหน้าสินค้าและไม่นับในคะแนนเฉลี่ย
            </Text>
            <TextInput
              value={hideNote}
              onChangeText={setHideNote}
              multiline
              maxLength={NOTE_MAX}
              editable={busyId === null}
              placeholder="หมายเหตุ เช่น ภาษาไม่สุภาพ / สแปม"
              placeholderTextColor="#94a3b8"
              accessibilityLabel="หมายเหตุการซ่อนรีวิว"
              className="font-ibm text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 mt-3"
              style={{ minHeight: 80, textAlignVertical: 'top' }}
            />
            <View className="flex-row mt-4" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => setHideTarget(null)}
                disabled={busyId !== null}
                className="flex-1 py-3 rounded-xl bg-slate-100 items-center"
              >
                <Text className="font-ibm-bold text-sm text-slate-600">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={submitHide}
                disabled={busyId !== null}
                style={busyId !== null ? { opacity: 0.6 } : undefined}
                className="flex-1 py-3 rounded-xl bg-red-500 items-center"
              >
                {busyId !== null ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text className="font-ibm-bold text-sm text-white">ยืนยันซ่อน</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
