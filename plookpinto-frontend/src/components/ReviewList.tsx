import { FontAwesome } from '@expo/vector-icons';
import React, { type ReactNode } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { reviewPhotoUrl, type ReviewItem, type ReviewSummary } from '../lib/api/reviews';
import { formatThaiDateShort } from '../lib/labels';
import { StarRating } from './StarRating';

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
    <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3 flex-row items-center justify-between">
      <View className="items-center w-[35%]">
        <Text className="text-3xl font-ibm-bold text-slate-800">{avgText}</Text>
        <View className="mt-1.5">
          <StarRating value={summary.avg_rating ?? 0} size={11} />
        </View>
        <Text className="text-[10px] font-ibm-bold text-slate-400 mt-2">
          {summary.count > 0 ? `จากทั้งหมด ${summary.count} รีวิว` : 'ยังไม่มีรีวิว'}
        </Text>
      </View>
      <View className="w-[60%] border-l border-slate-100 pl-4" style={{ gap: 4 }}>
        {DISTRIBUTION_ORDER.map((star) => {
          const n = summary.distribution[String(star) as '1' | '2' | '3' | '4' | '5'] ?? 0;
          const pct = summary.count > 0 ? Math.round((n / summary.count) * 100) : 0;
          return (
            <View key={star} className="flex-row items-center">
              <Text className="text-[10px] font-ibm-bold text-slate-500 w-8">{star} ดาว</Text>
              <View className="flex-1 h-2 bg-slate-100 rounded-full mx-2 overflow-hidden">
                <View style={{ width: `${pct}%` }} className="h-full bg-amber-400 rounded-full" />
              </View>
              <Text className="text-[10px] font-ibm-bold text-slate-400 w-6 text-right">{n}</Text>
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
    <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center flex-1">
          <View className="w-8 h-8 rounded-full bg-[#eaf4e2] items-center justify-center mr-2.5">
            <FontAwesome name="user" size={13} color="#5b8c4d" />
          </View>
          <View className="flex-1">
            <Text className="font-ibm-bold text-xs text-slate-800" numberOfLines={1}>
              {item.reviewer_name}
            </Text>
            <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">{formatThaiDateShort(item.created_at)}</Text>
          </View>
        </View>
        <StarRating value={item.rating} size={11} />
      </View>

      {item.comment ? (
        <Text className="font-ibm text-sm text-slate-700 leading-5 mt-2.5">
          {item.comment}
          {item.edited ? <Text className="font-ibm text-[10px] text-slate-400">{'  (แก้ไขแล้ว)'}</Text> : null}
        </Text>
      ) : item.edited ? (
        <Text className="font-ibm text-[10px] text-slate-400 mt-2">(แก้ไขแล้ว)</Text>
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
              className="bg-slate-100"
            />
          ))}
        </ScrollView>
      ) : null}

      {item.seller_reply ? (
        <View className="bg-slate-50 rounded-lg p-3 mt-3 border border-slate-100">
          <View className="flex-row items-center mb-1">
            <FontAwesome name="reply" size={10} color="#5b8c4d" />
            <Text className="font-ibm-bold text-[11px] text-[#365c2c] ml-1.5">การตอบกลับจากร้านค้า</Text>
            {item.seller_replied_at ? (
              <Text className="font-ibm text-[10px] text-slate-400 ml-auto">{formatThaiDateShort(item.seller_replied_at)}</Text>
            ) : null}
          </View>
          <Text className="font-ibm text-xs text-slate-600 leading-5">{item.seller_reply}</Text>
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
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : error ? (
        <View className="items-center py-6">
          <Text className="font-ibm text-xs text-red-500">โหลดรีวิวไม่สำเร็จ</Text>
          {onRetry ? (
            <TouchableOpacity onPress={onRetry} className="mt-3 bg-[#5b8c4d] px-5 py-2 rounded-xl">
              <Text className="font-ibm-bold text-white text-xs">ลองใหม่</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : items.length === 0 ? (
        <View className="items-center py-8">
          <FontAwesome name="comment-o" size={26} color="#cbd5e1" />
          <Text className="font-ibm text-xs text-slate-400 mt-2">{emptyText}</Text>
        </View>
      ) : (
        items.map((item) => <ReviewCard key={item.id} item={item} renderItemFooter={renderItemFooter} />)
      )}

      {!loading && !error && hasMore && onLoadMore ? (
        <TouchableOpacity
          onPress={onLoadMore}
          disabled={loadingMore}
          className="items-center py-3 rounded-xl border border-slate-200 bg-white"
        >
          {loadingMore ? (
            <ActivityIndicator size="small" color="#5b8c4d" />
          ) : (
            <Text className="font-ibm-bold text-xs text-[#5b8c4d]">ดูรีวิวเพิ่มเติม</Text>
          )}
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export default ReviewList;
