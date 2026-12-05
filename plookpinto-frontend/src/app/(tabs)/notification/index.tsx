import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, RefreshControl, Text, TouchableOpacity, View } from 'react-native';
import { useInbox } from '../../../context/InboxContext';
import { listMyInbox, markAllInboxRead, markInboxRead, type InboxItem } from '../../../lib/api/inbox';
import { toThaiMessage } from '../../../lib/errors';
import { formatDate } from '../../../lib/format';
import { isAllowedRoute } from '../../../lib/routes';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
const PAGE_SIZE = 30;

type FilterKey = 'all' | 'unread';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'unread', label: 'ยังไม่อ่าน' },
];

interface KindStyle {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
}

/** Visual per outbox kind (DESIGN-NOTIFICATIONS C/F). Unknown kinds fall back to a generic bell. */
/** Kinds produced by the BE-7 triggers (`20261018000650`) and admin announcements. */
const KIND_STYLE: Record<string, KindStyle> = {
  payment_confirmed: { label: 'การชำระเงิน', icon: 'checkmark-circle', color: colors.brand },
  new_order: { label: 'คำสั่งซื้อ', icon: 'bag-handle-outline', color: colors.brand },
  order_shipped: { label: 'การจัดส่ง', icon: 'car-outline', color: colors.info },
  order_to_school: { label: 'รับสินค้า', icon: 'car-outline', color: colors.info },
  order_ready: { label: 'รับสินค้า', icon: 'bag-handle-outline', color: colors.brand },
  order_unclaimed: { label: 'รับสินค้า', icon: 'alert-circle-outline', color: colors.warn },
  order_completed: { label: 'คำสั่งซื้อ', icon: 'checkmark-circle', color: colors.brand },
  order_cancelled: { label: 'คำสั่งซื้อ', icon: 'close-circle-outline', color: colors.sale },
  pickup_reminder: { label: 'รับสินค้า', icon: 'time-outline', color: colors.warn },
  pickup_postponed: { label: 'รับสินค้า', icon: 'calendar-outline', color: colors.warn },
  return_decided: { label: 'คืนเงิน', icon: 'arrow-undo-outline', color: colors.sale },
  payout_sent: { label: 'การโอนเงิน', icon: 'business-outline', color: colors.brand },
  refund_sent: { label: 'คืนเงิน', icon: 'arrow-undo-outline', color: colors.sale },
  announcement: { label: 'ประกาศ', icon: 'megaphone-outline', color: colors.info },
};

const DEFAULT_KIND_STYLE: KindStyle = { label: 'แจ้งเตือน', icon: 'notifications-outline', color: colors.ink2 };

type CategoryKey = 'all' | 'orders' | 'benefits' | 'system';

const CATEGORIES: { key: CategoryKey; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'orders', label: 'คำสั่งซื้อ' },
  { key: 'benefits', label: 'สิทธิประโยชน์' },
  { key: 'system', label: 'ระบบ' },
];

/** Client-side grouping for the category tabs; kinds not listed here (incl. announcements) fall under "ระบบ". */
const KIND_CATEGORY: Record<string, Exclude<CategoryKey, 'all'>> = {
  payment_confirmed: 'orders',
  new_order: 'orders',
  order_shipped: 'orders',
  order_to_school: 'orders',
  order_ready: 'orders',
  order_unclaimed: 'orders',
  order_completed: 'orders',
  order_cancelled: 'orders',
  pickup_reminder: 'orders',
  pickup_postponed: 'orders',
  return_decided: 'orders',
  payout_sent: 'orders',
  refund_sent: 'orders',
  coupon: 'benefits',
  promotion: 'benefits',
  announcement: 'system',
};

function kindCategory(kind: string): Exclude<CategoryKey, 'all'> {
  return KIND_CATEGORY[kind] ?? 'system';
}

function kindStyle(kind: string): KindStyle {
  return KIND_STYLE[kind] ?? DEFAULT_KIND_STYLE;
}

/** Thai relative time ("5 นาทีที่แล้ว"); falls back to a short Thai date after a week. */
function formatRelativeTh(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const minutes = Math.floor((now - t) / 60_000);
  if (minutes < 1) return 'เมื่อสักครู่';
  if (minutes < 60) return `${minutes} นาทีที่แล้ว`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ชั่วโมงที่แล้ว`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} วันที่แล้ว`;
  return formatDate(iso);
}

/** Appends `next` to `prev`, skipping ids already present (cursor pages can overlap on refresh). */
function mergeUnique(prev: InboxItem[], next: InboxItem[]): InboxItem[] {
  const seen = new Set(prev.map((i) => i.id));
  return [...prev, ...next.filter((i) => !seen.has(i.id))];
}

