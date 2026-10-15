import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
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
import { supabase } from '../../../lib/supabase';

const POLL_INTERVAL_MS = 3500;

const getApiBaseUrl = () => {
  if (Platform.OS === 'android') return 'http://10.0.2.2:8001/api';
  return 'http://localhost:8001/api';
};

interface Message {
  id: number;
  sender_type: 'user' | 'admin' | 'ai' | 'system';
  message: string;
  created_at: string;
}

const QUICK_PROMPTS = [
  { label: '🙋 ขอคุยกับแอดมิน', action: 'escalate' },
  { label: '🛒 วิธีสั่งซื้อสินค้า', prompt: 'วิธีสั่งซื้อสินค้าทำยังไงครับ' },
  { label: '💰 การเติมเงิน Wallet', prompt: 'วิธีเติมเงินเข้า PlookPinto Wallet ทำยังไงครับ' },
  { label: '📦 เช็คสถานะจัดส่ง', prompt: 'ติดตามสถานะคำสั่งซื้อและการจัดส่งยังไงครับ' },
  { label: '🏪 วิธีเปิดร้านค้า', prompt: 'วิธีสมัครเปิดร้านค้าเกษตรกรทำยังไงครับ' },
  { label: '🎁 โค้ดส่วนลด', prompt: 'มีโค้ดส่วนลดหรือโปรโมชั่นอะไรบ้างครับ' },
];

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

