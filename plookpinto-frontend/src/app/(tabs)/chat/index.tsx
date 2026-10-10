import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { getPublicSettings } from '../../../lib/settings';
import { supabase } from '../../../lib/supabase';

const POLL_INTERVAL_MS = 4000;

interface Message {
  id: number;
  sender_type: 'user' | 'admin';
  message: string;
  created_at: string;
}

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

function mergeMessages(prev: Message[], incoming: Message[]): Message[] {
  const byId = new Map<number, Message>();
  for (const m of prev) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return Array.from(byId.values()).sort((a, b) => a.id - b.id);
}

export default function ChatScreen() {
  const { status, profile } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(true);
  const [aiChatEnabled, setAiChatEnabled] = useState(false);
  const scrollViewRef = useRef<ScrollView>(null);
  const userIdRef = useRef<string | null>(null);
  const conversationIdRef = useRef<number | null>(null);
  const conversationPromiseRef = useRef<Promise<number | null> | null>(null);
  const sendingRef = useRef(false);

  useEffect(() => {
    getPublicSettings()
      .then((settings) => setAiChatEnabled(!!settings?.ai_chat_enabled))
      .catch(() => setAiChatEnabled(false));
  }, []);

  const getOrCreateConversationId = useCallback((userId: string): Promise<number | null> => {
    if (conversationIdRef.current) return Promise.resolve(conversationIdRef.current);
    if (conversationPromiseRef.current) return conversationPromiseRef.current;

    const promise = (async () => {
      try {
        const { data: existing } = await supabase
          .from('conversations')
          .select('id')
          .eq('user_id', Number(userId))
          .order('id', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (existing) {
          conversationIdRef.current = existing.id;
          return existing.id;
        }
        const { data: created, error } = await supabase
          .from('conversations')
          .insert({ user_id: Number(userId) })
          .select('id')
          .single();
        if (error || !created) return null;
        conversationIdRef.current = created.id;
        return created.id;
      } finally {
        conversationPromiseRef.current = null;
      }
    })();

    conversationPromiseRef.current = promise;
    return promise;
  }, []);

  const fetchMessages = useCallback(async () => {
    if (status === 'loading') return;
    const currentUserId = profile ? String(profile.id) : null;

    if (currentUserId !== userIdRef.current) {
      // ผู้ใช้เปลี่ยน (ออกจากระบบ/เข้าใหม่) — ล้าง state เดิมทั้งหมด
      userIdRef.current = currentUserId;
      conversationIdRef.current = null;
      conversationPromiseRef.current = null;
      setMessages([]);
    }

    if (!currentUserId) {
      setIsLoggedIn(false);
      setIsLoading(false);
      return;
    }
    setIsLoggedIn(true);

    try {
      const conversationId = await getOrCreateConversationId(currentUserId);
      if (!conversationId) return;
      const { data, error } = await supabase
        .from('messages')
        .select('id, sender_type, message, created_at')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true });
      if (!error && Array.isArray(data)) {
        setMessages((prev) => mergeMessages(prev, data as unknown as Message[]));
      }
    } catch (error) {
      console.error('ดึงข้อความล้มเหลว:', error);
    } finally {
      setIsLoading(false);
    }
  }, [getOrCreateConversationId, status, profile]);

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
    // Guard via ref (set synchronously before any await): `isSending` state is stale on rapid taps.
    if (!text || !userIdRef.current || sendingRef.current) return;
    sendingRef.current = true;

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
      setMessages((prev) => mergeMessages(prev, [data as unknown as Message]));
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (error) {
      console.error('ส่งข้อความล้มเหลว:', error);
      setInputText(text);
      Alert.alert('ส่งข้อความไม่สำเร็จ', 'กรุณาลองส่งข้อความอีกครั้ง');
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <View className="flex-row items-center flex-1">
          <Link href="/home" asChild>
            <TouchableOpacity className="pr-3">
              <FontAwesome name="chevron-left" size={18} color="#5b8c4d" />
            </TouchableOpacity>
          </Link>

          <FontAwesome name="user" size={18} color="#5b8c4d" />

          <View className="ml-3">
            <Text className="text-base font-ibm-bold text-slate-800">ฝ่ายสนับสนุนชุมชน</Text>
            <Text className="text-[10px] font-ibm-bold text-[#5b8c4d]">แอดมินจะตอบกลับเร็วที่สุด</Text>
          </View>
        </View>

        {aiChatEnabled && (
          <Link href="/ai-chat" asChild>
            <TouchableOpacity className="flex-row items-center bg-[#e2edd9] rounded-full px-3 py-1.5">
              <FontAwesome name="magic" size={13} color="#5b8c4d" />
              <Text className="text-[11px] font-ibm-bold text-[#5b8c4d] ml-1.5">ถามผู้ช่วย AI</Text>
            </TouchableOpacity>
          </Link>
        )}
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : !isLoggedIn ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-xs font-ibm-bold text-slate-400 text-center">กรุณาเข้าสู่ระบบก่อนเริ่มแชทครับ</Text>
        </View>
      ) : (
        <ScrollView
          ref={scrollViewRef}
          className="flex-1 px-4 pt-4"
          contentContainerStyle={{ paddingBottom: 20 }}
          onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
        >
          {messages.length === 0 && (
            <Text className="text-xs font-ibm-bold text-slate-400 text-center mt-4">
              ส่งข้อความแรกเพื่อเริ่มการสนทนากับทีมงานได้เลยครับ
            </Text>
          )}
          {messages.map((msg) => {
            const isMe = msg.sender_type === 'user';
            return (
              <View key={msg.id} className={`flex-row mb-4 ${isMe ? 'justify-end' : 'justify-start'}`}>
                <View
                  className={`max-w-[75%] rounded-xl px-4 py-2.5 ${
                    isMe ? 'bg-[#6b9649] rounded-tr-none' : 'bg-white border border-slate-100 rounded-tl-none'
                  }`}
                >
                  <Text className={`text-sm font-ibm leading-5 ${isMe ? 'text-white' : 'text-slate-800'}`}>
                    {msg.message}
                  </Text>
                  <Text className={`text-[9px] text-right mt-1 font-ibm-bold ${isMe ? 'text-emerald-100' : 'text-slate-400'}`}>
                    {formatTime(msg.created_at)}
                  </Text>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      {isLoggedIn && (
        <View className="bg-white p-4 border-t border-slate-100 flex-row items-center pb-8">
          <View className="flex-1 bg-[#f5f6f4] rounded-xl px-4 py-2 border border-slate-200 flex-row items-center">
            <TextInput
              className="flex-1 text-slate-800 font-ibm-bold text-sm max-h-20 p-0 m-0"
              placeholder="พิมพ์ข้อความของคุณ..."
              placeholderTextColor="#a0aec0"
              multiline
              value={inputText}
              onChangeText={setInputText}
            />
          </View>

          <TouchableOpacity
            className={`w-10 h-10 items-center justify-center rounded-full ml-2 ${
              inputText.trim() ? 'bg-[#6b9649]' : 'bg-slate-200'
            }`}
            onPress={handleSend}
            disabled={!inputText.trim() || isSending}
          >
            <FontAwesome name="paper-plane" size={16} color={inputText.trim() ? '#ffffff' : '#a0aec0'} />
          </TouchableOpacity>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}
