import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';

const API_BASE_URL = 'http://10.0.2.2:8001/api';
const POLL_INTERVAL_MS = 5000;

interface Conversation {
  conversation_id: number;
  user_id: number;
  user_name: string;
  avatar_url: string | null;
  last_message: string | null;
  unread_count: string;
  updated_at: string;
}

export default function AdminChatsScreen() {
  const router = useRouter();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchConversations = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/chats`);
      if (res.ok) setConversations(await res.json());
    } catch (error) {
      console.error('ดึงข้อมูลแชทล้มเหลว:', error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setIsLoading(true);
      fetchConversations();
      const interval = setInterval(fetchConversations, POLL_INTERVAL_MS);
      return () => clearInterval(interval);
    }, [fetchConversations])
  );

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="comments" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">แชทสนับสนุนลูกค้า</Text>
        </View>
        <View className="w-14" />
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {conversations.length === 0 ? (
            <View className="items-center justify-center py-24">
              <FontAwesome name="comments" size={28} color="#94a3b8" />
              <Text className="font-ibm-bold text-base text-slate-600 mt-4">ยังไม่มีการสนทนา</Text>
            </View>
          ) : (
            conversations.map((c) => (
              <TouchableOpacity
                key={c.conversation_id}
                onPress={() => router.push(`/admin/chats/${c.conversation_id}?name=${encodeURIComponent(c.user_name)}` as any)}
                className="bg-white rounded-xl border border-slate-200 mb-3 p-3.5 flex-row items-center"
              >
                <View className="w-11 h-11 rounded-full bg-slate-100 overflow-hidden items-center justify-center mr-3">
                  {c.avatar_url ? (
                    <Image source={{ uri: c.avatar_url }} className="w-full h-full" resizeMode="cover" />
                  ) : (
                    <FontAwesome name="user" size={18} color="#94a3b8" />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text className="font-ibm-bold text-sm text-slate-800" numberOfLines={1}>{c.user_name}</Text>
                  <Text className="font-ibm text-xs text-slate-400 mt-0.5" numberOfLines={1}>
                    {c.last_message || 'ยังไม่มีข้อความ'}
                  </Text>
                </View>
                {Number(c.unread_count) > 0 && (
                  <View className="bg-red-500 rounded-full items-center justify-center" style={{ minWidth: 20, height: 20, paddingHorizontal: 5 }}>
                    <Text className="font-ibm-bold text-white" style={{ fontSize: 10 }}>{c.unread_count}</Text>
                  </View>
                )}
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}
