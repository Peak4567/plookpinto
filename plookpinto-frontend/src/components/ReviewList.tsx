import { Ionicons } from '@expo/vector-icons';
import React, { type ReactNode } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { reviewPhotoUrl, type ReviewItem, type ReviewSummary } from '../lib/api/reviews';
import { formatThaiDateShort } from '../lib/format';
import { StarRating } from './StarRating';

import { colors } from '../theme/tokens';
interface ReviewListProps<T extends ReviewItem> {
  /** Summary header (avg / count / distribution). Omit or pass null to hide the header. */
  summary?: ReviewSummary | null;
  items: T[];
  loading?: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  onLoadMore?: () => void;
  /** Shown when the initial load failed; tapping retries. */
  error?: boolean;
  onRetry?: () => void;
  emptyText?: string;
  /** Extra content under each item (e.g. seller reply button). */
  renderItemFooter?: (item: T) => ReactNode;
  /** Extra content rendered above the list (e.g. filter chips). */
  headerExtra?: ReactNode;
}

const DISTRIBUTION_ORDER = [5, 4, 3, 2, 1] as const;

function SummaryHeader({ summary }: { summary: ReviewSummary }) {
  const avgText = summary.avg_rating === null ? '-' : summary.avg_rating.toFixed(1);
  return (
    <View className="bg-white rounded-card border border-line p-4 mb-3 flex-row items-center justify-between">
      <View className="items-center w-[35%]">
        <Text className="text-3xl font-kanit-medium text-ink">{avgText}</Text>
        <View className="mt-1.5">
          <StarRating value={summary.avg_rating ?? 0} size={11} />
        </View>
        <Text className="text-caption font-kanit-medium text-ink-3 mt-2">
          {summary.count > 0 ? `จากทั้งหมด ${summary.count} รีวิว` : 'ยังไม่มีรีวิว'}
        </Text>
      </View>
      <View className="w-[60%] border-l border-line pl-4" style={{ gap: 4 }}>
        {DISTRIBUTION_ORDER.map((star) => {
          const n = summary.distribution[String(star) as '1' | '2' | '3' | '4' | '5'] ?? 0;
          const pct = summary.count > 0 ? Math.round((n / summary.count) * 100) : 0;
          return (
            <View key={star} className="flex-row items-center">
              <Text className="text-caption font-kanit-medium text-ink-3 w-8">{star} ดาว</Text>
              <View className="flex-1 h-2 bg-page rounded-full mx-2 overflow-hidden">
                <View style={{ width: `${pct}%` }} className="h-full bg-amber-400 rounded-full" />
              </View>
              <Text className="text-caption font-kanit-medium text-ink-3 w-6 text-right">{n}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function ReviewCard<T extends ReviewItem>({
  item,
  renderItemFooter,
}: {
  item: T;
  renderItemFooter?: (item: T) => ReactNode;
}) {
  return (
    <View className="bg-white rounded-card border border-line p-4 mb-3">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center flex-1">
          <View className="w-8 h-8 rounded-full bg-brand-soft items-center justify-center mr-2.5">
            <Ionicons name="person-outline" size={13} color={colors.brand} />
          </View>
          <View className="flex-1">
            <Text className="font-kanit-medium text-small text-ink" numberOfLines={1}>
              {item.reviewer_name}
            </Text>
            <Text className="font-kanit text-caption text-ink-3 mt-0.5">{formatThaiDateShort(item.created_at)}</Text>
          </View>
        </View>
        <StarRating value={item.rating} size={11} />
      </View>

      {item.comment ? (
        <Text className="font-kanit text-body text-ink-2 leading-5 mt-2.5">
          {item.comment}
          {item.edited ? <Text className="font-kanit text-caption text-ink-3">{'  (แก้ไขแล้ว)'}</Text> : null}
        </Text>
      ) : item.edited ? (
        <Text className="font-kanit text-caption text-ink-3 mt-2">(แก้ไขแล้ว)</Text>
      ) : null}

      {item.photo_paths.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-2.5" contentContainerStyle={{ gap: 8 }}>
          {item.photo_paths.map((path) => (
            <Image
              key={path}
              source={{ uri: reviewPhotoUrl(path) }}
              accessibilityLabel="รูปประกอบรีวิว"
              style={{ width: 72, height: 72, borderRadius: 8 }}
              resizeMode="cover"
              className="bg-page"
            />
          ))}
        </ScrollView>
      ) : null}

      {item.seller_reply ? (
        <View className="bg-page rounded-card p-3 mt-3 border border-line">
          <View className="flex-row items-center mb-1">
            <Ionicons name="arrow-undo-outline" size={10} color={colors.brand} />
            <Text className="font-kanit-medium text-caption text-brand-dark ml-1.5">การตอบกลับจากร้านค้า</Text>
            {item.seller_replied_at ? (
              <Text className="font-kanit text-caption text-ink-3 ml-auto">{formatThaiDateShort(item.seller_replied_at)}</Text>
            ) : null}
          </View>
          <Text className="font-kanit text-small text-ink-2 leading-5">{item.seller_reply}</Text>
        </View>
      ) : null}

      {renderItemFooter ? <View className="mt-2">{renderItemFooter(item)}</View> : null}
    </View>
  );
}

/**
 * Review summary header + review cards + "load more". Used by the product detail page, the shop
 * owner's rating screen (with `renderItemFooter` for replies) and anything else listing reviews.
 */
export function ReviewList<T extends ReviewItem>({
  summary,
  items,
  loading = false,
  loadingMore = false,
  hasMore = false,
  onLoadMore,
  error = false,
  onRetry,
  emptyText = 'ยังไม่มีรีวิวจากผู้ซื้อ',
  renderItemFooter,
  headerExtra,
}: ReviewListProps<T>) {
  return (
    <View>
      {summary ? <SummaryHeader summary={summary} /> : null}
      {headerExtra}

      {loading ? (
        <View className="py-8 items-center">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : error ? (
        <View className="items-center py-6">
          <Text className="font-kanit text-small text-sale">โหลดรีวิวไม่สำเร็จ</Text>
          {onRetry ? (
            <TouchableOpacity onPress={onRetry} className="mt-3 bg-brand px-5 py-2 rounded-card">
              <Text className="font-kanit-medium text-white text-small">ลองใหม่</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : items.length === 0 ? (
        <View className="items-center py-8">
          <Ionicons name="chatbubble-outline" size={26} color={colors.ink4} />
          <Text className="font-kanit text-small text-ink-3 mt-2">{emptyText}</Text>
        </View>
      ) : (
        items.map((item) => <ReviewCard key={item.id} item={item} renderItemFooter={renderItemFooter} />)
      )}

      {!loading && !error && hasMore && onLoadMore ? (
        <TouchableOpacity
          onPress={onLoadMore}
          disabled={loadingMore}
          className="items-center py-3 rounded-card border border-line bg-white"
        >
          {loadingMore ? (
            <ActivityIndicator size="small" color={colors.brand} />
          ) : (
            <Text className="font-kanit-medium text-small text-brand">ดูรีวิวเพิ่มเติม</Text>
          )}
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export default ReviewList;
