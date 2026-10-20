import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import BottomNavigation from '../../../components/BottomNavigation';
import { useAuth } from '../../../context/AuthContext';
import { useInbox } from '../../../context/InboxContext';
import { useAppUpdate } from '../../../lib/appUpdate';
import { supabase } from '../../../lib/supabase';

const ROLE_LABEL: Record<string, string> = {
  user: 'สมาชิก',
  staff: 'ทีมงาน',
  admin: 'แอดมินผู้ดูแลระบบ',
};

type PurchaseTab = 'pending' | 'toShip' | 'toReceive' | 'toRate';

// ต้องตรงกับแท็บใน history/index.tsx (STATUS_TO_TAB) เพื่อให้ตัวเลขเท่ากับรายการที่เห็นในแท็บนั้น
const STATUS_TO_TAB: Record<string, string> = {
  pending_payment: 'pending',
  paid: 'toShip',
  preparing: 'toShip',
  shipped: 'toReceive',
  to_school: 'toReceive',
  ready_for_pickup: 'pickup',
  unclaimed: 'pickup',
  completed: 'toRate',
  cancelled: 'other',
};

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
          const tab = STATUS_TO_TAB[row.status];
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
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-[#5b8c4d] px-4 pt-14 pb-5">
        <View className="flex-row items-center justify-between">
          <Text className="text-xl font-ibm-bold text-white">บัญชีของฉัน</Text>

          <View className="flex-row items-center" style={{ gap: 18 }}>
            <Link href="/chat" asChild>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="แชท">
                <FontAwesome name="comment-o" size={21} color="#ffffff" />
              </TouchableOpacity>
            </Link>
            <Link href="/cart" asChild>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="ตะกร้าสินค้า">
                <FontAwesome name="shopping-bag" size={21} color="#ffffff" />
              </TouchableOpacity>
            </Link>
            <Link href="/account/settings" asChild>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="ตั้งค่า">
                <FontAwesome name="cog" size={23} color="#ffffff" />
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
                  <FontAwesome name="user" size={30} color="#ffffff" />
                )}
              </View>
              <View className="ml-3 flex-1">
                <Text className="text-base font-ibm-bold text-white" numberOfLines={1}>{displayName}</Text>
                <Text className="text-xs font-ibm text-white/80 mt-0.5" numberOfLines={1}>@{currentUsername}</Text>
                <View className="self-start mt-1.5 px-2 py-0.5 rounded-full bg-white/20 border border-white/30">
                  <Text className="text-[10px] font-ibm-bold text-white">{ROLE_LABEL[userLevel] ?? ROLE_LABEL.user}</Text>
                </View>
              </View>
              <View className="items-end">
                <Text className="text-[10px] font-ibm text-white/80 mb-0.5">โปรไฟล์</Text>
                <FontAwesome name="chevron-right" size={14} color="#ffffff" />
              </View>
            </TouchableOpacity>
          </Link>
        ) : (
          <View className="mt-4 flex-row items-center">
            <View className="w-16 h-16 rounded-full bg-white/20 items-center justify-center border-2 border-white/40">
              <FontAwesome name="user" size={30} color="#ffffff" />
            </View>
            <View className="ml-3 flex-1">
              <Text className="text-base font-ibm-bold text-white">ยังไม่ได้เข้าสู่ระบบ</Text>
              <Text className="text-xs font-ibm text-white/80 mt-0.5">เข้าสู่ระบบเพื่อดูคำสั่งซื้อและโปรไฟล์</Text>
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
              <TouchableOpacity className="bg-[#5b8c4d] rounded-xl py-2.5 flex-1 mr-1.5 flex-row items-center justify-center active:bg-[#4a733e]">
                <FontAwesome name="sign-in" size={14} color="white" />
                <Text className="text-xs font-ibm-bold text-white ml-1.5">เข้าสู่ระบบ</Text>
              </TouchableOpacity>
            </Link>

            <Link href="/register" asChild>
              <TouchableOpacity className="bg-white border border-[#5b8c4d] rounded-xl py-2.5 flex-1 ml-1.5 flex-row items-center justify-center active:bg-slate-50">
                <FontAwesome name="user-plus" size={13} color="#5b8c4d" />
                <Text className="text-xs font-ibm-bold text-[#5b8c4d] ml-1.5">สมัครสมาชิก</Text>
              </TouchableOpacity>
            </Link>
          </View>
        )}

        {/* บริการทางการเงิน */}
        <Text className="mx-4 mt-6 mb-2 text-sm font-ibm-bold text-slate-800">บริการทางการเงิน</Text>
        <View className="flex-row mx-4">
          <Link href="/account/bank-account" asChild>
            <TouchableOpacity className="flex-1 bg-white rounded-xl border border-slate-200 p-3.5 mr-1.5 active:bg-slate-50">
              <View className="mb-2.5">
                <FontAwesome name="university" size={15} color="#5b8c4d" />
              </View>
              <Text className="text-xs font-ibm-bold text-slate-800">บัญชีธนาคาร</Text>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">รับเงิน/รับเงินคืน</Text>
            </TouchableOpacity>
          </Link>

          <Link href="/promotions" asChild>
            <TouchableOpacity className="flex-1 bg-white rounded-xl border border-slate-200 p-3.5 ml-1.5 active:bg-slate-50">
              <View className="mb-2.5">
                <FontAwesome name="gift" size={15} color="#d97706" />
              </View>
              <Text className="text-xs font-ibm-bold text-slate-800">โปรโมชั่น &amp; แคมเปญ</Text>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">คูปองและส่วนลด</Text>
            </TouchableOpacity>
          </Link>
        </View>

        {/* การซื้อของฉัน */}
        <View className="mx-4 mt-5 flex-row items-center justify-between">
          <Text className="text-sm font-ibm-bold text-slate-800">การซื้อของฉัน</Text>
          <Link href="/history" asChild>
            <TouchableOpacity className="flex-row items-center">
              <Text className="text-[11px] font-ibm-bold text-[#5b8c4d]">ดูประวัติการสั่งซื้อ</Text>
              <FontAwesome name="chevron-right" size={10} color="#5b8c4d" style={{ marginLeft: 3 }} />
            </TouchableOpacity>
          </Link>
        </View>

        <View className="mx-4 mt-2 bg-white rounded-xl border border-slate-200 flex-row justify-around py-3">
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
                  <View className="w-10 h-10 rounded-full bg-[#eef4ea] items-center justify-center mb-1">
                    <FontAwesome name={item.icon} size={17} color="#5b8c4d" />
                  </View>
                  {count > 0 && (
                    <View className="absolute top-0 right-1 bg-[#dc2626] rounded-full min-w-4 h-4 px-1 items-center justify-center border border-white">
                      <Text className="text-[9px] font-ibm-bold text-white">{count > 99 ? '99+' : count}</Text>
                    </View>
                  )}
                  <Text className="text-[10px] font-ibm-bold text-slate-600 text-center">{item.title}</Text>
                </TouchableOpacity>
              </Link>
            );
          })}
        </View>

        <Text className="mx-4 mt-6 mb-2 text-sm font-ibm-bold text-slate-800">อื่นๆ</Text>
        <View className="mx-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
          {menuItems.map((item, index) => {
            const Content = (
              <TouchableOpacity
                key={item.id}
                className={`flex-row items-center justify-between p-3.5 active:bg-slate-50 ${
                  index !== menuItems.length - 1 ? 'border-b border-slate-100' : ''
                }`}
              >
                <View className="flex-row items-center">
                  <View className="w-6 items-center">
                    <FontAwesome name={item.icon as any} size={16} color="#5b8c4d" />
                  </View>
                  <Text className="text-xs font-ibm-bold text-slate-800 ml-2">
                    {item.title}
                  </Text>
                </View>
                <View className="flex-row items-center">
                  {item.badge ? (
                    <View className="bg-[#dc2626] rounded-full min-w-4 h-4 px-1 items-center justify-center mr-2">
                      <Text className="text-[9px] font-ibm-bold text-white">{item.badge > 99 ? '99+' : item.badge}</Text>
                    </View>
                  ) : null}
                  <FontAwesome name="chevron-right" size={12} color="#b1c2a3" />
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
              <TouchableOpacity className="bg-white rounded-xl py-3.5 items-center justify-center border border-slate-200 active:bg-slate-50">
                <Text className="text-xs font-ibm-bold text-slate-700 tracking-wide">งานทีมงาน</Text>
              </TouchableOpacity>
            </Link>
          </View>
        )}

        {isLoggedIn && userLevel === 'admin' && (
          <View className="mx-4 mt-4">
            <Link href="/admin" asChild>
              <TouchableOpacity className="bg-white rounded-xl py-3.5 items-center justify-center border border-slate-200 active:bg-slate-50">
                <Text className="text-xs font-ibm-bold text-slate-700 tracking-wide">เข้าสู่ระบบสั่งการแอดมิน</Text>
              </TouchableOpacity>
            </Link>
          </View>
        )}

        <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 p-3.5 flex-row items-center justify-between">
          <View className="flex-1 mr-3">
            <Text className="text-xs font-ibm-bold text-slate-800">PlookPinto</Text>
            <Text className="text-[10px] font-ibm text-slate-400 mt-0.5" numberOfLines={2}>
              เวอร์ชัน {versionLabel}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => void checkForUpdate()}
            disabled={checkingUpdate}
            accessibilityRole="button"
            accessibilityLabel="ตรวจสอบอัปเดต"
            accessibilityState={{ disabled: checkingUpdate }}
            className="px-3 py-1.5 rounded-lg bg-[#eef4ea] border border-[#5b8c4d]/30 flex-row items-center active:bg-[#e2edd9]"
          >
            {checkingUpdate ? (
              <ActivityIndicator size="small" color="#5b8c4d" />
            ) : (
              <>
                <FontAwesome name="refresh" size={10} color="#5b8c4d" style={{ marginRight: 4 }} />
                <Text className="text-[11px] font-ibm-bold text-[#5b8c4d]">ตรวจสอบอัปเดต</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      <BottomNavigation />
    </View>
  );
}