export default function ChatScreen() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [isAITyping, setIsAITyping] = useState(false);
  const [conversationStatus, setConversationStatus] = useState<'ai' | 'waiting_admin' | 'admin_active'>('ai');
  const [needsAdmin, setNeedsAdmin] = useState(false);
  const [suggestedActions, setSuggestedActions] = useState<string[]>([]);

  const scrollViewRef = useRef<ScrollView>(null);
  const userIdRef = useRef<string | null>(null);
  const conversationIdRef = useRef<number | null>(null);

  // Fetch or create conversation
  const getOrCreateConversation = async (userId: string) => {
    if (conversationIdRef.current) return conversationIdRef.current;

    const { data: existing } = await supabase
      .from('conversations')
      .select('id, status, needs_admin')
      .eq('user_id', Number(userId))
      .maybeSingle();

    if (existing) {
      conversationIdRef.current = existing.id;
      setConversationStatus((existing.status as any) || 'ai');
      setNeedsAdmin(Boolean(existing.needs_admin));
      return existing.id;
    }

    const { data: created, error } = await supabase
      .from('conversations')
      .insert({ user_id: Number(userId), status: 'ai', needs_admin: false })
      .select('id, status, needs_admin')
      .single();

    if (error || !created) return null;
    conversationIdRef.current = created.id;
    return created.id;
  };

  // Fetch messages from database
  const fetchMessages = useCallback(async () => {
    let userId = userIdRef.current || (await SecureStore.getItemAsync('userId'));
    if (!userId) {
      const storedUsername = await SecureStore.getItemAsync('username');
      if (storedUsername) {
        const { data: uData } = await supabase
          .from('users')
          .select('id')
          .eq('username', storedUsername)
          .maybeSingle();
        if (uData?.id) {
          userId = String(uData.id);
          await SecureStore.setItemAsync('userId', userId);
        }
      }
    }
    if (!userId) {
      userId = '1';
    }
    userIdRef.current = userId;

    try {
      const convId = await getOrCreateConversation(userId);
      if (!convId) return;

      // 1. Fetch updated conversation status
      const { data: convData } = await supabase
        .from('conversations')
        .select('status, needs_admin')
        .eq('id', convId)
        .single();

      if (convData) {
        setConversationStatus((convData.status as any) || 'ai');
        setNeedsAdmin(Boolean(convData.needs_admin));
      }

      // 2. Fetch messages
      const { data: msgs, error } = await supabase
        .from('messages')
        .select('id, sender_type, message, created_at')
        .eq('conversation_id', convId)
        .order('created_at', { ascending: true });

      if (!error && Array.isArray(msgs)) {
        setMessages(msgs as unknown as Message[]);
      }

      // Mark unread admin/ai messages as read in Supabase
      await supabase
        .from('messages')
        .update({ is_read: true })
        .eq('conversation_id', convId)
        .in('sender_type', ['admin', 'ai'])
        .eq('is_read', false);

      // Mark chat notifications for this user as read in Supabase
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', Number(userId))
        .eq('link_url', '/chat')
        .eq('is_read', false);

      // Mark as read in backend Postgres directly
      const apiUrl = getApiBaseUrl();
      fetch(`${apiUrl}/chat/${userId}`).catch(() => {});
    } catch (error) {
      console.error('ดึงข้อความล้มเหลว:', error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setIsLoading(true);
      fetchMessages();
      const interval = setInterval(fetchMessages, POLL_INTERVAL_MS);
      return () => clearInterval(interval);
    }, [fetchMessages])
  );

  // Send message via Backend AI endpoint or Supabase fallback
  const handleSendText = async (textToSend?: string) => {
    const text = (textToSend !== undefined ? textToSend : inputText).trim();
    if (!text || !userIdRef.current) return;

    setInputText('');
    setIsSending(true);
    setIsAITyping(true);

    const tempUserMsg: Message = {
      id: Date.now(),
      sender_type: 'user',
      message: text,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 50);

    try {
      const apiUrl = getApiBaseUrl();
      const res = await fetch(`${apiUrl}/chat/${userIdRef.current}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          if (data.ai_message) {
            setMessages((prev) => {
              // Replace optimistic temp user msg with verified msg if needed
              const filtered = prev.filter((m) => m.id !== tempUserMsg.id);
              return [...filtered, data.user_message, data.ai_message];
            });
          }
          if (data.conversation_status) {
            setConversationStatus(data.conversation_status);
          }
          if (data.needs_admin !== undefined) {
            setNeedsAdmin(data.needs_admin);
          }
          if (data.suggested_actions) {
            setSuggestedActions(data.suggested_actions);
          }
        }
      } else {
        // Fallback to direct Supabase insert if API server is not reached
        const convId = await getOrCreateConversation(userIdRef.current);
        if (convId) {
          await supabase.from('messages').insert({
            conversation_id: convId,
            sender_type: 'user',
            message: text,
          });
          await fetchMessages();
        }
      }
    } catch (error) {
      console.warn('API error, falling back to Supabase:', error);
      const convId = await getOrCreateConversation(userIdRef.current);
      if (convId) {
        await supabase.from('messages').insert({
          conversation_id: convId,
          sender_type: 'user',
          message: text,
        });
        await fetchMessages();
      }
    } finally {
      setIsSending(false);
      setIsAITyping(false);
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 150);
    }
  };

  // Request escalation to Human Admin
  const handleEscalateToAdmin = async () => {
    if (!userIdRef.current) return;

    Alert.alert(
      'ติดต่อเจ้าหน้าที่แอดมิน',
      'คุณต้องการส่งต่อบทสนทนานี้ให้เจ้าหน้าที่แอดมินของ PlookPinto เพื่อช่วยเหลือโดยตรงใช่หรือไม่?',
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ยืนยันติดต่อแอดมิน',
          onPress: async () => {
            setIsSending(true);
            try {
              const apiUrl = getApiBaseUrl();
              const res = await fetch(`${apiUrl}/chat/${userIdRef.current}/escalate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason: 'ผู้ใช้กดปุ่มขอติดต่อแอดมิน' }),
              });

              if (res.ok) {
                const data = await res.json();
                if (data.ai_message) {
                  setMessages((prev) => [...prev, data.ai_message]);
                }
                setConversationStatus('waiting_admin');
                setNeedsAdmin(true);
              } else {
                await handleSendText('ขอคุยกับเจ้าหน้าที่แอดมินครับ');
              }
            } catch {
              await handleSendText('ขอคุยกับเจ้าหน้าที่แอดมินครับ');
            } finally {
              setIsSending(false);
              setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
            }
          },
        },
      ]
    );
  };

  // Switch back to AI mode
  const handleSwitchBackToAI = async () => {
    if (!userIdRef.current) return;
    try {
      const apiUrl = getApiBaseUrl();
      const res = await fetch(`${apiUrl}/chat/${userIdRef.current}/switch-ai`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ai_message) {
          setMessages((prev) => [...prev, data.ai_message]);
        }
        setConversationStatus('ai');
        setNeedsAdmin(false);
      }
    } catch {
      setConversationStatus('ai');
      setNeedsAdmin(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1 bg-[#f8f9fa]">
      {/* ─── Header bar ─── */}
      <View className="bg-white px-4 pt-14 pb-3 border-b border-slate-100 shadow-xs">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center flex-1">
            <Link href="/home" asChild>
              <TouchableOpacity className="pr-3 p-1">
                <FontAwesome name="chevron-left" size={18} color="#5b8c4d" />
              </TouchableOpacity>
            </Link>

            {/* Avatar / Icon */}
            <View
              className={`w-10 h-10 rounded-full items-center justify-center mr-3 ${
                conversationStatus === 'admin_active'
                  ? 'bg-purple-100 border border-purple-200'
                  : conversationStatus === 'waiting_admin'
                  ? 'bg-amber-100 border border-amber-200'
                  : 'bg-emerald-100 border border-emerald-200'
              }`}
            >
              <FontAwesome
                name={conversationStatus === 'admin_active' ? 'user' : 'leaf'}
                size={18}
                color={
                  conversationStatus === 'admin_active'
                    ? '#7c3aed'
                    : conversationStatus === 'waiting_admin'
                    ? '#d97706'
                    : '#059669'
                }
              />
            </View>

            <View className="flex-1">
              <View className="flex-row items-center">
                <Text className="text-sm font-ibm-bold text-slate-800">
                  {conversationStatus === 'admin_active'
                    ? 'เจ้าหน้าที่แอดมิน PlookPinto'
                    : 'น้องปลูกปิ่นโต (AI Assistant)'}
                </Text>
              </View>
              <Text
                className={`text-[11px] font-ibm-bold ${
                  conversationStatus === 'admin_active'
                    ? 'text-purple-600'
                    : conversationStatus === 'waiting_admin'
                    ? 'text-amber-600'
                    : 'text-[#5b8c4d]'
                }`}
              >
                {conversationStatus === 'admin_active'
                  ? '👨‍💼 แอดมินกำลังคุยกับคุณ'
                  : conversationStatus === 'waiting_admin'
                  ? '⏳ กำลังรอเจ้าหน้าที่แอดมินตอบกลับ...'
                  : '🤖 AI ตอบทันทีตลอด 24 ชม.'}
              </Text>
            </View>
          </View>

          {/* Action button in header */}
          {conversationStatus === 'waiting_admin' ? (
            <TouchableOpacity
              onPress={handleSwitchBackToAI}
              className="bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-lg active:bg-emerald-100"
            >
              <Text className="text-[10px] font-ibm-bold text-emerald-700">🤖 คุยกับ AI</Text>
            </TouchableOpacity>
          ) : conversationStatus === 'ai' ? (
            <TouchableOpacity
              onPress={handleEscalateToAdmin}
              className="bg-slate-100 border border-slate-200 px-2.5 py-1.5 rounded-lg active:bg-slate-200"
            >
              <Text className="text-[10px] font-ibm-bold text-slate-600">🙋 คุยกับแอดมิน</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Waiting Admin Banner */}
        {conversationStatus === 'waiting_admin' && (
          <View className="mt-2.5 bg-amber-50 border border-amber-200 p-2.5 rounded-xl flex-row items-center justify-between">
            <View className="flex-row items-center flex-1 pr-2">
              <FontAwesome name="clock-o" size={13} color="#d97706" />
              <Text className="text-[11px] font-ibm text-amber-800 ml-2 flex-1">
                ระบบได้ส่งต่อเรื่องของคุณให้เจ้าหน้าที่แล้ว แอดมินจะตอบกลับในเร็วๆ นี้ครับ
              </Text>
            </View>
          </View>
        )}
      </View>

      {/* ─── Message List ─── */}
      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
          <Text className="text-xs font-ibm text-slate-400 mt-2">กำลังเชื่อมต่อระบบแชท...</Text>
        </View>
      ) : !userIdRef.current ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="lock" size={30} color="#94a3b8" />
          <Text className="text-sm font-ibm-bold text-slate-700 mt-3 text-center">
            กรุณาเข้าสู่ระบบก่อนเริ่มสนทนาครับ
          </Text>
          <Text className="text-xs font-ibm text-slate-400 text-center mt-1">
            เข้าสู่ระบบเพื่อพูดคุยกับ AI และทีมงาน PlookPinto
          </Text>
        </View>
      ) : (
        <ScrollView
          ref={scrollViewRef}
          className="flex-1 px-4 pt-4"
          contentContainerStyle={{ paddingBottom: 20 }}
          onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
          showsVerticalScrollIndicator={false}
        >
          {messages.length === 0 && (
            <View className="bg-white rounded-2xl p-5 border border-slate-200 my-4 shadow-xs">
              <View className="w-12 h-12 rounded-full bg-emerald-100 items-center justify-center self-center mb-3">
                <FontAwesome name="leaf" size={22} color="#5b8c4d" />
              </View>
              <Text className="text-base font-ibm-bold text-slate-800 text-center mb-1">
                ยินดีต้อนรับสู่แชท PlookPinto 🌱
              </Text>
              <Text className="text-xs font-ibm text-slate-500 text-center leading-5 mb-3">
                น้องปลูกปิ่นโต AI พร้อมช่วยเหลือเรื่องการสั่งซื้อผักสด เมล็ดพันธุ์ วอลเล็ต และการเปิดร้านค้าตลอด 24 ชม.
                หากมีเรื่องที่ตอบไม่ได้ ระบบจะส่งต่อให้เจ้าหน้าที่แอดมินดูแลทันทีครับ!
              </Text>
            </View>
          )}

          {messages.map((msg) => {
            const isUser = msg.sender_type === 'user';
            const isAdmin = msg.sender_type === 'admin';
            const isSystem = msg.sender_type === 'system';

            if (isSystem) {
              return (
                <View key={msg.id} className="items-center my-3">
                  <View className="bg-slate-200/80 px-3.5 py-1.5 rounded-full">
                    <Text className="text-[11px] font-ibm text-slate-600 text-center">{msg.message}</Text>
                  </View>
                </View>
              );
            }

            return (
              <View
                key={msg.id}
                className={`flex-row mb-4 ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                {/* Avatar for AI / Admin */}
                {!isUser && (
                  <View
                    className={`w-7 h-7 rounded-full items-center justify-center mr-2 mt-1 ${
                      isAdmin ? 'bg-purple-100' : 'bg-emerald-100'
                    }`}
                  >
                    <FontAwesome
                      name={isAdmin ? 'user' : 'leaf'}
                      size={12}
                      color={isAdmin ? '#7c3aed' : '#059669'}
                    />
                  </View>
                )}

                <View
                  className={`max-w-[78%] rounded-2xl px-4 py-3 shadow-xs ${
                    isUser
                      ? 'bg-[#5b8c4d] rounded-tr-none'
                      : isAdmin
                      ? 'bg-purple-50 border border-purple-200 rounded-tl-none'
                      : 'bg-white border border-slate-200 rounded-tl-none'
                  }`}
                >
                  {/* Sender Header for AI / Admin */}
                  {!isUser && (
                    <View className="flex-row items-center mb-1 pb-1 border-b border-slate-100">
                      <Text
                        className={`text-[10px] font-ibm-bold ${
                          isAdmin ? 'text-purple-700' : 'text-emerald-700'
                        }`}
                      >
                        {isAdmin ? '👨‍💼 เจ้าหน้าที่แอดมิน' : '🤖 น้องปลูกปิ่นโต (AI)'}
                      </Text>
                    </View>
                  )}

                  <Text
                    className={`text-sm font-ibm leading-5 ${
                      isUser ? 'text-white font-ibm-bold' : 'text-slate-800'
                    }`}
                  >
                    {msg.message}
                  </Text>

                  <Text
                    className={`text-[9px] text-right mt-1 font-ibm-bold ${
                      isUser ? 'text-emerald-100' : 'text-slate-400'
                    }`}
                  >
                    {formatTime(msg.created_at)}
                  </Text>
                </View>
              </View>
            );
          })}

          {/* AI Typing Indicator */}
          {isAITyping && (
            <View className="flex-row items-center mb-3">
              <View className="w-7 h-7 rounded-full bg-emerald-100 items-center justify-center mr-2">
                <FontAwesome name="leaf" size={12} color="#059669" />
              </View>
              <View className="bg-white border border-slate-200 rounded-2xl rounded-tl-none px-4 py-2.5 flex-row items-center shadow-xs">
                <ActivityIndicator size="small" color="#5b8c4d" className="mr-2" />
                <Text className="text-xs font-ibm text-slate-500">น้องปลูกปิ่นโตกำลังคิดคำตอบ...</Text>
              </View>
            </View>
          )}

          {/* Suggested Actions Chips */}
          {suggestedActions.length > 0 && !isAITyping && (
            <View className="mt-1 mb-3">
              <Text className="text-[10px] font-ibm-bold text-slate-400 mb-1.5">คำถามหรือการดำเนินการที่แนะนำ:</Text>
              <View className="flex-row flex-wrap">
                {suggestedActions.map((act) => (
                  <TouchableOpacity
                    key={act}
                    onPress={() => {
                      if (act.includes('แอดมิน')) {
                        handleEscalateToAdmin();
                      } else {
                        handleSendText(act);
                      }
                    }}
                    className="bg-white border border-emerald-300 rounded-full px-3 py-1.5 mr-2 mb-2 active:bg-emerald-50 shadow-xs"
                  >
                    <Text className="text-xs font-ibm-bold text-emerald-800">{act}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
        </ScrollView>
      )}

      {/* ─── Quick Prompt Chips ─── */}
      <View className="bg-white border-t border-slate-100 px-3 py-2">
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {QUICK_PROMPTS.map((item) => (
            <TouchableOpacity
              key={item.label}
              onPress={() => {
                if (item.action === 'escalate') {
                  handleEscalateToAdmin();
                } else if (item.prompt) {
                  handleSendText(item.prompt);
                }
              }}
              disabled={isSending}
              className="bg-slate-100 border border-slate-200 rounded-full px-3 py-1.5 mr-2 active:bg-slate-200"
            >
              <Text className="text-xs font-ibm-bold text-slate-700">{item.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* ─── Input Bar ─── */}
      <View className="bg-white px-4 py-3 border-t border-slate-100 flex-row items-center pb-8">
        <View className="flex-1 bg-[#f5f6f4] rounded-2xl px-4 py-2 border border-slate-200 flex-row items-center">
          <TextInput
            className="flex-1 text-slate-800 font-ibm-bold text-sm max-h-24 p-0 m-0"
            placeholder={
              conversationStatus === 'waiting_admin'
                ? 'พิมพ์ข้อความเพิ่มเติมเพื่อแจ้งแอดมิน...'
                : 'ถามคำถามกับน้องปลูกปิ่นโต AI...'
            }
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
          onPress={() => handleSendText()}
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