export default function NotificationScreen() {
  const router = useRouter();
  const { unreadCount, refresh, setUnreadCount } = useInbox();

  const [filter, setFilter] = useState<FilterKey>('all');
  const [category, setCategory] = useState<CategoryKey>('all');
  const [items, setItems] = useState<InboxItem[]>([]);
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  // Latest-request guard: a response for an older filter/page is discarded.
  const reqRef = useRef(0);
  // Double-submit / overlap guards (state is too late within the same tick).
  const loadingMoreRef = useRef(false);
  const markingAllRef = useRef(false);

  const fetchPage = useCallback(
    async (opts: { reset: boolean; unreadOnly: boolean; beforeId: number | null }) => {
      const reqId = ++reqRef.current;
      try {
        const res = await listMyInbox({
          p_limit: PAGE_SIZE,
          p_before_id: opts.beforeId,
          p_unread_only: opts.unreadOnly,
        });
        if (reqId !== reqRef.current) return;
        setItems((prev) => (opts.reset ? res.items : mergeUnique(prev, res.items)));
        setNextBeforeId(res.next_before_id);
        setUnreadCount(res.unread_count);
        setError(null);
      } catch (err) {
        if (reqId !== reqRef.current) return;
        setError(toThaiMessage(err));
      } finally {
        if (reqId === reqRef.current) {
          setLoading(false);
          setRefreshing(false);
          setLoadingMore(false);
          loadingMoreRef.current = false;
        }
      }
    },
    [setUnreadCount]
  );

  // Reload whenever the screen gains focus or the filter changes (covers "refresh on focus").
  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void fetchPage({ reset: true, unreadOnly: filter === 'unread', beforeId: null });
      void refresh();
    }, [filter, fetchPage, refresh])
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void fetchPage({ reset: true, unreadOnly: filter === 'unread', beforeId: null });
    void refresh();
  }, [fetchPage, filter, refresh]);

  const onEndReached = useCallback(() => {
    if (nextBeforeId === null || loading || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    void fetchPage({ reset: false, unreadOnly: filter === 'unread', beforeId: nextBeforeId });
  }, [nextBeforeId, loading, fetchPage, filter]);

  const onMarkAll = async () => {
    if (markingAllRef.current || unreadCount === 0) return;
    markingAllRef.current = true;
    setMarkingAll(true);
    try {
      await markAllInboxRead();
      setItems((prev) => (filter === 'unread' ? [] : prev.map((i) => ({ ...i, is_read: true }))));
      setUnreadCount(0);
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      markingAllRef.current = false;
      setMarkingAll(false);
    }
  };

  const onPressItem = (item: InboxItem) => {
    if (!item.is_read) {
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, is_read: true } : i)));
      setUnreadCount(Math.max(0, unreadCount - 1));
      markInboxRead([item.id])
        .then(() => refresh())
        .catch(() => void refresh());
    }
    if (isAllowedRoute(item.route)) {
      router.push(item.route as Href);
    }
  };

  const now = Date.now();
  const visibleItems = category === 'all' ? items : items.filter((i) => kindCategory(i.kind) === category);
  const emptyText =
    category !== 'all'
      ? 'ไม่มีการแจ้งเตือนในหมวดนี้'
      : filter === 'unread'
        ? 'ไม่มีรายการที่ยังไม่อ่าน'
        : 'ยังไม่มีการแจ้งเตือน';

  const renderItem = ({ item }: { item: InboxItem }) => {
    const style = kindStyle(item.kind);
    const unread = !item.is_read;
    const timeLabel = formatRelativeTh(item.created_at, now);
    return (
      <TouchableOpacity
        onPress={() => onPressItem(item)}
        accessibilityRole="button"
        accessibilityLabel={`${unread ? 'ยังไม่ได้อ่าน ' : ''}${item.title}`}
        className={`flex-row p-4 border-b border-line items-start active:bg-page ${
          unread ? 'bg-brand-soft' : 'bg-white'
        }`}
      >
        <View
          style={{ backgroundColor: `${style.color}15` }}
          className="w-11 h-11 rounded-card items-center justify-center mt-0.5"
        >
          <Ionicons name={style.icon} size={18} color={style.color} />
        </View>

        <View className="flex-1 ml-3.5 pr-2">
          <View className="flex-row items-center justify-between mb-1">
            <Text style={{ color: style.color }} className="text-caption font-kanit-medium uppercase tracking-wider">
              {style.label}
            </Text>
            <Text className="text-caption font-kanit-medium text-ink-3">{timeLabel}</Text>
          </View>

          <Text className="text-body font-kanit-medium text-ink mb-0.5" numberOfLines={2}>
            {item.title}
          </Text>

          <Text className="text-small text-ink-3 font-kanit leading-4" numberOfLines={2}>
            {item.body}
          </Text>
        </View>

        {unread ? <View className="w-2 h-2 bg-emerald-600 rounded-full self-center ml-1" /> : null}
      </TouchableOpacity>
    );
  };

  const listEmpty = () => {
    if (loading) {
      return (
        <View className="py-16 items-center">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      );
    }
    if (error) {
      return (
        <View className="py-16 items-center px-6">
          <Ionicons name="alert-circle-outline" size={28} color={colors.sale} />
          <Text className="font-kanit text-body text-ink-2 mt-3 text-center">{error}</Text>
          <TouchableOpacity
            onPress={() => {
              setLoading(true);
              void fetchPage({ reset: true, unreadOnly: filter === 'unread', beforeId: null });
            }}
            accessibilityRole="button"
            className="mt-4 px-5 py-2.5 rounded-card bg-brand"
          >
            <Text className="font-kanit-medium text-body text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <View className="py-16 items-center px-6">
        <Ionicons name="notifications-outline" size={32} color={colors.ink4} />
        <Text className="font-kanit-medium text-body text-ink-3 mt-3">{emptyText}</Text>
        {category !== 'all' && nextBeforeId !== null ? (
          <TouchableOpacity onPress={onEndReached} accessibilityRole="button" className="mt-4 px-5 py-2.5 rounded-card border border-brand">
            <Text className="font-kanit-medium text-small text-brand">โหลดรายการเก่ากว่า</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  return (
    <View className="flex-1 bg-page">
      {/* ─── แถบหัว Header ─── */}
      <ScreenHeader
        title="การแจ้งเตือน"
        right={
          <TouchableOpacity
            onPress={() => void onMarkAll()}
            disabled={markingAll || unreadCount === 0}
            accessibilityRole="button"
            accessibilityState={{ disabled: markingAll || unreadCount === 0 }}
            className="p-1"
            style={markingAll || unreadCount === 0 ? { opacity: 0.4 } : undefined}
          >
            {markingAll ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <Text className="text-small font-kanit-medium text-brand">อ่านทั้งหมด</Text>
            )}
          </TouchableOpacity>
        }
      />

      {/* ─── ตัวกรอง ─── */}
      <View className="bg-white flex-row px-4 border-b border-line">
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              onPress={() => {
                if (f.key !== filter) {
                  setItems([]);
                  setNextBeforeId(null);
                  setFilter(f.key);
                }
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className={`py-3 mr-5 border-b-2 ${active ? 'border-brand' : 'border-transparent'}`}
            >
              <Text className={`text-small ${active ? 'font-kanit-medium text-brand' : 'font-kanit-medium text-ink-3'}`}>
                {f.label}
                {f.key === 'unread' && unreadCount > 0 ? ` (${unreadCount > 99 ? '99+' : unreadCount})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* ─── หมวดหมู่ ─── */}
      <View className="bg-white flex-row px-3 py-2 border-b border-line">
        {CATEGORIES.map((c) => {
          const active = category === c.key;
          return (
            <TouchableOpacity
              key={c.key}
              onPress={() => setCategory(c.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className={`px-3 py-1.5 mr-2 rounded-full border ${
                active ? 'bg-brand border-brand' : 'bg-white border-line'
              }`}
            >
              <Text className={`text-small font-kanit-medium ${active ? 'text-white' : 'text-ink-3'}`}>{c.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {error && items.length > 0 ? (
        <TouchableOpacity onPress={onRefresh} className="bg-sale-soft px-4 py-2" accessibilityRole="button">
          <Text className="font-kanit text-small text-sale">{error} (แตะเพื่อลองใหม่)</Text>
        </TouchableOpacity>
      ) : null}

      {/* ─── รายการแจ้งเตือน ─── */}
      <FlatList
        data={visibleItems}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        ListEmptyComponent={listEmpty}
        ListFooterComponent={
          loadingMore ? (
            <View className="py-4 items-center">
              <ActivityIndicator size="small" color={colors.brand} />
            </View>
          ) : (
            <DoodleFill />
          )
        }
        ListFooterComponentStyle={{ flexGrow: 1 }}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} colors={[colors.brand]} />}
        contentContainerStyle={visibleItems.length === 0 ? { flexGrow: 1 } : { flexGrow: 1, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}
