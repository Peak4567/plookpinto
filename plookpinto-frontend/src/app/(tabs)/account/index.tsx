import { FontAwesome, Ionicons } from '@expo/vector-icons';
import { Link, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import BottomNavigation from '../../../components/BottomNavigation';
import { useAuth } from '../../../context/AuthContext';
import { useInbox } from '../../../context/InboxContext';
import { useAppUpdate } from '../../../lib/appUpdate';
import { ORDER_STATUS_TAB } from '../../../lib/shipping';
import { supabase } from '../../../lib/supabase';

import { colors } from '../../../theme/tokens';
const ROLE_LABEL: Record<string, string> = {
  user: 'สมาชิก',
  staff: 'ทีมงาน',
  admin: 'แอดมินผู้ดูแลระบบ',
};

type PurchaseTab = 'pending' | 'toShip' | 'toReceive' | 'toRate';

// ใช้ ORDER_STATUS_TAB ร่วมกับ history/index.tsx เพื่อให้ตัวเลขเท่ากับรายการที่เห็นในแท็บนั้น

const PURCHASE_SHORTCUTS: { id: PurchaseTab; title: string; icon: any }[] = [
  { id: 'pending', title: 'ที่ต้องชำระ', icon: 'credit-card' },
  { id: 'toShip', title: 'ที่ต้องจัดส่ง', icon: 'archive' },
  { id: 'toReceive', title: 'ที่ต้องได้รับ', icon: 'truck' },
  { id: 'toRate', title: 'ให้คะแนน', icon: 'star-o' },
];

export default function AccountScreen() {
  // Identity comes from the server-verified profile (get_my_profile), never from SecureStore.
  const { status, profile } = useAuth();
  const { unreadCount } = useInbox();
  const { versionLabel, checking: checkingUpdate, checkForUpdate } = useAppUpdate();
  const isLoggedIn = status === 'signedIn' && profile !== null;
  const currentUsername = profile?.username ?? '-';
  const displayName = profile
    ? [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.username
    : "-";
  const avatarUrl = profile?.avatar_url ?? "";
  const userLevel = profile?.level ?? "user";

  const [counts, setCounts] = useState<Record<string, number>>({});
  const profileId = profile?.id;

  useFocusEffect(
    useCallback(() => {
      if (!isLoggedIn || !profileId) {
        setCounts({});
        return;
      }
      let cancelled = false;
      (async () => {
        const { data, error } = await supabase.from('orders').select('status').eq('user_id', profileId);
        if (cancelled || error || !Array.isArray(data)) return;
        const next: Record<string, number> = {};
        for (const row of data as { status: string }[]) {
          const tab = ORDER_STATUS_TAB[row.status];
          if (tab) next[tab] = (next[tab] ?? 0) + 1;
        }
        setCounts(next);
      })().catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [isLoggedIn, profileId])
  );

  const menuItems: { id: number; title: string; icon: any; href: string; badge?: number }[] = [
    { id: 1, title: 'เปิดร้านค้า', icon: 'shopping-bag', href: '/account/open-shop' },
    { id: 2, title: 'ไลฟ์ และวิดีโอ', icon: 'video-camera', href: '/video' },
    ...(isLoggedIn
      ? [
          { id: 5, title: 'การแจ้งเตือน', icon: 'bell-o', href: '/notification', badge: unreadCount },
          { id: 6, title: 'คูปองของฉัน', icon: 'ticket', href: '/coupons' },
          { id: 7, title: 'ความเป็นส่วนตัวและการยินยอม', icon: 'lock', href: '/account/privacy' },
          { id: 8, title: 'ข้อกำหนดการใช้งาน', icon: 'gavel', href: '/legal/terms' },
        ]
      : []),
    { id: 3, title: 'ศูนย์ช่วยเหลือ', icon: 'support', href: '/help-center' },
    { id: 4, title: 'แชทกับเรา', icon: 'comments', href: '/chat' },
  ];

  return (
    <View className="flex-1 bg-page">
      <View className="bg-brand px-4 pt-14 pb-5">
        <View className="flex-row items-center justify-between">
          <Text className="text-h2 font-kanit-medium text-white">บัญชีของฉัน</Text>

          <View className="flex-row items-center" style={{ gap: 18 }}>
            <Link href="/chat" asChild>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="แชท">
                <Ionicons name="chatbubble-outline" size={21} color={colors.card} />
              </TouchableOpacity>
            </Link>
            <Link href="/cart" asChild>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="ตะกร้าสินค้า">
                <Ionicons name="bag-handle-outline" size={21} color={colors.card} />
              </TouchableOpacity>
            </Link>
            <Link href="/account/settings" asChild>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="ตั้งค่า">
                <Ionicons name="settings-outline" size={23} color={colors.card} />
              </TouchableOpacity>
            </Link>
          </View>
        </View>

        {isLoggedIn ? (
          <Link href="/account/manage-account" asChild>
            <TouchableOpacity className="mt-4 flex-row items-center active:opacity-80">
              <View className="w-16 h-16 rounded-full bg-white/20 items-center justify-center border-2 border-white/40 overflow-hidden">
                {avatarUrl ? (
                  <Image source={{ uri: avatarUrl }} className="w-full h-full" resizeMode="cover" />
                ) : (
                  <Ionicons name="person-outline" size={30} color={colors.card} />
                )}
              </View>
              <View className="ml-3 flex-1">
                <Text className="text-title font-kanit-medium text-white" numberOfLines={1}>{displayName}</Text>
                <Text className="text-small font-kanit text-white/80 mt-0.5" numberOfLines={1}>@{currentUsername}</Text>
                <View className="self-start mt-1.5 px-2 py-0.5 rounded-full bg-white/20 border border-white/30">
                  <Text className="text-caption font-kanit-medium text-white">{ROLE_LABEL[userLevel] ?? ROLE_LABEL.user}</Text>
                </View>
              </View>
              <View className="items-end">
                <Text className="text-caption font-kanit text-white/80 mb-0.5">โปรไฟล์</Text>
                <Ionicons name="chevron-forward" size={14} color={colors.card} />
              </View>
            </TouchableOpacity>
          </Link>
        ) : (
          <View className="mt-4 flex-row items-center">
            <View className="w-16 h-16 rounded-full bg-white/20 items-center justify-center border-2 border-white/40">
              <Ionicons name="person-outline" size={30} color={colors.card} />
            </View>
            <View className="ml-3 flex-1">
              <Text className="text-title font-kanit-medium text-white">ยังไม่ได้เข้าสู่ระบบ</Text>
              <Text className="text-small font-kanit text-white/80 mt-0.5">เข้าสู่ระบบเพื่อดูคำสั่งซื้อและโปรไฟล์</Text>
            </View>
          </View>
        )}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 20 }}
        showsVerticalScrollIndicator={false}
      >

        {!isLoggedIn && (
          <View className="flex-row mx-4 mt-4 justify-between">
            <Link href="/login" asChild>
              <TouchableOpacity className="bg-brand rounded-card py-2.5 flex-1 mr-1.5 flex-row items-center justify-center active:bg-brand-dark">
                <Ionicons name="log-in-outline" size={14} color="white" />
                <Text className="text-small font-kanit-medium text-white ml-1.5">เข้าสู่ระบบ</Text>
              </TouchableOpacity>
            </Link>

            <Link href="/register" asChild>
              <TouchableOpacity className="bg-white border border-brand rounded-card py-2.5 flex-1 ml-1.5 flex-row items-center justify-center active:bg-page">
                <Ionicons name="person-add-outline" size={13} color={colors.brand} />
                <Text className="text-small font-kanit-medium text-brand ml-1.5">สมัครสมาชิก</Text>
              </TouchableOpacity>
            </Link>
          </View>
        )}

        {/* บริการทางการเงิน */}
        <Text className="mx-4 mt-6 mb-2 text-body font-kanit-medium text-ink">บริการทางการเงิน</Text>
        <View className="flex-row mx-4">
          <Link href="/account/bank-account" asChild>
            <TouchableOpacity className="flex-1 bg-white rounded-card border border-line p-3.5 mr-1.5 active:bg-page">
              <View className="mb-2.5">
                <Ionicons name="business-outline" size={15} color={colors.brand} />
              </View>
              <Text className="text-small font-kanit-medium text-ink">บัญชีธนาคาร</Text>
              <Text className="text-caption font-kanit-medium text-ink-3 mt-0.5">รับเงิน/รับเงินคืน</Text>
            </TouchableOpacity>
          </Link>

          <Link href="/promotions" asChild>
            <TouchableOpacity className="flex-1 bg-white rounded-card border border-line p-3.5 ml-1.5 active:bg-page">
              <View className="mb-2.5">
                <Ionicons name="gift-outline" size={15} color={colors.warn} />
              </View>
              <Text className="text-small font-kanit-medium text-ink">โปรโมชั่น &amp; แคมเปญ</Text>
              <Text className="text-caption font-kanit-medium text-ink-3 mt-0.5">คูปองและส่วนลด</Text>
            </TouchableOpacity>
          </Link>
        </View>

        {/* การซื้อของฉัน */}
        <View className="mx-4 mt-5 flex-row items-center justify-between">
          <Text className="text-body font-kanit-medium text-ink">การซื้อของฉัน</Text>
          <Link href="/history" asChild>
            <TouchableOpacity className="flex-row items-center">
              <Text className="text-caption font-kanit-medium text-brand">ดูประวัติการสั่งซื้อ</Text>
              <Ionicons name="chevron-forward" size={10} color={colors.brand} style={{ marginLeft: 3 }} />
            </TouchableOpacity>
          </Link>
        </View>

        <View className="mx-4 mt-2 bg-white rounded-card border border-line flex-row justify-around py-3">
          {PURCHASE_SHORTCUTS.map((item) => {
            const count = isLoggedIn ? counts[item.id] ?? 0 : 0;
            return (
              <Link
                key={item.id}
                href={{ pathname: '/history', params: { status: item.id } }}
                asChild
              >
                <TouchableOpacity
                  className="items-center px-2 py-1.5 active:opacity-70"
                  accessibilityRole="button"
                  accessibilityLabel={count > 0 ? `${item.title} ${count} รายการ` : item.title}
                >
                  <View className="w-10 h-10 rounded-full bg-brand-soft items-center justify-center mb-1">
                    <FontAwesome name={item.icon} size={17} color={colors.brand} />
                  </View>
                  {count > 0 && (
                    <View className="absolute top-0 right-1 bg-sale rounded-full min-w-4 h-4 px-1 items-center justify-center border border-white">
                      <Text className="text-caption font-kanit-medium text-white">{count > 99 ? '99+' : count}</Text>
                    </View>
                  )}
                  <Text className="text-caption font-kanit-medium text-ink-2 text-center">{item.title}</Text>
                </TouchableOpacity>
              </Link>
            );
          })}
        </View>

        <Text className="mx-4 mt-6 mb-2 text-body font-kanit-medium text-ink">อื่นๆ</Text>
        <View className="mx-4 bg-white rounded-card border border-line overflow-hidden">
          {menuItems.map((item, index) => {
            const Content = (
              <TouchableOpacity
                key={item.id}
                className={`flex-row items-center justify-between p-3.5 active:bg-page ${
                  index !== menuItems.length - 1 ? 'border-b border-line' : ''
                }`}
              >
                <View className="flex-row items-center">
                  <View className="w-6 items-center">
                    <FontAwesome name={item.icon as any} size={16} color={colors.brand} />
                  </View>
                  <Text className="text-small font-kanit-medium text-ink ml-2">
                    {item.title}
                  </Text>
                </View>
                <View className="flex-row items-center">
                  {item.badge ? (
                    <View className="bg-sale rounded-full min-w-4 h-4 px-1 items-center justify-center mr-2">
                      <Text className="text-caption font-kanit-medium text-white">{item.badge > 99 ? '99+' : item.badge}</Text>
                    </View>
                  ) : null}
                  <Ionicons name="chevron-forward" size={12} color={colors.ink4} />
                </View>
              </TouchableOpacity>
            );

            return item.href ? (
              <Link href={item.href as any} asChild key={item.id}>
                {Content}
              </Link>
            ) : (
              <React.Fragment key={item.id}>
                {Content}
              </React.Fragment>
            );
          })}
        </View>

        {isLoggedIn && (userLevel === 'staff' || userLevel === 'admin') && (
          <View className="mx-4 mt-4">
            <Link href="/staff" asChild>
              <TouchableOpacity className="bg-white rounded-card py-3.5 items-center justify-center border border-line active:bg-page">
                <Text className="text-small font-kanit-medium text-ink-2 tracking-wide">งานทีมงาน</Text>
              </TouchableOpacity>
            </Link>
          </View>
        )}

        {isLoggedIn && userLevel === 'admin' && (
          <View className="mx-4 mt-4">
            <Link href="/admin" asChild>
              <TouchableOpacity className="bg-white rounded-card py-3.5 items-center justify-center border border-line active:bg-page">
                <Text className="text-small font-kanit-medium text-ink-2 tracking-wide">เข้าสู่ระบบสั่งการแอดมิน</Text>
              </TouchableOpacity>
            </Link>
          </View>
        )}

        <View className="mx-4 mt-4 bg-white rounded-card border border-line p-3.5 flex-row items-center justify-between">
          <View className="flex-1 mr-3">
            <Text className="text-small font-kanit-medium text-ink">PlookPinto</Text>
            <Text className="text-caption font-kanit text-ink-3 mt-0.5" numberOfLines={2}>
              เวอร์ชัน {versionLabel}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => void checkForUpdate()}
            disabled={checkingUpdate}
            accessibilityRole="button"
            accessibilityLabel="ตรวจสอบอัปเดต"
            accessibilityState={{ disabled: checkingUpdate }}
            className="px-3 py-1.5 rounded-card bg-brand-soft border border-brand/30 flex-row items-center active:bg-brand-soft"
          >
            {checkingUpdate ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <>
                <Ionicons name="refresh" size={10} color={colors.brand} style={{ marginRight: 4 }} />
                <Text className="text-caption font-kanit-medium text-brand">ตรวจสอบอัปเดต</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      <BottomNavigation />
    </View>
  );
}
