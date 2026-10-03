import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '../../../../lib/supabase';
import { firstParam } from '../../../../lib/validate';

const POLL_INTERVAL_MS = 4000;

interface Message {
  id: number;
  sender_type: 'user' | 'admin';
  message: string;
  created_at: string;
}

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

export default function AdminChatDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string; name?: string }>();
  const id = firstParam(params.id);
  const name = firstParam(params.name);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const scrollViewRef = useRef<ScrollView>(null);

  const fetchMessages = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('messages')
        .select('id, sender_type, message, created_at, is_read')
        .eq('conversation_id', id)
        .order('created_at', { ascending: true });
      if (!error && Array.isArray(data)) {
        setMessages((prev) => {
          const byId = new Map(prev.map((m) => [m.id, m]));
          for (const m of data as unknown as Message[]) {
            byId.set(m.id, m);
          }
          return Array.from(byId.values()).sort(
            (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
          );
        });
      }

      const hasUnread = Array.isArray(data) && data.some((m: any) => m.sender_type === 'user' && m.is_read === false);
      if (hasUnread) {
        await supabase
          .from('messages')
          .update({ is_read: true })
          .eq('conversation_id', id)
          .eq('sender_type', 'user')
          .eq('is_read', false);
      }
    } catch (error) {
      console.error('ดึงข้อความล้มเหลว:', error);
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      setIsLoading(true);
      fetchMessages();
      const interval = setInterval(fetchMessages, POLL_INTERVAL_MS);
      return () => clearInterval(interval);
    }, [fetchMessages])
  );

  const handleSend = async () => {
    if (isSending) return;
    const text = inputText.trim();
    if (!text) return;
    setIsSending(true);
    try {
      const { data, error } = await supabase
        .from('messages')
        .insert({ conversation_id: id, sender_type: 'admin', message: text })
        .select('id, sender_type, message, created_at')
        .single();
      if (error || !data) throw error ?? new Error('ส่งข้อความไม่สำเร็จ');
      await supabase.from('conversations').update({ updated_at: new Date().toISOString() }).eq('id', id);
      setInputText('');
      setMessages((prev) => [...prev, data as unknown as Message]);
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (error) {
      console.error('ส่งข้อความล้มเหลว:', error);
      Alert.alert('ผิดพลาด', 'ไม่สามารถส่งข้อความได้ กรุณาลองใหม่');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="pr-3">
          <FontAwesome name="chevron-left" size={18} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">{name || 'ผู้ใช้งาน'}</Text>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView
          ref={scrollViewRef}
          className="flex-1 px-4 pt-4"
          contentContainerStyle={{ paddingBottom: 20 }}
          onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
        >
          {messages.map((msg) => {
            const isAdmin = msg.sender_type === 'admin';
            return (
              <View key={msg.id} className={`flex-row mb-4 ${isAdmin ? 'justify-end' : 'justify-start'}`}>
                <View
                  className={`max-w-[75%] rounded-xl px-4 py-2.5 ${
                    isAdmin ? 'bg-[#6b9649] rounded-tr-none' : 'bg-white border border-slate-100 rounded-tl-none'
                  }`}
                >
                  <Text className={`text-sm font-ibm leading-5 ${isAdmin ? 'text-white' : 'text-slate-800'}`}>
                    {msg.message}
                  </Text>
                  <Text className={`text-[9px] text-right mt-1 font-ibm-bold ${isAdmin ? 'text-emerald-100' : 'text-slate-400'}`}>
                    {formatTime(msg.created_at)}
                  </Text>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      <View className="bg-white p-4 border-t border-slate-100 flex-row items-center pb-8">
        <View className="flex-1 bg-[#f5f6f4] rounded-xl px-4 py-2 border border-slate-200 flex-row items-center">
          <TextInput
            className="flex-1 text-slate-800 font-ibm-bold text-sm max-h-20 p-0 m-0"
            placeholder="ตอบกลับลูกค้า..."
            placeholderTextColor="#a0aec0"
            multiline
            value={inputText}
            onChangeText={setInputText}
          />
        </View>
        <TouchableOpacity
          className={`w-10 h-10 items-center justify-center rounded-full ml-2 ${inputText.trim() ? 'bg-[#6b9649]' : 'bg-slate-200'}`}
          onPress={handleSend}
          disabled={!inputText.trim() || isSending}
        >
          <FontAwesome name="paper-plane" size={16} color={inputText.trim() ? '#ffffff' : '#a0aec0'} />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}
