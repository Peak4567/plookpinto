import { Ionicons } from '@expo/vector-icons';
import { Link, useFocusEffect } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { supabase } from '../../../lib/supabase';

import { colors } from '../../../theme/tokens';
import { ScreenHeader } from '../../../components/ui';
const POLL_INTERVAL_MS = 4000;

interface Message {
  id: number;
  sender_type: 'user' | 'admin';
  message: string;
  created_at: string;
}

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

export default function ChatScreen() {
  const { ready, profile } = useRequireAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const scrollViewRef = useRef<ScrollView>(null);
  // Own user id from the server-verified profile; RLS limits conversations/messages to the caller.
  const userIdRef = useRef<number | null>(null);
  const conversationIdRef = useRef<number | null>(null);

  const getOrCreateConversationId = async (userId: number) => {
    if (conversationIdRef.current) return conversationIdRef.current;
    const { data: existing } = await supabase
      .from('conversations')
      .select('id')
      .eq('user_id', userId)
      .maybeSingle();
    if (existing) {
      conversationIdRef.current = existing.id;
      return existing.id;
    }
    const { data: created, error } = await supabase
      .from('conversations')
      .insert({ user_id: userId })
      .select('id')
      .single();
    if (error || !created) return null;
    conversationIdRef.current = created.id;
    return created.id;
  };

  const fetchMessages = useCallback(async () => {
    if (!ready || !profile) {
      setIsLoading(false);
      return;
    }
    const userId = profile.id;
    userIdRef.current = userId;
    try {
      const conversationId = await getOrCreateConversationId(userId);
      if (!conversationId) return;
      const { data, error } = await supabase
        .from('messages')
        .select('id, sender_type, message, created_at')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true });
      if (!error && Array.isArray(data)) setMessages(data as unknown as Message[]);
    } catch (error) {
      console.error('ดึงข้อความล้มเหลว:', error);
    } finally {
      setIsLoading(false);
    }
  }, [ready, profile]);

  useFocusEffect(
    useCallback(() => {
      setIsLoading(true);
      fetchMessages();
      const interval = setInterval(fetchMessages, POLL_INTERVAL_MS);
      return () => clearInterval(interval);
    }, [fetchMessages])
  );

  const handleSend = async () => {
    const text = inputText.trim();
    if (!text || !userIdRef.current) return;

    setInputText('');
    setIsSending(true);
    try {
      const conversationId = await getOrCreateConversationId(userIdRef.current);
      if (!conversationId) throw new Error('no conversation');
      const { data, error } = await supabase
        .from('messages')
        .insert({ conversation_id: conversationId, sender_type: 'user', message: text })
        .select('id, sender_type, message, created_at')
        .single();
      if (error) throw error;
      await supabase.from('conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversationId);
      setMessages((prev) => [...prev, data as unknown as Message]);
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (error) {
      console.error('ส่งข้อความล้มเหลว:', error);
      // keep the unsent text so the user can retry
      setInputText((current) => current || text);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1 bg-page">
      <ScreenHeader title="ฝ่ายสนับสนุนชุมชน" subtitle="แอดมินจะตอบกลับเร็วที่สุด" />

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : !userIdRef.current ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-small font-kanit-medium text-ink-3 text-center">กรุณาเข้าสู่ระบบก่อนเริ่มแชทครับ</Text>
        </View>
      ) : (
        <ScrollView
          ref={scrollViewRef}
          className="flex-1 px-4 pt-4"
          contentContainerStyle={{ paddingBottom: 20 }}
          onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
        >
          {messages.length === 0 && (
            <Text className="text-small font-kanit-medium text-ink-3 text-center mt-4">
              ส่งข้อความแรกเพื่อเริ่มการสนทนากับทีมงานได้เลยครับ
            </Text>
          )}
          {messages.map((msg) => {
            const isMe = msg.sender_type === 'user';
            return (
              <View key={msg.id} className={`flex-row mb-4 ${isMe ? 'justify-end' : 'justify-start'}`}>
                <View
                  className={`max-w-[75%] rounded-card px-4 py-2.5 ${
                    isMe ? 'bg-brand rounded-tr-none' : 'bg-white border border-line rounded-tl-none'
                  }`}
                >
                  <Text className={`text-body font-kanit leading-5 ${isMe ? 'text-white' : 'text-ink'}`}>
                    {msg.message}
                  </Text>
                  <Text className={`text-caption text-right mt-1 font-kanit-medium ${isMe ? 'text-emerald-100' : 'text-ink-3'}`}>
                    {formatTime(msg.created_at)}
                  </Text>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      <View className="bg-white p-4 border-t border-line flex-row items-center pb-8">
        <View className="flex-1 bg-page rounded-card px-4 py-2 border border-line flex-row items-center">
          <TextInput
            className="flex-1 text-ink font-kanit-medium text-body max-h-20 p-0 m-0"
            placeholder="พิมพ์ข้อความของคุณ..."
            placeholderTextColor={colors.ink4}
            multiline
            value={inputText}
            onChangeText={setInputText}
          />
        </View>

        <TouchableOpacity
          className={`w-10 h-10 items-center justify-center rounded-full ml-2 ${
            inputText.trim() ? 'bg-brand' : 'bg-slate-200'
          }`}
          onPress={handleSend}
          disabled={!inputText.trim() || isSending}
        >
          <Ionicons name="paper-plane-outline" size={16} color={inputText.trim() ? colors.card : colors.ink4} />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}
