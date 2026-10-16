import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import {
  AI_MESSAGE_MAX_CHARS,
  type AiChatProductCard,
  type AiChatUsage,
  type AiSession,
  deleteMyAiSession,
  getAiSessionMessages,
  listMyAiSessions,
  sendAiChatMessage,
} from '../../../lib/api/ai';
import { ApiError } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { openProductDetail } from '../../../lib/navigation';
import { getPublicSettings } from '../../../lib/settings';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  products?: AiChatProductCard[];
}

interface RateLimitState {
  /** Epoch ms when the user may send again. */
  until: number;
  /** true = daily quota (show the reset time), false = per-minute limit (show a countdown). */
  daily: boolean;
}

const BKK_OFFSET_MS = 7 * 60 * 60 * 1000;
const MINUTE_LIMIT_FALLBACK_MS = 60 * 1000;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Bangkok wall-clock `HH:MM` for an epoch ms / ISO string (no Intl timeZone dependency). */
function formatBkkHm(value: number | string): string {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  const d = new Date(ms + BKK_OFFSET_MS);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** Bangkok `D/M HH:MM` for session rows. */
function formatBkkShort(iso: string): string {
  const d = new Date(Date.parse(iso) + BKK_OFFSET_MS);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** Thai text for the `ai-chat` / session error codes (ERROR_MESSAGES_TH is generic for some of them). */
function aiErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'AI_DISABLED':
        return 'ผู้ช่วย AI ปิดใช้งานอยู่ในขณะนี้';
      case 'AI_NOT_CONFIGURED':
        return 'ผู้ช่วย AI ยังไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง';
      case 'UPSTREAM_ERROR':
        return 'ผู้ช่วย AI ขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง';
      case 'NOT_FOUND':
        return 'ไม่พบห้องแชทนี้ อาจถูกลบไปแล้ว';
      case 'VALIDATION_ERROR':
        return `ข้อความไม่ถูกต้อง (ต้องมี 1–${AI_MESSAGE_MAX_CHARS} ตัวอักษร)`;
      case 'RATE_LIMITED':
        return 'ส่งข้อความถี่เกินไป กรุณารอสักครู่';
      default:
        break;
    }
  }
  return toThaiMessage(err);
}

/**
 * ผู้ช่วย AI ซื้อของ (PORT-V3-PLAN §3.9 / §8 ข้อ 8): ถามหาสินค้า/ร้านค้า ผ่าน Edge `ai-chat`.
 * - ปิดอยู่ (`ai_chat_enabled=false` หรือ AI_DISABLED) → แสดงข้อความและไม่ให้พิมพ์
 * - การ์ดสินค้าจากคำตอบ กดเพื่อดูรายละเอียดสินค้า
 * - ประวัติห้องแชท: เปิดดู / ลบ / เริ่มห้องใหม่
 * - โควตา: รายวัน (แสดงเวลารีเซ็ต) และรายนาที (นับถอยหลัง)
 */
