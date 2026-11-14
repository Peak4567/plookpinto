/**
 * Shop owner's rating screen (DESIGN-REVIEWS.md E, shop owner). Everything shown comes from
 * `seller_list_reviews` (summary, distribution, list); the owner can reply once per review
 * (`seller_reply_review`, empty reply removes it) and filter to reviews still awaiting a reply.
 */
import { Ionicons } from '@expo/vector-icons';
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

import { colors } from '../../../theme/tokens';
import { ScreenHeader } from '../../../components/ui';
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
            className={`px-4 py-2 rounded-full border ${active ? 'bg-brand border-brand' : 'bg-white border-line'}`}
          >
            <Text className={`text-small font-kanit-medium ${active ? 'text-white' : 'text-ink-3'}`}>{chip.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const renderFooter = (item: SellerReviewItem) => (
    <View>
      <Text className="font-kanit text-caption text-ink-3 mb-1" numberOfLines={1}>
        สินค้า: {item.product_name}
      </Text>
      {item.status === 'hidden' ? (
        <View className="self-start flex-row items-center bg-sale-soft border border-sale rounded-full px-2.5 py-1 mb-2">
          <Ionicons name="eye-off-outline" size={10} color={colors.sale} />
          <Text className="font-kanit-medium text-caption text-sale ml-1.5">ถูกซ่อนโดยผู้ดูแลระบบ</Text>
        </View>
      ) : null}
      <TouchableOpacity
        onPress={() => openReply(item)}
        accessibilityRole="button"
        accessibilityLabel={item.seller_reply ? 'แก้ไขการตอบกลับ' : 'ตอบกลับรีวิว'}
        className="self-start flex-row items-center border border-brand rounded-card px-3 py-1.5"
      >
        <Ionicons name="arrow-undo-outline" size={11} color={colors.brand} />
        <Text className="font-kanit-medium text-small text-brand ml-1.5">
          {item.seller_reply ? 'แก้ไขการตอบกลับ' : 'ตอบกลับ'}
        </Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title={'คะแนนเฉลี่ยร้าน'}/>

      {loading && items.length === 0 ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color={colors.brand} />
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
          <View className="bg-white rounded-sheet p-5">
            <Text className="font-kanit-medium text-title text-ink">ตอบกลับรีวิว</Text>
            {replyTarget ? (
              <Text className="font-kanit text-small text-ink-3 mt-1" numberOfLines={2}>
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
              placeholderTextColor={colors.ink4}
              accessibilityLabel="ข้อความตอบกลับ"
              className="font-kanit text-body text-ink bg-page border border-line rounded-card px-3 py-2.5 mt-3"
              style={{ minHeight: 100, textAlignVertical: 'top' }}
            />
            <Text className="font-kanit text-caption text-ink-3 text-right mt-1">
              {replyText.length}/{REVIEW_MAX_REPLY}
            </Text>

            <View className="flex-row mt-4" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={closeReply}
                disabled={replyBusy}
                className="flex-1 py-3 rounded-card bg-page items-center"
              >
                <Text className="font-kanit-medium text-body text-ink-2">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void submitReply(replyText)}
                disabled={replyBusy}
                style={replyBusy ? { opacity: 0.6 } : undefined}
                className="flex-1 py-3 rounded-card bg-brand items-center"
              >
                {replyBusy ? (
                  <ActivityIndicator size="small" color={colors.card} />
                ) : (
                  <Text className="font-kanit-medium text-body text-white">บันทึก</Text>
                )}
              </TouchableOpacity>
            </View>
            {replyTarget?.seller_reply && !replyBusy ? (
              <TouchableOpacity onPress={confirmRemoveReply} className="items-center mt-3">
                <Text className="font-kanit text-small text-sale">ลบการตอบกลับ</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
