import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { sendAiChatMessage } from '../../../lib/api/ai';
import { ApiError } from '../../../lib/api/core';
import { toThaiMessage } from '../../../lib/errors';
import { openProductDetail } from '../../../lib/navigation';
import { getPublicSettings } from '../../../lib/settings';
import type { AiChatProductCard } from '../../../types/api';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  products?: AiChatProductCard[];
}

const MAX_MESSAGE_LENGTH = 1000;

/**
 * F.2 `ai-chat/index.tsx` — customer-facing AI shopping assistant, calling the `ai-chat` Edge
 * Function (E.8). Requires an elevated session (redirects to `/login` otherwise); shows a
 * disabled notice when `system_settings.ai_chat_enabled = false`; renders returned product
 * cards and the daily usage/limit counter; handles rate-limit / "AI ปิดใช้งาน" errors inline.
 */
export default function AiChatScreen() {
  const router = useRouter();
  const { status } = useAuth();

  const [checkingSettings, setCheckingSettings] = useState(true);
  const [aiChatEnabled, setAiChatEnabled] = useState(true);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [usage, setUsage] = useState<{ messages_today: number; daily_limit: number } | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  // MUST-FIX #2: `ai-chat`'s 429 `RATE_LIMITED` attaches `{reset_at}` in `error.extra` (E.8) —
  // drive a live countdown from it instead of just showing the generic Thai message once.
  const [rateLimitResetAt, setRateLimitResetAt] = useState<Date | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const sessionIdRef = useRef<string | undefined>(undefined);
  const sendingRef = useRef(false);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (!rateLimitResetAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [rateLimitResetAt]);

  const rateLimitSecondsLeft = rateLimitResetAt
    ? Math.max(0, Math.ceil((rateLimitResetAt.getTime() - now) / 1000))
    : 0;
  const isRateLimited = rateLimitResetAt !== null && rateLimitSecondsLeft > 0;

  useEffect(() => {
    if (status === 'signedOut') {
      router.replace('/login');
    }
  }, [status, router]);

  useEffect(() => {
    getPublicSettings()
      .then((settings) => setAiChatEnabled(!!settings?.ai_chat_enabled))
      .catch(() => setAiChatEnabled(true)) // unknown ⇒ let the server be the source of truth
      .finally(() => setCheckingSettings(false));
  }, []);

  const handleSend = useCallback(async () => {
    if (sendingRef.current || isRateLimited) return;
    const text = input.trim();
    if (!text || text.length > MAX_MESSAGE_LENGTH) return;

    setBannerError(null);
    const userMessage: ChatMessage = { id: `u-${Date.now()}`, role: 'user', content: text };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');

    sendingRef.current = true;
    setIsSending(true);
    try {
      const result = await sendAiChatMessage({ session_id: sessionIdRef.current, message: text });
      sessionIdRef.current = result.session_id;
      setUsage(result.usage);
      setRateLimitResetAt(null);
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', content: result.reply, products: result.products },
      ]);
    } catch (err) {
      // Failed request: drop the optimistic user bubble and give the text back so it can be resent.
      setMessages((prev) => prev.filter((m) => m.id !== userMessage.id));
      setInput((current) => (current.trim() === '' ? text : current));
      if (err instanceof ApiError) {
        if (err.code === 'AI_DISABLED' || err.code === 'AI_NOT_CONFIGURED') {
          setAiChatEnabled(false);
        }
        if (err.code === 'RATE_LIMITED') {
          const resetAtRaw = err.extra?.reset_at;
          const parsed = typeof resetAtRaw === 'string' ? new Date(resetAtRaw) : null;
          setRateLimitResetAt(parsed && !Number.isNaN(parsed.getTime()) ? parsed : null);
        }
      }
      setBannerError(toThaiMessage(err));
    } finally {
      sendingRef.current = false;
      setIsSending(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [input, isRateLimited]);

  const usageLabel = usage ? `ใช้ไปแล้ว ${usage.messages_today}/${usage.daily_limit} ข้อความวันนี้` : null;
  const rateLimitLabel = isRateLimited
    ? `ใช้งานครบโควต้าแล้ว กรุณารออีก ${rateLimitSecondsLeft} วินาที`
    : null;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity
          className="flex-row items-center"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
        >
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="items-center">
          <Text className="text-base font-ibm-bold text-slate-800">ผู้ช่วย AI ซื้อของ</Text>
          {usageLabel && <Text className="text-[10px] font-ibm text-slate-400">{usageLabel}</Text>}
        </View>
        <View className="w-10" />
      </View>

      {checkingSettings || status === 'loading' ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : !aiChatEnabled ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="magic" size={32} color="#b1c2a3" />
          <Text className="text-sm font-ibm-bold text-slate-600 text-center mt-4">
            ผู้ช่วย AI ปิดใช้งานอยู่ในขณะนี้
          </Text>
          <Text className="text-xs font-ibm text-slate-400 text-center mt-1.5">
            กรุณาใช้ช่องทางแชทกับเจ้าหน้าที่หรือศูนย์ช่วยเหลือแทนครับ
          </Text>
        </View>
      ) : (
        <>
          <ScrollView
            ref={scrollRef}
            className="flex-1 px-4 pt-4"
            contentContainerStyle={{ paddingBottom: 20 }}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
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
                  <Text className={`text-sm font-ibm leading-5 ${msg.role === 'user' ? 'text-white' : 'text-slate-800'}`}>
                    {msg.content}
                  </Text>

                  {!!msg.products?.length && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 8, paddingTop: 10 }}
                    >
                      {msg.products.map((product) => (
                        <TouchableOpacity
                          key={product.product_id}
                          style={{ width: 110 }}
                          activeOpacity={0.85}
                          onPress={() =>
                            openProductDetail(router, {
                              id: product.product_id,
                              name: product.name,
                              price: product.sale_price ?? product.price,
                              image_url: product.image_url,
                            })
                          }
                        >
                          {product.image_url ? (
                            <Image
                              source={{ uri: product.image_url }}
                              style={{ width: 110, height: 90, borderRadius: 8 }}
                              resizeMode="cover"
                              className="bg-slate-100"
                            />
                          ) : (
                            <View
                              style={{ width: 110, height: 90, borderRadius: 8 }}
                              className="bg-slate-100 items-center justify-center"
                            >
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

          {(bannerError || rateLimitLabel) && (
            <View className="bg-red-50 border-t border-red-200 px-4 py-2.5 flex-row items-center">
              <FontAwesome name="exclamation-circle" size={14} color="#dc2626" />
              <Text className="text-xs font-ibm-bold text-red-600 ml-2 flex-1">
                {rateLimitLabel ?? bannerError}
              </Text>
            </View>
          )}

          <View className="bg-white p-4 border-t border-slate-100 flex-row items-center pb-8">
            <View className="flex-1 bg-[#f5f6f4] rounded-xl px-4 py-2 border border-slate-200 flex-row items-center">
              <TextInput
                className="flex-1 text-slate-800 font-ibm-bold text-sm max-h-20 p-0 m-0"
                placeholder="ถามเกี่ยวกับสินค้าหรือร้านค้า..."
                placeholderTextColor="#a0aec0"
                multiline
                value={input}
                onChangeText={setInput}
                maxLength={MAX_MESSAGE_LENGTH}
                editable={!isSending && !isRateLimited}
              />
            </View>

            <TouchableOpacity
              className={`w-10 h-10 items-center justify-center rounded-full ml-2 ${
                input.trim() && !isSending && !isRateLimited ? 'bg-[#6b9649]' : 'bg-slate-200'
              }`}
              onPress={handleSend}
              disabled={!input.trim() || isSending || isRateLimited}
            >
              <FontAwesome
                name="paper-plane"
                size={16}
                color={input.trim() && !isSending && !isRateLimited ? '#ffffff' : '#a0aec0'}
              />
            </TouchableOpacity>
          </View>
        </>
      )}
    </KeyboardAvoidingView>
  );
}