export default function AiChatScreen() {
  const router = useRouter();
  const { ready } = useRequireAuth();

  // null = still checking; unknown settings (request failed) = let the server decide.
  const [aiEnabled, setAiEnabled] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isLoadingSession, setIsLoadingSession] = useState(false);
  const [usage, setUsage] = useState<AiChatUsage | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [limit, setLimit] = useState<RateLimitState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [sessions, setSessions] = useState<AiSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [showSessions, setShowSessions] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const sessionIdRef = useRef<string | null>(null);
  const sendingRef = useRef(false);
  const scrollRef = useRef<ScrollView>(null);

  const applySession = (id: string | null) => {
    sessionIdRef.current = id;
    setSessionId(id);
  };

  const isLimited = limit !== null && limit.until > now;
  const secondsLeft = limit ? Math.max(0, Math.ceil((limit.until - now) / 1000)) : 0;
  const isBusy = isSending || isLoadingSession;
  const canType = !isBusy && !isLimited && aiEnabled === true;

  useEffect(() => {
    let active = true;
    getPublicSettings()
      .then((s) => {
        if (active) setAiEnabled(s ? !!s.ai_chat_enabled : true);
      })
      .catch(() => {
        if (active) setAiEnabled(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Ticks once per second while a rate limit is active; clears itself when it expires.
  useEffect(() => {
    if (!limit) return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= limit.until) {
        setLimit(null);
        clearInterval(timer);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [limit]);

  const loadSessions = async () => {
    setSessionsLoading(true);
    try {
      setSessions(await listMyAiSessions());
    } catch (err) {
      setBannerError(aiErrorText(err));
    } finally {
      setSessionsLoading(false);
    }
  };

  useEffect(() => {
    if (ready) loadSessions();
  }, [ready]);

  const startNewChat = () => {
    if (sendingRef.current) return;
    applySession(null);
    setMessages([]);
    setBannerError(null);
    setShowSessions(false);
  };

  const openSession = async (id: string) => {
    if (sendingRef.current) return;
    setShowSessions(false);
    setBannerError(null);
    setIsLoadingSession(true);
    try {
      const detail = await getAiSessionMessages(id);
      applySession(id);
      setMessages(detail.messages.map((m) => ({ id: `h-${m.id}`, role: m.role, content: m.content })));
    } catch (err) {
      setBannerError(aiErrorText(err));
      if (err instanceof ApiError && err.code === 'NOT_FOUND') loadSessions();
    } finally {
      setIsLoadingSession(false);
    }
  };

  const confirmDelete = (session: AiSession) => {
    Alert.alert('ลบห้องแชท', 'ต้องการลบประวัติการสนทนานี้ใช่หรือไม่?', [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบ',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteMyAiSession(session.id);
            if (sessionIdRef.current === session.id) startNewChat();
            await loadSessions();
          } catch (err) {
            Alert.alert('ผิดพลาด', aiErrorText(err));
          }
        },
      },
    ]);
  };

  const handleSend = async () => {
    if (sendingRef.current || isLimited || aiEnabled !== true) return;
    const text = input.trim();
    if (!text || text.length > AI_MESSAGE_MAX_CHARS) return;

    setBannerError(null);
    const userMessage: ChatMessage = { id: `u-${Date.now()}`, role: 'user', content: text };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');

    sendingRef.current = true;
    setIsSending(true);
    try {
      const result = await sendAiChatMessage({ message: text, session_id: sessionIdRef.current });
      applySession(result.session_id);
      setUsage(result.usage);
      setLimit(null);
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', content: result.reply, products: result.products },
      ]);
      // Keep the history list in sync; a failure here must not affect the chat itself.
      listMyAiSessions().then(setSessions).catch(() => undefined);
    } catch (err) {
      // Failed request: drop the optimistic bubble and give the text back so it can be resent.
      setMessages((prev) => prev.filter((m) => m.id !== userMessage.id));
      setInput((current) => (current.trim() === '' ? text : current));

      if (err instanceof ApiError) {
        if (err.code === 'AI_DISABLED') setAiEnabled(false);
        if (err.code === 'NOT_FOUND') applySession(null); // room was deleted elsewhere
        if (err.code === 'RATE_LIMITED') {
          const resetRaw = err.extra?.reset_at;
          const parsed = typeof resetRaw === 'string' ? Date.parse(resetRaw) : NaN;
          // Daily quota errors carry `daily_limit` (and reset_at) in extra; per-minute errors carry neither.
          const dailyRaw = err.extra?.daily_limit;
          const dailyLimit = typeof dailyRaw === 'number' ? dailyRaw : null;
          const daily = dailyLimit !== null;
          if (dailyLimit !== null) setUsage({ messages_today: dailyLimit, daily_limit: dailyLimit });
          const until = Number.isFinite(parsed) ? parsed : Date.now() + MINUTE_LIMIT_FALLBACK_MS;
          setNow(Date.now());
          setLimit({ until, daily: daily && Number.isFinite(parsed) });
          setBannerError(null); // the limit banner explains it (and clears itself)
          return;
        }
      }
      setBannerError(aiErrorText(err));
    } finally {
      sendingRef.current = false;
      setIsSending(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  const usageLabel = usage ? `ใช้ไปแล้ว ${usage.messages_today}/${usage.daily_limit} ข้อความวันนี้` : null;
  const limitLabel = isLimited && limit
    ? limit.daily
      ? `ใช้งานครบโควตาวันนี้แล้ว ลองใหม่หลัง ${formatBkkHm(limit.until)} น.`
      : `ส่งข้อความถี่เกินไป รออีก ${secondsLeft} วินาที`
    : null;
  const bannerText = limitLabel ?? bannerError;

  const header = (
    <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
      <TouchableOpacity
        className="flex-row items-center"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
        accessibilityRole="button"
        accessibilityLabel="กลับ"
      >
        <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
      </TouchableOpacity>
      <View className="items-center flex-1 px-2">
        <Text className="text-base font-ibm-bold text-slate-800">ผู้ช่วย AI ซื้อของ</Text>
        {usageLabel && <Text className="text-[10px] font-ibm text-slate-400">{usageLabel}</Text>}
      </View>
      {aiEnabled === true ? (
        <View className="flex-row items-center" style={{ gap: 14 }}>
          <TouchableOpacity
            onPress={() => setShowSessions((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel="ประวัติการสนทนา"
            hitSlop={8}
          >
            <FontAwesome name="history" size={18} color={showSessions ? '#365c2c' : '#5b8c4d'} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={startNewChat}
            accessibilityRole="button"
            accessibilityLabel="เริ่มห้องแชทใหม่"
            hitSlop={8}
          >
            <FontAwesome name="plus" size={16} color="#5b8c4d" />
          </TouchableOpacity>
        </View>
      ) : (
        <View className="w-10" />
      )}
    </View>
  );

  if (!ready || aiEnabled === null) {
    return (
      <View className="flex-1 bg-[#f8f9fa]">
        {header}
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      </View>
    );
  }

  if (aiEnabled === false) {
    return (
      <View className="flex-1 bg-[#f8f9fa]">
        {header}
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="magic" size={32} color="#b1c2a3" />
          <Text className="text-sm font-ibm-bold text-slate-600 text-center mt-4">ผู้ช่วย AI ปิดใช้งานอยู่ในขณะนี้</Text>
          <Text className="text-xs font-ibm text-slate-400 text-center mt-1.5">
            กรุณาใช้ช่องทางแชทกับเจ้าหน้าที่หรือศูนย์ช่วยเหลือแทนครับ
          </Text>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1 bg-[#f8f9fa]">
      {header}

      {showSessions && (
        <View className="bg-white border-b border-slate-100 px-4 py-3">
          <Text className="text-xs font-ibm-bold text-slate-600 mb-2">ประวัติการสนทนา</Text>
          {sessionsLoading ? (
            <ActivityIndicator size="small" color="#5b8c4d" />
          ) : sessions.length === 0 ? (
            <Text className="text-xs font-ibm text-slate-400 py-2">ยังไม่มีประวัติการสนทนา</Text>
          ) : (
            <ScrollView style={{ maxHeight: 240 }}>
              {sessions.map((s) => (
                <View
                  key={s.id}
                  className={`flex-row items-center py-2.5 border-b border-slate-100 ${s.id === sessionId ? 'bg-[#f1f5f2]' : ''}`}
                >
                  <TouchableOpacity
                    className="flex-1 pr-2"
                    onPress={() => openSession(s.id)}
                    disabled={isBusy}
                    accessibilityRole="button"
                    accessibilityLabel={`เปิดห้องแชท ${s.title ?? 'ไม่มีชื่อ'}`}
                  >
                    <Text className="text-xs font-ibm-bold text-slate-700" numberOfLines={1}>
                      {s.title?.trim() || 'ห้องแชท'}
                    </Text>
                    <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">
                      {formatBkkShort(s.last_message_at ?? s.created_at)}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => confirmDelete(s)}
                    disabled={isBusy}
                    accessibilityRole="button"
                    accessibilityLabel="ลบห้องแชทนี้"
                    hitSlop={8}
                    className="px-2"
                  >
                    <FontAwesome name="trash-o" size={15} color="#ef4444" />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      )}

      {isLoadingSession ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          className="flex-1 px-4 pt-4"
          contentContainerStyle={{ paddingBottom: 20 }}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
        >
          {messages.length === 0 && (
            <View className="items-center mt-8 px-4">
              <FontAwesome name="magic" size={28} color="#5b8c4d" />
              <Text className="text-xs font-ibm-bold text-slate-500 text-center mt-3">
                ถามหาสินค้า ร้านค้า หรือคำแนะนำในการซื้อของได้เลยครับ เช่น &quot;มีผักออร์แกนิกไหม&quot;
              </Text>
            </View>
          )}

          {messages.map((msg) => (
            <View key={msg.id} className={`mb-4 flex-row ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <View
                className={`max-w-[85%] rounded-xl px-4 py-2.5 ${
                  msg.role === 'user' ? 'bg-[#6b9649] rounded-tr-none' : 'bg-white border border-slate-100 rounded-tl-none'
                }`}
              >
                <Text selectable className={`text-sm font-ibm leading-5 ${msg.role === 'user' ? 'text-white' : 'text-slate-800'}`}>
                  {msg.content}
                </Text>

                {!!msg.products?.length && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 10 }}>
                    {msg.products.map((product) => (
                      <TouchableOpacity
                        key={product.product_id}
                        style={{ width: 120 }}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel={`ดูสินค้า ${product.name}`}
                        onPress={() =>
                          openProductDetail(router, {
                            id: product.product_id,
                            name: product.name,
                            price: product.sale_price ?? product.price,
                            image_url: product.image_url,
                            shop_name: product.shop_name,
                          })
                        }
                      >
                        {product.image_url ? (
                          <Image
                            source={{ uri: product.image_url }}
                            accessibilityLabel={product.name}
                            style={{ width: 120, height: 96, borderRadius: 8 }}
                            resizeMode="cover"
                            className="bg-slate-100"
                          />
                        ) : (
                          <View style={{ width: 120, height: 96, borderRadius: 8 }} className="bg-slate-100 items-center justify-center">
                            <FontAwesome name="image" size={18} color="#b1c2a3" />
                          </View>
                        )}
                        <Text className="font-ibm-bold text-slate-800 text-[10px] mt-1" numberOfLines={2}>
                          {product.name}
                        </Text>
                        <Text className="font-ibm-bold text-[#5b8c4d] text-xs mt-0.5">
                          ฿{Number(product.sale_price ?? product.price).toLocaleString()}
                        </Text>
                        <Text className="font-ibm text-slate-400 text-[9px] mt-0.5">
                          {product.stock > 0 ? `คงเหลือ ${product.stock}` : 'สินค้าหมด'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}
              </View>
            </View>
          ))}

          {isSending && (
            <View className="flex-row justify-start mb-4">
              <View className="bg-white border border-slate-100 rounded-xl rounded-tl-none px-4 py-3">
                <ActivityIndicator size="small" color="#5b8c4d" />
              </View>
            </View>
          )}
        </ScrollView>
      )}

      {!!bannerText && (
        <View className="bg-red-50 border-t border-red-200 px-4 py-2.5 flex-row items-center" accessibilityLiveRegion="polite">
          <FontAwesome name="exclamation-circle" size={14} color="#dc2626" />
          <Text className="text-xs font-ibm-bold text-red-600 ml-2 flex-1">{bannerText}</Text>
        </View>
      )}

      <View className="bg-white p-4 border-t border-slate-100 flex-row items-center pb-8">
        <View className="flex-1 bg-[#f5f6f4] rounded-xl px-4 py-2 border border-slate-200 flex-row items-center">
          <TextInput
            className="flex-1 text-slate-800 font-ibm-bold text-sm max-h-20 p-0 m-0"
            placeholder={isLimited ? 'รอสักครู่ก่อนส่งข้อความถัดไป' : 'ถามเกี่ยวกับสินค้าหรือร้านค้า...'}
            placeholderTextColor="#a0aec0"
            multiline
            value={input}
            onChangeText={setInput}
            maxLength={AI_MESSAGE_MAX_CHARS}
            editable={canType}
            accessibilityLabel="ข้อความถึงผู้ช่วย AI"
          />
        </View>

        <TouchableOpacity
          className={`w-10 h-10 items-center justify-center rounded-full ml-2 ${
            input.trim() && canType ? 'bg-[#6b9649]' : 'bg-slate-200'
          }`}
          onPress={handleSend}
          disabled={!input.trim() || !canType}
          accessibilityRole="button"
          accessibilityLabel="ส่งข้อความ"
        >
          {isSending ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <FontAwesome name="paper-plane" size={16} color={input.trim() && canType ? '#ffffff' : '#a0aec0'} />
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}
