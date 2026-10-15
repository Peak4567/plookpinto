import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { formatRelativeTime } from '../../../../lib/format';
import { supabase } from '../../../../lib/supabase';

const POLL_INTERVAL_MS = 4000;

interface Conversation {
  conversation_id: number;
  user_id: number;
  user_name: string;
  username: string;
  email: string | null;
  avatar_url: string | null;
  status: 'ai' | 'waiting_admin' | 'admin_active';
  needs_admin: boolean;
  escalation_reason?: string | null;
  last_message: string | null;
  last_sender: string | null;
  unread_count: number;
  updated_at: string;
}

interface UserOption {
  id: number;
  username: string;
  name: string;
  email: string | null;
  avatar_url: string | null;
}

type TabKey = 'all' | 'waiting_admin' | 'ai' | 'admin_active';

export default function AdminChatsScreen() {
  const router = useRouter();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [allUsers, setAllUsers] = useState<UserOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('all');
  const [searchText, setSearchText] = useState('');

  // New Chat Modal
  const [newChatModalVisible, setNewChatModalVisible] = useState(false);
  const [userSearchText, setUserSearchText] = useState('');
  const [isStartingChat, setIsStartingChat] = useState(false);

  // Fetch all conversations
  const fetchConversations = useCallback(async () => {
    try {
      // 1. Fetch conversations with users and messages
      const { data, error } = await supabase
        .from('conversations')
        .select(`
          id,
          user_id,
          status,
          needs_admin,
          escalation_reason,
          updated_at,
          users (
            id,
            username,
            first_name,
            last_name,
            email,
            avatar_url
          ),
          messages (
            id,
            message,
            sender_type,
            is_read,
            created_at
          )
        `)
        .order('updated_at', { ascending: false });

      if (error || !Array.isArray(data)) return;

      const mapped: Conversation[] = data.map((c: any) => {
        const msgs = [...(c.messages || [])].sort(
          (a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
        const last = msgs[msgs.length - 1];
        const unread = msgs.filter((m: any) => m.sender_type === 'user' && !m.is_read).length;

        const u = c.users;
        const userName =
          [u?.first_name, u?.last_name].filter(Boolean).join(' ').trim() || u?.username || `ผู้ใช้ #${c.user_id}`;

        return {
          conversation_id: c.id,
          user_id: c.user_id,
          user_name: userName,
          username: u?.username || '',
          email: u?.email || null,
          avatar_url: u?.avatar_url || null,
          status: (c.status as any) || (c.needs_admin ? 'waiting_admin' : 'ai'),
          needs_admin: Boolean(c.needs_admin),
          escalation_reason: c.escalation_reason || null,
          last_message: last?.message || null,
          last_sender: last?.sender_type || null,
          unread_count: unread,
          updated_at: c.updated_at,
        };
      });

      // Sort: needs_admin first, then most recent
      mapped.sort((a, b) => {
        if (a.needs_admin && !b.needs_admin) return -1;
        if (!a.needs_admin && b.needs_admin) return 1;
        return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      });

      setConversations(mapped);
    } catch (error) {
      console.error('ดึงข้อมูลแชทล้มเหลว:', error);
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Fetch all users list for "เริ่มแชทกับลูกค้า"
  const fetchAllUsers = async () => {
    try {
      const { data } = await supabase
        .from('users')
        .select('id, username, first_name, last_name, email, avatar_url')
        .order('id', { ascending: true });

      if (data) {
        setAllUsers(
          data.map((u: any) => ({
            id: u.id,
            username: u.username,
            name: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username,
            email: u.email || null,
            avatar_url: u.avatar_url || null,
          }))
        );
      }
    } catch (err) {
      console.warn('Error fetching all users:', err);
    }
  };

  useFocusEffect(
    useCallback(() => {
      setIsLoading(true);
      fetchConversations();
      fetchAllUsers();
      const interval = setInterval(fetchConversations, POLL_INTERVAL_MS);
      return () => clearInterval(interval);
    }, [fetchConversations])
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchConversations();
  };

  // Filter conversations
  const filteredConversations = useMemo(() => {
    let result = conversations;

    if (activeTab === 'waiting_admin') {
      result = result.filter((c) => c.needs_admin || c.status === 'waiting_admin');
    } else if (activeTab === 'ai') {
      result = result.filter((c) => c.status === 'ai' && !c.needs_admin);
    } else if (activeTab === 'admin_active') {
      result = result.filter((c) => c.status === 'admin_active');
    }

    if (searchText.trim()) {
      const q = searchText.toLowerCase();
      result = result.filter(
        (c) =>
          c.user_name.toLowerCase().includes(q) ||
          c.username.toLowerCase().includes(q) ||
          (c.email && c.email.toLowerCase().includes(q)) ||
          (c.last_message && c.last_message.toLowerCase().includes(q)) ||
          (c.escalation_reason && c.escalation_reason.toLowerCase().includes(q))
      );
    }

    return result;
  }, [conversations, activeTab, searchText]);

  // Counts
  const counts = useMemo(() => {
    const total = conversations.length;
    const waiting = conversations.filter((c) => c.needs_admin || c.status === 'waiting_admin').length;
    const ai = conversations.filter((c) => c.status === 'ai' && !c.needs_admin).length;
    const admin = conversations.filter((c) => c.status === 'admin_active').length;
    return { total, waiting, ai, admin };
  }, [conversations]);

  // Filter users for starting new chat modal
  const filteredUsers = useMemo(() => {
    if (!userSearchText.trim()) return allUsers;
    const q = userSearchText.toLowerCase();
    return allUsers.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.email && u.email.toLowerCase().includes(q))
    );
  }, [allUsers, userSearchText]);

  // Admin starts chat with any user
  const handleStartChatWithUser = async (user: UserOption) => {
    setIsStartingChat(true);
    try {
      // Find existing or create conversation
      const { data: existing } = await supabase
        .from('conversations')
        .select('id')
        .eq('user_id', user.id)
        .maybeSingle();

      let convId = existing?.id;
      if (!convId) {
        const { data: created, error } = await supabase
          .from('conversations')
          .insert({ user_id: user.id, status: 'admin_active', needs_admin: false })
          .select('id')
          .single();
        if (error || !created) throw new Error('ไม่สามารถเปิดห้องแชทได้');
        convId = created.id;
      } else {
        await supabase
          .from('conversations')
          .update({ status: 'admin_active', updated_at: new Date().toISOString() })
          .eq('id', convId);
      }

      setNewChatModalVisible(false);
      router.push(`/admin/chats/${convId}?name=${encodeURIComponent(user.name)}` as any);
    } catch (err: any) {
      Alert.alert('เกิดข้อผิดพลาด', err.message || 'ไม่สามารถเริ่มแชทได้');
    } finally {
      setIsStartingChat(false);
    }
  };

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {/* ─── Header ─── */}
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100 shadow-xs">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center p-1">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>

        <View className="flex-row items-center">
          <FontAwesome name="comments" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">แชทสนับสนุนลูกค้า</Text>
        </View>

        <TouchableOpacity
          onPress={() => {
            setUserSearchText('');
            setNewChatModalVisible(true);
          }}
          className="bg-[#5b8c4d] px-2.5 py-1.5 rounded-lg flex-row items-center active:opacity-80"
        >
          <FontAwesome name="plus" size={11} color="#ffffff" />
          <Text className="text-xs font-ibm-bold text-white ml-1">ทักลูกค้า</Text>
        </TouchableOpacity>
      </View>

      {/* ─── Search Bar ─── */}
      <View className="px-4 mt-3">
        <View className="flex-row items-center bg-white border border-slate-200 rounded-xl px-3 py-2">
          <FontAwesome name="search" size={14} color="#94a3b8" />
          <TextInput
            placeholder="ค้นหาชื่อลูกค้า, ข้อความ หรือปัญหา..."
            placeholderTextColor="#94a3b8"
            value={searchText}
            onChangeText={setSearchText}
            className="flex-1 ml-2 text-xs font-ibm text-slate-800 p-0"
          />
          {searchText ? (
            <TouchableOpacity onPress={() => setSearchText('')} className="p-1">
              <FontAwesome name="times-circle" size={14} color="#94a3b8" />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* ─── Filter Tabs ─── */}
      <View className="px-4 mt-2.5">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="py-1">
          <TouchableOpacity
            onPress={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-full mr-2 ${
              activeTab === 'all' ? 'bg-[#5b8c4d]' : 'bg-white border border-slate-200'
            }`}
          >
            <Text className={`text-xs font-ibm-bold ${activeTab === 'all' ? 'text-white' : 'text-slate-600'}`}>
              ทั้งหมด ({counts.total})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveTab('waiting_admin')}
            className={`px-3 py-1.5 rounded-full mr-2 flex-row items-center ${
              activeTab === 'waiting_admin' ? 'bg-red-500' : 'bg-white border border-red-200'
            }`}
          >
            <Text
              className={`text-xs font-ibm-bold ${
                activeTab === 'waiting_admin' ? 'text-white' : 'text-red-600'
              }`}
            >
              ⚠️ รอแอดมินตอบ ({counts.waiting})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveTab('ai')}
            className={`px-3 py-1.5 rounded-full mr-2 flex-row items-center ${
              activeTab === 'ai' ? 'bg-emerald-600' : 'bg-white border border-slate-200'
            }`}
          >
            <Text className={`text-xs font-ibm-bold ${activeTab === 'ai' ? 'text-white' : 'text-slate-600'}`}>
              🤖 AI ดูแลอยู่ ({counts.ai})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveTab('admin_active')}
            className={`px-3 py-1.5 rounded-full flex-row items-center ${
              activeTab === 'admin_active' ? 'bg-purple-600' : 'bg-white border border-slate-200'
            }`}
          >
            <Text
              className={`text-xs font-ibm-bold ${
                activeTab === 'admin_active' ? 'text-white' : 'text-slate-600'
              }`}
            >
              👨‍💼 กำลังคุย ({counts.admin})
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* ─── Conversations List ─── */}
      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
          <Text className="text-xs font-ibm text-slate-400 mt-2">กำลังโหลดรายการแชท...</Text>
        </View>
      ) : (
        <ScrollView
          className="flex-1 px-4 mt-3"
          contentContainerStyle={{ paddingBottom: 40 }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#5b8c4d']} />}
        >
          {filteredConversations.length === 0 ? (
            <View className="bg-white rounded-2xl p-8 items-center justify-center border border-slate-200 my-8 shadow-xs">
              <View className="w-16 h-16 rounded-full bg-slate-100 items-center justify-center mb-3">
                <FontAwesome name="comments-o" size={28} color="#94a3b8" />
              </View>
              <Text className="text-sm font-ibm-bold text-slate-700">ไม่มีการสนทนาในหมวดหมู่นี้</Text>
              <Text className="text-xs font-ibm text-slate-400 text-center mt-1">
                {activeTab === 'waiting_admin'
                  ? 'ยอดเยี่ยม! ไม่มีลูกค้ารอแอดมินตอบในขณะนี้'
                  : 'คุณสามารถกดปุ่ม "ทักลูกค้า" ด้านบนเพื่อเริ่มแชทกับผู้ใช้งานได้ทันที'}
              </Text>
            </View>
          ) : (
            filteredConversations.map((c) => {
              const isWaiting = c.needs_admin || c.status === 'waiting_admin';
              const isAdminActive = c.status === 'admin_active';

              return (
                <TouchableOpacity
                  key={c.conversation_id}
                  onPress={() =>
                    router.push(
                      `/admin/chats/${c.conversation_id}?name=${encodeURIComponent(c.user_name)}` as any
                    )
                  }
                  className={`bg-white rounded-2xl border mb-3 p-4 shadow-xs active:bg-slate-50 ${
                    isWaiting ? 'border-red-300 bg-red-50/20' : 'border-slate-200'
                  }`}
                >
                  {/* Top Bar: Customer Info + Status Badge */}
                  <View className="flex-row items-start justify-between mb-2">
                    <View className="flex-row items-center flex-1 pr-2">
                      <View className="w-11 h-11 rounded-full bg-slate-100 overflow-hidden items-center justify-center mr-3 border border-slate-200">
                        {c.avatar_url ? (
                          <Image source={{ uri: c.avatar_url }} className="w-full h-full" resizeMode="cover" />
                        ) : (
                          <FontAwesome name="user" size={18} color="#94a3b8" />
                        )}
                      </View>

                      <View className="flex-1">
                        <View className="flex-row items-center">
                          <Text className="font-ibm-bold text-sm text-slate-800" numberOfLines={1}>
                            {c.user_name}
                          </Text>
                          <Text className="text-[10px] font-ibm text-slate-400 ml-1.5">
                            (@{c.username || c.user_id})
                          </Text>
                        </View>
                        {c.email ? (
                          <Text className="text-[10px] font-ibm text-slate-400" numberOfLines={1}>
                            {c.email}
                          </Text>
                        ) : null}
                      </View>
                    </View>

                    {/* Status Pill */}
                    <View>
                      {isWaiting ? (
                        <View className="bg-red-500 px-2.5 py-1 rounded-full flex-row items-center">
                          <FontAwesome name="exclamation-circle" size={10} color="#ffffff" />
                          <Text className="text-[10px] font-ibm-bold text-white ml-1">รอแอดมินตอบ</Text>
                        </View>
                      ) : isAdminActive ? (
                        <View className="bg-purple-100 px-2 py-0.5 rounded-full flex-row items-center">
                          <FontAwesome name="user" size={10} color="#7c3aed" />
                          <Text className="text-[10px] font-ibm-bold text-purple-700 ml-1">กำลังคุย</Text>
                        </View>
                      ) : (
                        <View className="bg-emerald-100 px-2 py-0.5 rounded-full flex-row items-center">
                          <FontAwesome name="leaf" size={10} color="#059669" />
                          <Text className="text-[10px] font-ibm-bold text-emerald-800 ml-1">AI ดูแล</Text>
                        </View>
                      )}
                    </View>
                  </View>

                  {/* Escalation Reason Banner if waiting */}
                  {isWaiting && c.escalation_reason && (
                    <View className="bg-amber-100/70 border border-amber-300 rounded-lg p-2 mb-2 flex-row items-center">
                      <FontAwesome name="warning" size={11} color="#b45309" />
                      <Text className="text-[11px] font-ibm-bold text-amber-900 ml-1.5 flex-1" numberOfLines={1}>
                        เรื่อง: {c.escalation_reason}
                      </Text>
                    </View>
                  )}

                  {/* Message Snippet & Time */}
                  <View className="flex-row items-center justify-between pt-1 border-t border-slate-100">
                    <View className="flex-1 pr-3 flex-row items-center">
                      {c.last_sender && (
                        <Text
                          className={`text-[10px] font-ibm-bold mr-1 ${
                            c.last_sender === 'user'
                              ? 'text-slate-600'
                              : c.last_sender === 'admin'
                              ? 'text-purple-600'
                              : 'text-emerald-600'
                          }`}
                        >
                          {c.last_sender === 'user' ? 'ลูกค้า:' : c.last_sender === 'admin' ? 'แอดมิน:' : 'AI:'}
                        </Text>
                      )}
                      <Text className="font-ibm text-xs text-slate-500 flex-1" numberOfLines={1}>
                        {c.last_message || 'ยังไม่มีข้อความ'}
                      </Text>
                    </View>

                    <View className="flex-row items-center">
                      <Text className="text-[10px] font-ibm text-slate-400 mr-2">
                        {formatRelativeTime(c.updated_at)}
                      </Text>
                      {c.unread_count > 0 && (
                        <View className="bg-red-500 rounded-full items-center justify-center min-w-[18px] h-[18px] px-1">
                          <Text className="font-ibm-bold text-white text-[9px]">{c.unread_count}</Text>
                        </View>
                      )}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      )}

      {/* ─── Modal: Start New Chat With Any Customer ─── */}
      <Modal visible={newChatModalVisible} transparent animationType="slide">
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-white rounded-t-3xl max-h-[85%] p-5 pb-8">
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100">
              <View className="flex-row items-center">
                <View className="w-8 h-8 rounded-lg bg-[#5b8c4d]/10 items-center justify-center mr-2.5">
                  <FontAwesome name="comments" size={15} color="#5b8c4d" />
                </View>
                <View>
                  <Text className="text-base font-ibm-bold text-slate-800">เลือกผู้ใช้เพื่อเริ่มแชท</Text>
                  <Text className="text-[11px] font-ibm text-slate-400">แชทหาลูกค้าและผู้ใช้งานทุกคนในระบบได้ทันที</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setNewChatModalVisible(false)} className="p-1">
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            {/* Search Input */}
            <View className="mt-3 mb-2 flex-row items-center bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
              <FontAwesome name="search" size={13} color="#94a3b8" />
              <TextInput
                placeholder="ค้นหาชื่อ, username หรือ email..."
                placeholderTextColor="#94a3b8"
                value={userSearchText}
                onChangeText={setUserSearchText}
                className="flex-1 ml-2 text-xs font-ibm text-slate-800 p-0"
              />
            </View>

            <ScrollView className="max-h-96 mt-2" showsVerticalScrollIndicator={false}>
              {filteredUsers.length === 0 ? (
                <Text className="text-xs font-ibm text-slate-400 text-center py-8">ไม่พบรายชื่อผู้ใช้</Text>
              ) : (
                filteredUsers.map((u) => (
                  <TouchableOpacity
                    key={u.id}
                    onPress={() => handleStartChatWithUser(u)}
                    disabled={isStartingChat}
                    className="flex-row items-center p-3 border-b border-slate-100 active:bg-slate-50 rounded-xl"
                  >
                    <View className="w-10 h-10 rounded-full bg-slate-100 items-center justify-center mr-3 overflow-hidden border border-slate-200">
                      {u.avatar_url ? (
                        <Image source={{ uri: u.avatar_url }} className="w-full h-full" resizeMode="cover" />
                      ) : (
                        <FontAwesome name="user" size={15} color="#94a3b8" />
                      )}
                    </View>
                    <View className="flex-1">
                      <Text className="text-xs font-ibm-bold text-slate-800">{u.name}</Text>
                      <Text className="text-[10px] font-ibm text-slate-400">
                        @{u.username} {u.email ? `• ${u.email}` : ''}
                      </Text>
                    </View>
                    <FontAwesome name="chevron-right" size={12} color="#cbd5e1" />
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
