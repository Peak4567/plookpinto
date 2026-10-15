import { FontAwesome } from '@expo/vector-icons';
import { Link, usePathname } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';

const TABS = [
  { label: 'หน้าแรก', icon: 'home', href: '/(tabs)/home' },
  { label: 'ร้านปลูกปิ่นโต', icon: 'shopping-bag', href: '/(tabs)/manage-shop' },
  { label: 'แชท', icon: 'comment-o', href: '/(tabs)/chat' },
  { label: 'วิดีโอ', icon: 'play-circle-o', href: '/(tabs)/video' },
  { label: 'บัญชี', icon: 'user-o', href: '/(tabs)/account' },
] as const;

export default function BottomNavigation() {
  const pathname = usePathname();
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);

  const checkUnreadChats = useCallback(async () => {
    try {
      let uidStr = await SecureStore.getItemAsync('userId');
      let role = await SecureStore.getItemAsync('userLevel');
      let uid = uidStr ? Number(uidStr) : null;

      if (!uid || isNaN(uid)) {
        const storedUsername = await SecureStore.getItemAsync('username');
        if (storedUsername) {
          const { data: uData } = await supabase
            .from('users')
            .select('id, level')
            .eq('username', storedUsername)
            .maybeSingle();
          if (uData?.id) {
            uid = Number(uData.id);
            role = uData.level;
            await SecureStore.setItemAsync('userId', String(uid));
            if (role) await SecureStore.setItemAsync('userLevel', role);
          }
        }
      }

      if (!uid || isNaN(uid)) {
        uid = 1;
      }

      if (role === 'admin') {
        // แอดมิน: ตรวจสอบข้อความที่ลูกค้าส่งมาแล้วยังไม่ได้อ่าน หรือห้องที่ต้องการให้แอดมินตอบ
        const { count, error } = await supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .eq('sender_type', 'user')
          .eq('is_read', false);

        if (!error && count !== null) {
          setUnreadChatCount(count);
          return;
        }
      }

      // ลูกค้าทั่วไป: ตรวจสอบข้อความจาก admin หรือ ai ในห้องแชทของตนเอง
      const { data: conv } = await supabase
        .from('conversations')
        .select('id')
        .eq('user_id', uid)
        .maybeSingle();

      let unreadTotal = 0;
      if (conv) {
        const { count, error } = await supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .eq('conversation_id', conv.id)
          .in('sender_type', ['admin', 'ai'])
          .eq('is_read', false);

        if (!error && count) {
          unreadTotal = count;
        }
      }

      // ตรวจสอบเพิ่มเติมจากการแจ้งเตือนแชทที่ยังไม่ได้อ่าน
      const { count: notifChatCount } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', uid)
        .eq('link_url', '/chat')
        .eq('is_read', false);

      const finalCount = Math.max(unreadTotal, notifChatCount || 0);
      setUnreadChatCount(finalCount);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (pathname.includes('/chat')) {
      setUnreadChatCount(0);
    } else {
      checkUnreadChats();
    }
    const interval = setInterval(() => {
      if (!pathname.includes('/chat')) {
        checkUnreadChats();
      }
    }, 3500);
    return () => clearInterval(interval);
  }, [checkUnreadChats, pathname]);

  const isActive = (href: string) => {
    if (href === '/(tabs)/home') return pathname.includes('/home');
    if (href === '/(tabs)/video') return pathname.includes('/video');
    if (href === '/(tabs)/manage-shop') return pathname.includes('/manage-shop');
    if (href === '/(tabs)/chat') return pathname.includes('/chat');
    if (href === '/(tabs)/account') return pathname.includes('/account');
    return false;
  };

  return (
    <View
      style={{
        backgroundColor: '#fff',
        borderTopWidth: 1,
        borderTopColor: '#f0f0f0',
        flexDirection: 'row',
        paddingBottom: 16,
        paddingTop: 10,
      }}
    >
      {TABS.map((tab) => {
        const active = isActive(tab.href);
        const isChatTab = tab.href === '/(tabs)/chat';
        const showRedBadge = isChatTab && !active && unreadChatCount > 0;

        return (
          <Link key={tab.label} href={tab.href as any} asChild>
            <TouchableOpacity className="flex-1 items-center" activeOpacity={0.7}>
              <View style={{ position: 'relative' }}>
                <FontAwesome
                  name={tab.icon as any}
                  size={22}
                  color={active ? '#5b8c4d' : '#94a3b8'}
                />

                {/* Red Badge on Chat Icon */}
                {showRedBadge && (
                  <View
                    style={{
                      position: 'absolute',
                      top: -4,
                      right: -9,
                      backgroundColor: '#ef4444',
                      minWidth: 16,
                      height: 16,
                      borderRadius: 8,
                      paddingHorizontal: 4,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderWidth: 1.5,
                      borderColor: '#ffffff',
                    }}
                  >
                    <Text
                      style={{
                        color: '#ffffff',
                        fontSize: 9,
                        fontFamily: 'IBM-Bold',
                        lineHeight: 12,
                      }}
                    >
                      {unreadChatCount > 99 ? '99+' : unreadChatCount}
                    </Text>
                  </View>
                )}
              </View>

              <Text
                style={{
                  fontFamily: active ? 'IBM-Bold' : 'IBM-Regular',
                  fontSize: 9,
                  marginTop: 3,
                  color: active ? '#5b8c4d' : '#94a3b8',
                }}
                numberOfLines={1}
              >
                {tab.label}
              </Text>
              {active && (
                <View
                  style={{
                    width: 4,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: '#5b8c4d',
                    marginTop: 2,
                  }}
                />
              )}
            </TouchableOpacity>
          </Link>
        );
      })}
    </View>
  );
}
