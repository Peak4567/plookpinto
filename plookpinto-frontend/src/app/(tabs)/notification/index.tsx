import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { formatRelativeTime } from '../../../lib/format';
import { supabase } from '../../../lib/supabase';

interface NotificationDisplayItem {
  id: string;
  category: string;
  title: string;
  detail: string;
  time: string;
  icon: string;
  iconColor: string;
  unread: boolean;
  is_broadcast: boolean;
  link_url?: string | null;
  created_at: string;
}

type TabType = 'all' | 'unread' | 'personal';

export default function NotificationScreen() {
  const router = useRouter();

  const [notifications, setNotifications] = useState<NotificationDisplayItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('all');
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);

  // Fetch logged in user & their notifications
  const fetchNotifications = async () => {
    try {
      // 1. Get current user ID
      let uidStr = await SecureStore.getItemAsync('userId');
      let uid = uidStr ? Number(uidStr) : null;

      if (!uid || isNaN(uid)) {
        // Fallback: look up by username if userId isn't in SecureStore yet
        const storedUsername = await SecureStore.getItemAsync('username');
        if (storedUsername) {
          const { data: uData } = await supabase
            .from('users')
            .select('id')
            .eq('username', storedUsername)
            .single();
          if (uData?.id) {
            uid = Number(uData.id);
            await SecureStore.setItemAsync('userId', String(uid));
          }
        }
      }

      // Default to 1 (Peak / demo user) if not logged in
      if (!uid || isNaN(uid)) {
        uid = 1;
      }
      setCurrentUserId(uid);

      // 2. Query notifications for this user OR broadcast (user_id IS NULL)
      const { data: notifRows, error: notifError } = await supabase
        .from('notifications')
        .select('*')
        .or(`user_id.eq.${uid},user_id.is.null`)
        .order('created_at', { ascending: false });

      if (notifError) throw notifError;

      // 3. Query read status for broadcast notifications
      const { data: readRows } = await supabase
        .from('user_notification_reads')
        .select('notification_id')
        .eq('user_id', uid);

      const readSet = new Set<number>((readRows || []).map((r: any) => Number(r.notification_id)));

      const userLevel = await SecureStore.getItemAsync('userLevel');
      const isAdmin = userLevel === 'admin';

      // 4. Map into display items
      const mapped: NotificationDisplayItem[] = (notifRows || [])
        .filter((row: any) => {
          if (!isAdmin && row.link_url && row.link_url.startsWith('/admin/')) {
            return false;
          }
          return true;
        })
        .map((row: any) => {
          const isBroadcast = row.user_id === null;
          let isUnread = false;

          if (isBroadcast) {
            isUnread = !readSet.has(Number(row.id));
          } else {
            isUnread = !row.is_read;
          }

          return {
            id: String(row.id),
            category: row.category || (isBroadcast ? 'อัปเดตระบบ' : 'แจ้งเตือนรายบุคคล'),
            title: row.title,
            detail: row.detail,
            time: formatRelativeTime(row.created_at),
            icon: row.icon || 'bell',
            iconColor: row.icon_color || '#5b8c4d',
            unread: isUnread,
            is_broadcast: isBroadcast,
            link_url: row.link_url,
            created_at: row.created_at,
          };
        });

      setNotifications(mapped);
    } catch (err: any) {
      console.warn('Error fetching notifications:', err.message);
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 4000);
    return () => clearInterval(interval);
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    fetchNotifications();
  };

  // Mark single notification as read
  const handleMarkAsRead = async (item: NotificationDisplayItem) => {
    if (!item.unread) {
      // If already read and has link, navigate
      if (item.link_url) router.push(item.link_url as any);
      return;
    }

    // Optimistic local update
    setNotifications((prev) =>
      prev.map((n) => (n.id === item.id ? { ...n, unread: false } : n))
    );

    const uid = currentUserId || 1;
    const notifId = Number(item.id);

    try {
      if (!item.is_broadcast) {
        await supabase.from('notifications').update({ is_read: true }).eq('id', notifId);
      }
      await supabase
        .from('user_notification_reads')
        .upsert([{ user_id: uid, notification_id: notifId }]);
    } catch (err) {
      console.warn('Error marking notification as read:', err);
    }

    if (item.link_url) {
      router.push(item.link_url as any);
    }
  };

  // Mark all notifications as read
  const handleMarkAllAsRead = async () => {
    const unreadItems = notifications.filter((n) => n.unread);
    if (unreadItems.length === 0) return;

    setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));

    const uid = currentUserId || 1;
    try {
      // 1. Mark personal notifications as read
      await supabase.from('notifications').update({ is_read: true }).eq('user_id', uid);

      // 2. Mark all broadcast notifications as read
      const broadcastIds = notifications
        .filter((n) => n.is_broadcast)
        .map((n) => ({ user_id: uid, notification_id: Number(n.id) }));

      if (broadcastIds.length > 0) {
        await supabase.from('user_notification_reads').upsert(broadcastIds);
      }
    } catch (err) {
      console.warn('Error marking all as read:', err);
    }
  };

  // Filtered Notifications based on active tab
  const filteredNotifications = useMemo(() => {
    if (activeTab === 'unread') {
      return notifications.filter((n) => n.unread);
    }
    if (activeTab === 'personal') {
      return notifications.filter((n) => !n.is_broadcast);
    }
    return notifications;
  }, [notifications, activeTab]);

  const unreadCount = useMemo(() => {
    return notifications.filter((n) => n.unread).length;
  }, [notifications]);

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      {/* ─── Header bar ─── */}
      <View className="bg-white px-4 pt-14 pb-3 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center p-1">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>

        <View className="flex-row items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">การแจ้งเตือน</Text>
          {unreadCount > 0 && (
            <View className="ml-2 bg-emerald-100 px-2 py-0.5 rounded-full">
              <Text className="text-[11px] font-ibm-bold text-emerald-800">{unreadCount}</Text>
            </View>
          )}
        </View>

        <TouchableOpacity onPress={handleMarkAllAsRead} className="p-1">
          <Text className="text-xs font-ibm-bold text-[#5b8c4d]">อ่านทั้งหมด</Text>
        </TouchableOpacity>
      </View>

      {/* ─── Filter Tabs ─── */}
      <View className="bg-white px-4 py-2.5 flex-row border-b border-slate-100">
        <TouchableOpacity
          onPress={() => setActiveTab('all')}
          className={`px-3 py-1.5 rounded-full mr-2 ${
            activeTab === 'all' ? 'bg-[#5b8c4d]' : 'bg-slate-100'
          }`}
        >
          <Text className={`text-xs font-ibm-bold ${activeTab === 'all' ? 'text-white' : 'text-slate-600'}`}>
            ทั้งหมด ({notifications.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setActiveTab('unread')}
          className={`px-3 py-1.5 rounded-full mr-2 ${
            activeTab === 'unread' ? 'bg-[#5b8c4d]' : 'bg-slate-100'
          }`}
        >
          <Text className={`text-xs font-ibm-bold ${activeTab === 'unread' ? 'text-white' : 'text-slate-600'}`}>
            ยังไม่อ่าน ({unreadCount})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setActiveTab('personal')}
          className={`px-3 py-1.5 rounded-full ${
            activeTab === 'personal' ? 'bg-[#8b5cf6]' : 'bg-slate-100'
          }`}
        >
          <Text
            className={`text-xs font-ibm-bold ${
              activeTab === 'personal' ? 'text-white' : 'text-slate-600'
            }`}
          >
            เฉพาะคุณ ({notifications.filter((n) => !n.is_broadcast).length})
          </Text>
        </TouchableOpacity>
      </View>

      {/* ─── Notification list ─── */}
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#5b8c4d']} />}
      >
        {isLoading ? (
          <View className="py-16 items-center justify-center">
            <ActivityIndicator size="small" color="#5b8c4d" />
            <Text className="text-xs font-ibm text-slate-400 mt-2">กำลังโหลดการแจ้งเตือน...</Text>
          </View>
        ) : filteredNotifications.length === 0 ? (
          <View className="items-center justify-center py-20 px-4">
            <View className="w-16 h-16 rounded-full bg-slate-100 items-center justify-center mb-3">
              <FontAwesome name="bell-slash-o" size={26} color="#94a3b8" />
            </View>
            <Text className="text-base font-ibm-bold text-slate-700">ไม่มีการแจ้งเตือน</Text>
            <Text className="text-xs font-ibm text-slate-400 text-center mt-1">
              {activeTab === 'unread'
                ? 'คุณได้อ่านการแจ้งเตือนทั้งหมดเรียบร้อยแล้ว'
                : 'เมื่อมีข้อมูลอัปเดตหรือแจ้งเตือนรายบุคคล จะปรากฏที่นี่'}
            </Text>
          </View>
        ) : (
          filteredNotifications.map((noti) => (
            <TouchableOpacity
              key={noti.id}
              onPress={() => handleMarkAsRead(noti)}
              className={`flex-row p-4 border-b border-slate-100 items-start active:bg-slate-50 ${
                noti.unread ? 'bg-[#f4f9f1]' : 'bg-white'
              }`}
            >
              {/* Notification type icon */}
              <View
                style={{ backgroundColor: `${noti.iconColor}15` }}
                className="w-11 h-11 rounded-xl items-center justify-center mt-0.5"
              >
                <FontAwesome name={noti.icon as any} size={18} color={noti.iconColor} />
              </View>

              {/* Message content */}
              <View className="flex-1 ml-3.5 pr-2">
                <View className="flex-row items-center justify-between mb-1">
                  <View className="flex-row items-center">
                    <Text
                      style={{ color: noti.iconColor }}
                      className="text-[10px] font-ibm-bold uppercase tracking-wider"
                    >
                      {noti.category}
                    </Text>
                    {!noti.is_broadcast && (
                      <View className="ml-1.5 bg-purple-100 px-1.5 py-0.5 rounded">
                        <Text className="text-[9px] font-ibm-bold text-purple-700">เฉพาะคุณ</Text>
                      </View>
                    )}
                  </View>
                  <Text className="text-[10px] font-ibm-bold text-slate-400">{noti.time}</Text>
                </View>

                <Text
                  className={`text-sm text-slate-800 mb-0.5 font-ibm-bold ${
                    noti.unread ? 'text-slate-900' : 'text-slate-700'
                  }`}
                >
                  {noti.title}
                </Text>

                <Text className="text-xs text-slate-500 font-ibm leading-4" numberOfLines={3}>
                  {noti.detail}
                </Text>
              </View>

              {/* Unread indicator badge */}
              {noti.unread && (
                <View className="w-2.5 h-2.5 bg-emerald-600 rounded-full self-center ml-1" />
              )}
            </TouchableOpacity>
          ))
        )}
      </ScrollView>
    </View>
  );
}