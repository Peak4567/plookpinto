/**
 * Shop owner's rating screen (DESIGN-REVIEWS.md E, shop owner). Everything shown comes from
 * `seller_list_reviews` (summary, distribution, list); the owner can reply once per review
 * (`seller_reply_review`, empty reply removes it) and filter to reviews still awaiting a reply.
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
import { ReviewList } from '../../../components/ReviewList';
import {
  REVIEW_MAX_REPLY,
  sellerListReviews,
  sellerReplyReview,
  type ReviewSummary,
  type SellerReviewItem,
} from '../../../lib/api/reviews';
import { toThaiMessage } from '../../../lib/errors';

const PAGE_SIZE = 20;

export default function ShopRatingScreen() {
  const router = useRouter();

  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [items, setItems] = useState<SellerReviewItem[]>([]);
  const [unrepliedOnly, setUnrepliedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const reqRef = useRef(0);

  // Reply modal state
  const [replyTarget, setReplyTarget] = useState<SellerReviewItem | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const replySubmitRef = useRef(false);

  const loadList = useCallback(async (offset: number, onlyUnreplied: boolean) => {
    const reqId = ++reqRef.current;
    const isFirstPage = offset === 0;
    if (isFirstPage) {
      setLoading(true);
      setError(null);
    } else {
      setLoadingMore(true);
    }
    try {
      const res = await sellerListReviews({
        p_limit: PAGE_SIZE,
        p_offset: offset,
        p_unreplied_only: onlyUnreplied,
      });
      if (reqId !== reqRef.current) return;
      setSummary(res.summary);
      setItems((prev) => (isFirstPage ? res.items : [...prev, ...res.items]));
      setHasMore(res.items.length === PAGE_SIZE);
    } catch (err) {
      if (reqId !== reqRef.current) return;
      // First-page failure shows the retry state; a failed "load more" keeps the list as is.
      if (isFirstPage) setError(toThaiMessage(err));
    } finally {
      if (reqId === reqRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadList(0, unrepliedOnly);
  }, [loadList, unrepliedOnly]);

  const changeFilter = (onlyUnreplied: boolean) => {
    if (onlyUnreplied === unrepliedOnly) return;
    setSummary(null);
    setItems([]);
    setHasMore(false);
    setUnrepliedOnly(onlyUnreplied);
  };

  const openReply = (item: SellerReviewItem) => {
    setReplyTarget(item);
    setReplyText(item.seller_reply ?? '');
  };

  const closeReply = () => {
    if (replyBusy) return;
    setReplyTarget(null);
    setReplyText('');
  };

  /** `raw` is passed explicitly (not read from state) so "remove reply" can submit an empty string. */
  const submitReply = async (raw: string) => {
    if (!replyTarget || replySubmitRef.current) return;
    const trimmed = raw.trim();
    if (trimmed.length > REVIEW_MAX_REPLY) {
      Alert.alert('ข้อความยาวเกินไป', `การตอบกลับต้องไม่เกิน ${REVIEW_MAX_REPLY} ตัวอักษร`);
      return;
    }
    const target = replyTarget;
    replySubmitRef.current = true;
    setReplyBusy(true);
    try {
      const res = await sellerReplyReview(target.id, trimmed === '' ? null : trimmed);
      setItems((prev) => {
        // With the "ยังไม่ตอบ" filter on, a newly answered review no longer belongs in the list.
        if (unrepliedOnly && res.seller_reply) return prev.filter((r) => r.id !== target.id);
        return prev.map((r) =>
          r.id === target.id ? { ...r, seller_reply: res.seller_reply, seller_replied_at: res.seller_replied_at } : r
        );
      });
      setReplyTarget(null);
      setReplyText('');
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      replySubmitRef.current = false;
      setReplyBusy(false);
    }
  };

  const confirmRemoveReply = () => {
    if (!replyTarget || replySubmitRef.current) return;
    Alert.alert('ลบการตอบกลับ', 'ต้องการลบการตอบกลับของร้านค้าใช่หรือไม่?', [
      { text: 'ไม่ลบ', style: 'cancel' },
      {
        text: 'ลบการตอบกลับ',
        style: 'destructive',
        onPress: () => void submitReply(''),
      },
    ]);
  };

  const filterChips = (
    <View className="flex-row mb-3" style={{ gap: 8 }}>
      {[
        { key: false, label: 'ทั้งหมด' },
        { key: true, label: 'ยังไม่ตอบ' },
      ].map((chip) => {
        const active = unrepliedOnly === chip.key;
        return (
          <TouchableOpacity
            key={chip.label}
            onPress={() => changeFilter(chip.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            className={`px-4 py-2 rounded-full border ${active ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
          >
            <Text className={`text-xs font-ibm-bold ${active ? 'text-white' : 'text-slate-500'}`}>{chip.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const renderFooter = (item: SellerReviewItem) => (
    <View>
      <Text className="font-ibm text-[10px] text-slate-400 mb-1" numberOfLines={1}>
        สินค้า: {item.product_name}
      </Text>
      {item.status === 'hidden' ? (
        <View className="self-start flex-row items-center bg-red-50 border border-red-200 rounded-full px-2.5 py-1 mb-2">
          <FontAwesome name="eye-slash" size={10} color="#dc2626" />
          <Text className="font-ibm-bold text-[10px] text-red-600 ml-1.5">ถูกซ่อนโดยผู้ดูแลระบบ</Text>
        </View>
      ) : null}
      <TouchableOpacity
        onPress={() => openReply(item)}
        accessibilityRole="button"
        accessibilityLabel={item.seller_reply ? 'แก้ไขการตอบกลับ' : 'ตอบกลับรีวิว'}
        className="self-start flex-row items-center border border-[#5b8c4d] rounded-lg px-3 py-1.5"
      >
        <FontAwesome name="reply" size={11} color="#5b8c4d" />
        <Text className="font-ibm-bold text-xs text-[#5b8c4d] ml-1.5">
          {item.seller_reply ? 'แก้ไขการตอบกลับ' : 'ตอบกลับ'}
        </Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/account/open-shop/manage' as any))}
          className="flex-row items-center"
        >
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center -z-10">
          <Text className="text-xl font-ibm-bold text-[#5b8c4d]">คะแนนเฉลี่ยร้าน</Text>
        </View>
        <View className="w-10" />
      </View>

      {loading && items.length === 0 ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 120 }} showsVerticalScrollIndicator={false}>
          <ReviewList
            summary={summary}
            items={items}
            loading={loading}
            loadingMore={loadingMore}
            hasMore={hasMore}
            error={error !== null}
            onRetry={() => void loadList(0, unrepliedOnly)}
            onLoadMore={() => void loadList(items.length, unrepliedOnly)}
            emptyText={unrepliedOnly ? 'ไม่มีรีวิวที่ยังไม่ได้ตอบกลับ' : 'ยังไม่มีรีวิวจากผู้ซื้อ'}
            headerExtra={filterChips}
            renderItemFooter={renderFooter}
          />
        </ScrollView>
      )}

      <Modal visible={replyTarget !== null} transparent animationType="fade" onRequestClose={closeReply}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 justify-center bg-black/40 px-6">
          <View className="bg-white rounded-2xl p-5">
            <Text className="font-ibm-bold text-base text-slate-800">ตอบกลับรีวิว</Text>
            {replyTarget ? (
              <Text className="font-ibm text-xs text-slate-500 mt-1" numberOfLines={2}>
                ถึง {replyTarget.reviewer_name}: {replyTarget.comment ?? '(ไม่มีความคิดเห็น)'}
              </Text>
            ) : null}
            <TextInput
              value={replyText}
              onChangeText={setReplyText}
              multiline
              maxLength={REVIEW_MAX_REPLY}
              editable={!replyBusy}
              placeholder="ขอบคุณสำหรับรีวิวค่ะ..."
              placeholderTextColor="#94a3b8"
              accessibilityLabel="ข้อความตอบกลับ"
              className="font-ibm text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 mt-3"
              style={{ minHeight: 100, textAlignVertical: 'top' }}
            />
            <Text className="font-ibm text-[10px] text-slate-400 text-right mt-1">
              {replyText.length}/{REVIEW_MAX_REPLY}
            </Text>

            <View className="flex-row mt-4" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={closeReply}
                disabled={replyBusy}
                className="flex-1 py-3 rounded-xl bg-slate-100 items-center"
              >
                <Text className="font-ibm-bold text-sm text-slate-600">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void submitReply(replyText)}
                disabled={replyBusy}
                style={replyBusy ? { opacity: 0.6 } : undefined}
                className="flex-1 py-3 rounded-xl bg-[#5b8c4d] items-center"
              >
                {replyBusy ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text className="font-ibm-bold text-sm text-white">บันทึก</Text>
                )}
              </TouchableOpacity>
            </View>
            {replyTarget?.seller_reply && !replyBusy ? (
              <TouchableOpacity onPress={confirmRemoveReply} className="items-center mt-3">
                <Text className="font-ibm text-xs text-red-500">ลบการตอบกลับ</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
