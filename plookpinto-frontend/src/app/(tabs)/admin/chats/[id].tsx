import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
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
import { supabase } from '../../../../lib/supabase';

const POLL_INTERVAL_MS = 3500;

interface Message {
  id: number;
  sender_type: 'user' | 'admin' | 'ai' | 'system';
  message: string;
  created_at: string;
}

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

export default function AdminChatDetailScreen() {
  const router = useRouter();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();

  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [conversationStatus, setConversationStatus] = useState<'ai' | 'waiting_admin' | 'admin_active'>('ai');
  const [escalationReason, setEscalationReason] = useState<string | null>(null);
  const [targetUserId, setTargetUserId] = useState<number | null>(null);

  const scrollViewRef = useRef<ScrollView>(null);

  // Fetch conversation info & messages
  const fetchMessages = useCallback(async () => {
    try {
      // 1. Get conversation details
      const { data: conv } = await supabase
        .from('conversations')
        .select('id, user_id, status, needs_admin, escalation_reason')
        .eq('id', Number(id))
        .single();

      if (conv) {
        setConversationStatus((conv.status as any) || (conv.needs_admin ? 'waiting_admin' : 'ai'));
        setEscalationReason(conv.escalation_reason || null);
        setTargetUserId(conv.user_id);
      }

      // 2. Get messages
      const { data, error } = await supabase
        .from('messages')
        .select('id, sender_type, message, created_at')
        .eq('conversation_id', id)
        .order('created_at', { ascending: true });

      if (!error && Array.isArray(data)) {
        setMessages(data as unknown as Message[]);
      }

      // Mark user messages as read
      await supabase
        .from('messages')
        .update({ is_read: true })
        .eq('conversation_id', id)
        .eq('sender_type', 'user')
        .eq('is_read', false);

      // Mark admin notifications for this chat as read
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('link_url', `/admin/chats/${id}`)
        .eq('is_read', false);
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

  // Send admin message & notify user
  const handleSend = async () => {
    const text = inputText.trim();
    if (!text) return;

    setInputText('');
    setIsSending(true);

    try {
      // 1. Insert admin message
      const { data, error } = await supabase
        .from('messages')
        .insert({ conversation_id: id, sender_type: 'admin', message: text })
        .select('id, sender_type, message, created_at')
        .single();

      if (error) throw error;

      // 2. Update conversation status to admin_active
      await supabase
        .from('conversations')
        .update({
          status: 'admin_active',
          needs_admin: false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id);

      setConversationStatus('admin_active');
      setMessages((prev) => [...prev, data as unknown as Message]);
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);

      // 3. Send Notification to customer
      if (targetUserId) {
        await supabase.from('notifications').insert([
          {
            user_id: targetUserId,
            category: 'แชทสนับสนุนลูกค้า',
            title: 'แอดมินได้ตอบกลับข้อความของคุณแล้ว 💬',
            detail: text.length > 70 ? text.slice(0, 67) + '...' : text,
            icon: 'comments',
            icon_color: '#5b8c4d',
            link_url: '/chat',
            is_read: false,
          },
        ]);
      }
    } catch (error: any) {
      console.error('ส่งข้อความล้มเหลว:', error);
      Alert.alert('เกิดข้อผิดพลาด', error.message || 'ไม่สามารถส่งข้อความได้');
    } finally {
      setIsSending(false);
    }
  };

  // Hand over conversation back to AI
  const handleHandoverToAI = () => {
    Alert.alert(
      'มอบหมายให้ AI ดูแลต่อ',
      'คุณต้องการสลับบทสนทนานี้ให้ "น้องปลูกปิ่นโต AI" ดูแลลูกค้าต่อใช่หรือไม่?',
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ส่งต่อให้ AI',
          onPress: async () => {
            try {
              await supabase
                .from('conversations')
                .update({
                  status: 'ai',
                  needs_admin: false,
                  escalation_reason: null,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', id);

              // Insert system announcement message
              await supabase.from('messages').insert({
                conversation_id: id,
                sender_type: 'system',
                message: 'แอดมินได้เสร็จสิ้นการดูแลในเคสนี้แล้ว น้องปลูกปิ่นโต AI จะคอยช่วยเหลือคุณต่อไปครับ 🌱',
              });

              setConversationStatus('ai');
              await fetchMessages();
              Alert.alert('สำเร็จ', 'ส่งต่อให้ AI เรียบร้อยแล้ว');
            } catch (err: any) {
              Alert.alert('เกิดข้อผิดพลาด', err.message);
            }
          },
        },
      ]
    );
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1 bg-[#f8f9fa]">
      {/* ─── Header ─── */}
      <View className="bg-white px-4 pt-14 pb-3 border-b border-slate-100 shadow-xs">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center flex-1 pr-2">
            <TouchableOpacity onPress={() => router.back()} className="pr-3 p-1">
              <FontAwesome name="chevron-left" size={18} color="#5b8c4d" />
            </TouchableOpacity>

            <View className="w-9 h-9 rounded-full bg-slate-100 items-center justify-center mr-2.5 border border-slate-200">
              <FontAwesome name="user" size={15} color="#64748b" />
            </View>

            <View className="flex-1">
              <Text className="text-base font-ibm-bold text-slate-800" numberOfLines={1}>
                {name || 'ลูกค้า'}
              </Text>
              <View className="flex-row items-center">
                <View
                  className={`w-2 h-2 rounded-full mr-1.5 ${
                    conversationStatus === 'waiting_admin'
                      ? 'bg-red-500'
                      : conversationStatus === 'admin_active'
                      ? 'bg-purple-600'
                      : 'bg-emerald-500'
                  }`}
                />
                <Text
                  className={`text-[10px] font-ibm-bold ${
                    conversationStatus === 'waiting_admin'
                      ? 'text-red-600'
                      : conversationStatus === 'admin_active'
                      ? 'text-purple-600'
                      : 'text-emerald-700'
                  }`}
                >
                  {conversationStatus === 'waiting_admin'
                    ? '⚠️ รอตอบคุณ'
                    : conversationStatus === 'admin_active'
                    ? 'คุณกำลังคุยอยู่'
                    : 'AI กำลังดูแล'}
                </Text>
              </View>
            </View>
          </View>

          {/* Action: Handover to AI */}
          <TouchableOpacity
            onPress={handleHandoverToAI}
            className="bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-lg flex-row items-center active:bg-emerald-100"
          >
            <FontAwesome name="leaf" size={11} color="#059669" />
            <Text className="text-[10px] font-ibm-bold text-emerald-800 ml-1">ให้ AI ดูแลต่อ</Text>
          </TouchableOpacity>
        </View>

        {/* Escalation alert bar */}
        {conversationStatus === 'waiting_admin' && (
          <View className="mt-2 bg-red-50 border border-red-200 p-2.5 rounded-xl flex-row items-center">
            <FontAwesome name="exclamation-circle" size={14} color="#dc2626" />
            <Text className="text-xs font-ibm-bold text-red-800 ml-2 flex-1">
              ลูกค้ารอแอดมินช่วยเหลือ: {escalationReason || 'ต้องการคุยกับเจ้าหน้าที่'}
            </Text>
          </View>
        )}
      </View>

      {/* ─── Messages List ─── */}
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
          showsVerticalScrollIndicator={false}
        >
          {messages.map((msg) => {
            const isUser = msg.sender_type === 'user';
            const isAdmin = msg.sender_type === 'admin';
            const isAI = msg.sender_type === 'ai';
            const isSystem = msg.sender_type === 'system';

            if (isSystem) {
              return (
                <View key={msg.id} className="items-center my-3">
                  <View className="bg-slate-200/80 px-3.5 py-1 rounded-full">
                    <Text className="text-[10px] font-ibm text-slate-600 text-center">{msg.message}</Text>
                  </View>
                </View>
              );
            }

            return (
              <View
                key={msg.id}
                className={`flex-row mb-4 ${isAdmin ? 'justify-end' : 'justify-start'}`}
              >
                {/* Left icon for User or AI */}
                {!isAdmin && (
                  <View
                    className={`w-7 h-7 rounded-full items-center justify-center mr-2 mt-1 ${
                      isAI ? 'bg-emerald-100 border border-emerald-200' : 'bg-slate-200'
                    }`}
                  >
                    <FontAwesome
                      name={isAI ? 'leaf' : 'user'}
                      size={12}
                      color={isAI ? '#059669' : '#64748b'}
                    />
                  </View>
                )}

                <View
                  className={`max-w-[78%] rounded-2xl px-4 py-2.5 shadow-xs ${
                    isAdmin
                      ? 'bg-[#5b8c4d] rounded-tr-none'
                      : isAI
                      ? 'bg-emerald-50/60 border border-emerald-200 rounded-tl-none'
                      : 'bg-white border border-slate-200 rounded-tl-none'
                  }`}
                >
                  {/* Sender label */}
                  <View className="flex-row items-center mb-0.5 pb-0.5 border-b border-black/5">
                    <Text
                      className={`text-[9px] font-ibm-bold ${
                        isAdmin
                          ? 'text-emerald-100'
                          : isAI
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {isAdmin ? 'คุณ (แอดมิน)' : isAI ? '🤖 น้องปลูกปิ่นโต (AI)' : `ลูกค้า (${name || 'ผู้ใช้'})`}
                    </Text>
                  </View>

                  <Text
                    className={`text-sm font-ibm leading-5 ${
                      isAdmin ? 'text-white font-ibm-bold' : 'text-slate-800'
                    }`}
                  >
                    {msg.message}
                  </Text>

                  <Text
                    className={`text-[9px] text-right mt-1 font-ibm-bold ${
                      isAdmin ? 'text-emerald-100' : 'text-slate-400'
                    }`}
                  >
                    {formatTime(msg.created_at)}
                  </Text>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      {/* ─── Input Bar ─── */}
      <View className="bg-white p-4 border-t border-slate-100 flex-row items-center pb-8">
        <View className="flex-1 bg-[#f5f6f4] rounded-2xl px-4 py-2 border border-slate-200 flex-row items-center">
          <TextInput
            className="flex-1 text-slate-800 font-ibm-bold text-sm max-h-24 p-0 m-0"
            placeholder="ตอบกลับลูกค้าในฐานะแอดมิน..."
            placeholderTextColor="#a0aec0"
            multiline
            value={inputText}
            onChangeText={setInputText}
          />
        </View>

        <TouchableOpacity
          className={`w-11 h-11 items-center justify-center rounded-full ml-2 shadow-sm ${
            inputText.trim() && !isSending ? 'bg-[#5b8c4d] active:opacity-80' : 'bg-slate-200'
          }`}
          onPress={handleSend}
          disabled={!inputText.trim() || isSending}
        >
          {isSending ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <FontAwesome name="paper-plane" size={16} color={inputText.trim() ? '#ffffff' : '#a0aec0'} />
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}
