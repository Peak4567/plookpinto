import { Ionicons } from '@expo/vector-icons';
import { Link, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Image } from 'expo-image';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import BottomNavigation from '../../../components/BottomNavigation';
import { Badge, DoodleFill, GradientHeader } from '../../../components/ui';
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

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

type PurchaseTab = 'pending' | 'toShip' | 'toReceive' | 'toRate';

// ใช้ ORDER_STATUS_TAB ร่วมกับ history/index.tsx เพื่อให้ตัวเลขเท่ากับรายการที่เห็นในแท็บนั้น

const PURCHASE_SHORTCUTS: { id: PurchaseTab; title: string; icon: IoniconName }[] = [
  { id: 'pending', title: 'ที่ต้องชำระ', icon: 'wallet-outline' as const },
  { id: 'toShip', title: 'ที่ต้องจัดส่ง', icon: 'cube-outline' as const },
  { id: 'toReceive', title: 'ที่ต้องได้รับ', icon: 'bicycle-outline' as const },
  { id: 'toRate', title: 'ให้คะแนน', icon: 'star-outline' as const },
];

export default function AccountScreen() {
  // Identity comes from the server-verified profile (get_my_profile), never from SecureStore.
  const { status, profile, refreshProfile } = useAuth();
  const { unreadCount } = useInbox();
  const { versionLabel, checking: checkingUpdate, checkForUpdate } = useAppUpdate();
  const isLoggedIn = status === 'signedIn' && profile !== null;
  const walletBalance = Number(profile?.wallet_balance ?? 0);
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
      void refreshProfile();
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
    }, [isLoggedIn, profileId, refreshProfile])
  );

  const menuItems: { id: number; title: string; icon: IoniconName; href: string; badge?: number }[] = [
    { id: 1, title: 'เปิดร้านค้า', icon: 'storefront-outline' as const, href: '/account/open-shop' },
    { id: 2, title: 'ไลฟ์ และวิดีโอ', icon: 'videocam-outline' as const, href: '/video' },
    ...(isLoggedIn
      ? [
          { id: 5, title: 'การแจ้งเตือน', icon: 'notifications-outline' as const, href: '/notification', badge: unreadCount },
          { id: 6, title: 'คูปองของฉัน', icon: 'ticket-outline' as const, href: '/coupons' },
          { id: 7, title: 'ความเป็นส่วนตัวและการยินยอม', icon: 'lock-closed-outline' as const, href: '/account/privacy' },
          { id: 8, title: 'ข้อกำหนดการใช้งาน', icon: 'document-text-outline' as const, href: '/legal/terms' },
        ]
      : []),
    { id: 3, title: 'ศูนย์ช่วยเหลือ', icon: 'help-circle-outline' as const, href: '/help-center' },
    { id: 4, title: 'แชทกับเรา', icon: 'chatbubbles-outline' as const, href: '/chat' },
  ];

  return (
    <View className="flex-1 bg-page">
      <GradientHeader tail={110}>
        <View className="px-4 pt-2 pb-5">
          <View className="flex-row items-center justify-between">
            <Text className="text-h2 font-kanit-bold text-ink">บัญชีของฉัน</Text>

            <View className="flex-row items-center" style={{ gap: 18 }}>
              <Link href="/chat" asChild>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="แชท" hitSlop={8}>
                  <Ionicons name="chatbubble-outline" size={22} color={colors.ink} />
                </TouchableOpacity>
              </Link>
              <Link href="/cart" asChild>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="ตะกร้าสินค้า" hitSlop={8}>
                  <Ionicons name="cart-outline" size={22} color={colors.ink} />
                </TouchableOpacity>
              </Link>
              <Link href="/account/settings" asChild>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="ตั้งค่า" hitSlop={8}>
                  <Ionicons name="settings-outline" size={22} color={colors.ink} />
                </TouchableOpacity>
              </Link>
            </View>
          </View>

          {isLoggedIn ? (
            <Link href="/account/manage-account" asChild>
              <TouchableOpacity className="mt-4 flex-row items-center active:opacity-80" accessibilityRole="button">
                <View className="w-16 h-16 rounded-full bg-card items-center justify-center border border-line overflow-hidden">
                  {avatarUrl ? (
                    <Image source={{ uri: avatarUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                  ) : (
                    <Ionicons name="person-outline" size={30} color={colors.ink4} />
                  )}
                </View>
                <View className="ml-3 flex-1">
                  <Text className="text-title font-kanit-bold text-ink" numberOfLines={1}>{displayName}</Text>
                  <Text className="text-small font-kanit text-ink-3 mt-0.5" numberOfLines={1}>@{currentUsername}</Text>
                  <View className="self-start mt-1.5">
                    <Badge variant="soft" text={ROLE_LABEL[userLevel] ?? ROLE_LABEL.user} />
                  </View>
                </View>
                <View className="flex-row items-center">
                  <Text className="text-small font-kanit text-ink-3 mr-0.5">โปรไฟล์</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.ink4} />
                </View>
              </TouchableOpacity>
            </Link>
          ) : (
            <View className="mt-4 flex-row items-center">
              <View className="w-16 h-16 rounded-full bg-card items-center justify-center border border-line">
                <Ionicons name="person-outline" size={30} color={colors.ink4} />
              </View>
              <View className="ml-3 flex-1">
                <Text className="text-title font-kanit-bold text-ink">ยังไม่ได้เข้าสู่ระบบ</Text>
                <Text className="text-small font-kanit text-ink-3 mt-0.5">เข้าสู่ระบบเพื่อดูคำสั่งซื้อและโปรไฟล์</Text>
              </View>
            </View>
          )}
        </View>
      </GradientHeader>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 20 }}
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
        {isLoggedIn && (
          <Link href="/account/wallet" asChild>
            <TouchableOpacity
              className="mx-4 mb-2.5 bg-brand rounded-card p-4 flex-row items-center justify-between active:opacity-90"
              accessibilityRole="button"
            >
              <View className="flex-row items-center flex-1">
                <View className="w-10 h-10 rounded-full bg-white/20 items-center justify-center">
                  <Ionicons name="wallet-outline" size={20} color="#FFFFFF" />
                </View>
                <View className="ml-3 flex-1">
                  <Text className="text-caption font-kanit text-white/85">ยอดเงินคงเหลือ (กระเป๋าเงิน PlookPinto)</Text>
                  <Text className="text-h2 font-kanit-bold text-white mt-0.5">
                    ฿{walletBalance.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </Text>
                </View>
              </View>
              <View className="bg-white/20 px-3 py-1.5 rounded-full flex-row items-center">
                <Text className="text-caption font-kanit-medium text-white">เติมเงิน</Text>
                <Ionicons name="chevron-forward" size={12} color="#FFFFFF" style={{ marginLeft: 2 }} />
              </View>
            </TouchableOpacity>
          </Link>
        )}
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
                    <Ionicons name={item.icon} size={20} color={colors.brand} />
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
                className={`flex-row items-center justify-between px-4 py-3.5 active:bg-page ${
                  index !== menuItems.length - 1 ? 'border-b border-line' : ''
                }`}
              >
                <View className="flex-row items-center">
                  <View className="w-6 items-center">
                    <Ionicons name={item.icon} size={18} color={colors.brand} />
                  </View>
                  <Text className="text-body font-kanit text-ink ml-2">
                    {item.title}
                  </Text>
                </View>
                <View className="flex-row items-center">
                  {item.badge ? (
                    <View className="mr-2">
                      <Badge variant="count" value={item.badge} />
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
        <DoodleFill />
      </ScrollView>

      <BottomNavigation />
    </View>
  );
}
