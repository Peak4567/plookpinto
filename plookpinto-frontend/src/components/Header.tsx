import { FontAwesome } from '@expo/vector-icons';
import { Link, usePathname, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Text, TouchableOpacity, View } from 'react-native';
import LogoImg from '../assets/images/logo.png';
import { supabase } from '../lib/supabase';

export default function Header() {
  const router = useRouter();
  const pathname = usePathname();
  const [hasUnread, setHasUnread] = useState(false);
  const [hasUnreadChat, setHasUnreadChat] = useState(false);

  const checkUnread = useCallback(async () => {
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

      // 1. Check unread notifications (personal or broadcast)
      const { data: personal } = await supabase
        .from('notifications')
        .select('id')
        .eq('user_id', uid)
        .eq('is_read', false)
        .limit(1);

      if (personal && personal.length > 0) {
        setHasUnread(true);
      } else {
        const { data: broadcast } = await supabase
          .from('notifications')
          .select('id')
          .is('user_id', null);

        if (broadcast && broadcast.length > 0) {
          const { data: reads } = await supabase
            .from('user_notification_reads')
            .select('notification_id')
            .eq('user_id', uid);

          const readIds = new Set((reads || []).map((r: any) => r.notification_id));
          const unreadBroadcast = broadcast.some((b: any) => !readIds.has(b.id));
          setHasUnread(unreadBroadcast);
        } else {
          setHasUnread(false);
        }
      }

      // 2. Check unread chat messages
      if (role === 'admin') {
        const { count } = await supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .eq('sender_type', 'user')
          .eq('is_read', false);

        setHasUnreadChat(Boolean(count && count > 0));
      } else {
        const { data: conv } = await supabase
          .from('conversations')
          .select('id')
          .eq('user_id', uid)
          .maybeSingle();

        if (conv) {
          const { count } = await supabase
            .from('messages')
            .select('id', { count: 'exact', head: true })
            .eq('conversation_id', conv.id)
            .in('sender_type', ['admin', 'ai'])
            .eq('is_read', false);

          setHasUnreadChat(Boolean(count && count > 0));
        } else {
          setHasUnreadChat(false);
        }
      }

      if (pathname.includes('/chat')) {
        setHasUnreadChat(false);
      }
      if (pathname.includes('/notification')) {
        setHasUnread(false);
      }
    } catch {
      // keep quiet
    }
  }, [pathname]);

  useEffect(() => {
    if (pathname.includes('/chat')) {
      setHasUnreadChat(false);
    }
    if (pathname.includes('/notification')) {
      setHasUnread(false);
    }
    checkUnread();
    const interval = setInterval(checkUnread, 3500);
    return () => clearInterval(interval);
  }, [checkUnread, pathname]);

  return (
    <View className="bg-white pt-14 pb-2 px-4">
      {/* Row 1: Logo + Brand + Chat + Notification + Cart */}
      <View className="flex-row items-center justify-between mb-2">
        <View className="flex-row items-center">
          <View className="w-8 h-8 rounded-xl overflow-hidden mr-2">
            <Image source={LogoImg} className="w-full h-full" resizeMode="contain" />
          </View>
          <Text className="font-ibm-bold text-[#5b8c4d] text-base">plook pinto</Text>
        </View>

        <View className="flex-row items-center" style={{ gap: 16 }}>
          <Link href="/chat" asChild>
            <TouchableOpacity style={{ position: 'relative' }}>
              <FontAwesome name="comment-o" size={22} color="#475569" />
              {hasUnreadChat && (
                <View
                  style={{
                    position: 'absolute',
                    top: -2,
                    right: -4,
                    width: 9,
                    height: 9,
                    borderRadius: 4.5,
                    backgroundColor: '#ef4444',
                    borderWidth: 1.5,
                    borderColor: '#ffffff',
                  }}
                />
              )}
            </TouchableOpacity>
          </Link>

          <Link href="/notification" asChild>
            <TouchableOpacity style={{ position: 'relative' }}>
              <FontAwesome name="bell-o" size={22} color="#475569" />
              {hasUnread && (
                <View
                  style={{
                    position: 'absolute',
                    top: -2,
                    right: -2,
                    width: 9,
                    height: 9,
                    borderRadius: 4.5,
                    backgroundColor: '#ef4444',
                    borderWidth: 1.5,
                    borderColor: '#ffffff',
                  }}
                />
              )}
            </TouchableOpacity>
          </Link>

          <Link href="/cart" asChild>
            <TouchableOpacity>
              <FontAwesome name="shopping-bag" size={22} color="#475569" />
            </TouchableOpacity>
          </Link>
        </View>
      </View>

      {/* Row 2: Search bar */}
      <TouchableOpacity
        onPress={() => router.push('/search')}
        className="flex-row items-center bg-[#f5f5f5] rounded-xl px-3 py-2.5"
      >
        <FontAwesome name="search" size={14} color="#94a3b8" />
        <Text className="font-ibm text-slate-400 text-sm ml-2 flex-1">ค้นหาสินค้าเกษตร...</Text>
        <View className="h-4 w-px bg-slate-300 mx-2" />
        <FontAwesome name="camera" size={14} color="#94a3b8" />
      </TouchableOpacity>
    </View>
  );
}
