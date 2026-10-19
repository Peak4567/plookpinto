import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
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
import BottomNavigation from '../../../components/BottomNavigation';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { supabase } from '../../../lib/supabase';
import { productStore } from '../../../lib/store/productsStore';

interface ChatMessage {
  id: string;
  sender: 'user' | 'ai' | 'admin';
  text: string;
  timestamp: string;
  isQuickAction?: boolean;
}

const QUICK_QUESTIONS = [
  'ร้านปลูกปิ่นโตมีอะไรแนะนำบ้าง?',
  'สินค้าของร้านเกษตรวัยเยามีอะไรเด่น?',
  'ผักสลัด 5 สี ตัดรอบส่งวันไหน?',
  'มีโค้ดส่วนลดหรือส่งฟรีไหม?',
  '👨‍💼 ติดต่อเจ้าหน้าที่แอดมิน',
];

export default function SmartChatScreen() {
  const router = useRouter();
  const { profile } = useRequireAuth();
  const params = useLocalSearchParams<{ shop_name?: string }>();

  const [mode, setMode] = useState<'ai' | 'admin'>('ai');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: '1',
      sender: 'ai',
      text: `สวัสดีครับคุณ ${[profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || profile?.username || 'ลูกค้า'} 🌱 ผมคือ "น้องปิ่นโต" AI ผู้ช่วยอัจฉริยะประจำ PlookPinto ยินดีตอบคำถามเกี่ยวกับสินค้า การสั่งซื้อ และร้านค้าต่างๆ ครับ`,
      timestamp: 'เมื่อสักครู่',
    },
    {
      id: '2',
      sender: 'ai',
      text: 'หากต้องการสอบถามเรื่องใด สามารถพิมพ์คุยกับผม หรือกดปุ่ม "ติดต่อแอดมินคนจริง" ได้ตลอด 24 ชม. ครับ!',
      timestamp: 'เมื่อสักครู่',
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const scrollViewRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (params.shop_name) {
      const shopName = decodeURIComponent(params.shop_name);
      setMessages((prev) => [
        ...prev,
        {
          id: String(Date.now()),
          sender: 'ai',
          text: `คุณกำลังสอบถามสินค้าจาก "${shopName}" น้องปิ่นโตพร้อมให้ข้อมูลสินค้าและสต็อกของร้านนี้ครับ สอบถามได้เลยครับ!`,
          timestamp: 'เมื่อสักครู่',
        },
      ]);
    }
  }, [params.shop_name]);

  const scrollToBottom = () => {
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  const handleSend = async (customText?: string) => {
    const textToSend = (customText || inputText).trim();
    if (!textToSend) return;

    const userMsg: ChatMessage = {
      id: String(Date.now()),
      sender: 'user',
      text: textToSend,
      timestamp: new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!customText) setInputText('');
    scrollToBottom();

    // ตรวจสอบเงื่อนไขการเรียกหาแอดมินคนจริง
    const lower = textToSend.toLowerCase();
    const isAskingForAdmin =
      lower.includes('แอดมิน') ||
      lower.includes('admin') ||
      lower.includes('คนจริง') ||
      lower.includes('เจ้าหน้าที่') ||
      lower.includes('ติดต่อ');

    if (isAskingForAdmin || mode === 'admin') {
      setMode('admin');
      setIsTyping(true);

      // บันทึกข้อความลง Supabase ให้แอดมินเห็นหลังบ้าน
      try {
        if (profile?.id) {
          await supabase.from('messages').insert({
            user_id: profile.id,
            sender_type: 'user',
            message: textToSend,
          });
        }
      } catch (err) {
        console.warn('Supabase sync warning:', err);
      }

      setTimeout(() => {
        setIsTyping(false);
        const adminTransferMsg: ChatMessage = {
          id: String(Date.now() + 1),
          sender: 'admin',
          text: '👨‍💼 [เจ้าหน้าที่แอดมินได้รับเรื่องแล้ว]: สวัสดีครับ ทางทีมงานแอดมินหลังบ้านได้รับข้อความของคุณเรียบร้อยแล้ว กำลังตรวจสอบข้อมูลให้สักครู่นะครับ...',
          timestamp: new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }),
        };
        setMessages((prev) => [...prev, adminTransferMsg]);
        scrollToBottom();
      }, 1200);

      return;
    }

    // โหมด AI ผู้ช่วยตอบอัตโนมัติอย่างชาญฉลาด
    setIsTyping(true);
    setTimeout(() => {
      setIsTyping(false);
      let reply = '';

      if (lower.includes('ร้านปลูกปิ่นโต') || lower.includes('ปิ่นโต')) {
        reply = '🌱 "ร้านปลูกปิ่นโต (Official Store)" เป็นร้านทางการของแอป มีสินค้าไฮไลต์คือ "ชุดปิ่นโตผักสลัด 5 สี ออร์แกนิก" (249.-), "ข้าวกล้องก้องฟ้า" (280.-) และ "ไข่ไก่เคจฟรี 30 ฟอง" (165.-) จัดส่งสดใหม่ทุกวันครับ!';
      } else if (lower.includes('เกษตรวัยเยา')) {
        reply = '🍈 "ร้านเกษตรวัยเยา" เป็นร้านของกลุ่ม Smart Farmer คนรุ่นใหม่ มี "เมลอนญี่ปุ่นคิโมจิหวานฉ่ำ" (290.-) และ "มะเขือเทศเชอร์รี่สีทอง Sweet Gold" (120.-) การันตีความหวานกรอบ ปลอดสาร 100% ครับ!';
      } else if (lower.includes('ส่งฟรี') || lower.includes('โค้ด') || lower.includes('ส่วนลด')) {
        reply = '🚚 วันนี้มีโปรโมชั่นพิเศษ! โค้ดส่งฟรีไม่มีขั้นต่ำสำหรับสินค้าในร้านปลูกปิ่นโต และลด 20% สำหรับร้านเกษตรวัยเยา คุณสามารถกดรับโค้ดได้ที่เมนู "โค้ดส่งฟรี" ในหน้าแรกได้เลยครับ';
      } else if (lower.includes('สั่งซื้อ') || lower.includes('ซื้อยังไง')) {
        reply = '🛒 คุณสามารถแตะที่สินค้าที่สนใจ แล้วกดปุ่ม "ซื้อสินค้าเลย" เพื่อไปหน้าชำระเงินทันที หรือกด "เพิ่มไปยังรถเข็น" เพื่อรวมสินค้าหลายรายการมาชำระพร้อมกันได้เลยครับ';
      } else {
        reply = `น้องปิ่นโตขอแนะนำ: ตอนนี้ผลผลิตผักสลัดและผลไม้กำลังสดใหม่มากครับ หากมีข้อสงสัยเชิงลึกหรือต้องการความช่วยเหลือเรื่องออเดอร์ สามารถกดปุ่ม "ติดต่อแอดมินคนจริง" ด้านล่างได้เลยนะครับ 😊`;
      }

      const aiReply: ChatMessage = {
        id: String(Date.now() + 2),
        sender: 'ai',
        text: reply,
        timestamp: new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, aiReply]);
      scrollToBottom();
    }, 900);
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: '#F5F5F5' }}
    >
      {/* Header Bar */}
      <View style={{
        backgroundColor: '#ffffff',
        paddingTop: 48,
        paddingBottom: 10,
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderBottomColor: '#f0f0f0',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 12 }}>
            <FontAwesome name="arrow-left" size={16} color="#333" />
          </TouchableOpacity>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 16, color: '#222', fontWeight: '500' }}>
                {mode === 'ai' ? '🤖 น้องปิ่นโต AI Assistant' : '👨‍💼 แอดมิน PlookPinto (คนจริง)'}
              </Text>
              <View style={{
                backgroundColor: mode === 'ai' ? '#E8F5E9' : '#FFF0ED',
                paddingHorizontal: 6,
                paddingVertical: 1,
                borderRadius: 4,
              }}>
                <Text style={{
                  color: mode === 'ai' ? '#2E7D32' : '#EE4D2D',
                  fontSize: 10,
                  fontWeight: '400',
                }}>
                  {mode === 'ai' ? 'AI อัจฉริยะ' : 'แอดมินหลังบ้าน'}
                </Text>
              </View>
            </View>
            <Text style={{ fontSize: 11, color: '#888', fontWeight: '300' }}>
              {mode === 'ai' ? 'ตอบทันทีตลอด 24 ชม.' : 'เจ้าหน้าที่กำลังดูแลคุณ'}
            </Text>
          </View>
        </View>

        {/* Toggle / Switch to Human Admin Button */}
        <TouchableOpacity
          onPress={() => {
            const nextMode = mode === 'ai' ? 'admin' : 'ai';
            setMode(nextMode);
            if (nextMode === 'admin') {
              handleSend('ขอติดต่อเจ้าหน้าที่แอดมินคนจริงครับ');
            } else {
              Alert.alert('สลับโหมด', 'สลับกลับมาใช้ผู้ช่วย AI เรียบร้อยแล้ว');
            }
          }}
          style={{
            backgroundColor: mode === 'ai' ? '#FFF0ED' : '#E8F5E9',
            borderWidth: 1,
            borderColor: mode === 'ai' ? '#EE4D2D' : '#2E7D32',
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 6,
          }}
        >
          <Text style={{
            fontSize: 11,
            color: mode === 'ai' ? '#EE4D2D' : '#2E7D32',
            fontWeight: '400',
          }}>
            {mode === 'ai' ? '💬 แอดมินคนจริง' : '🤖 ใช้ AI ตอบ'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Quick FAQ Chips */}
      <View style={{ backgroundColor: '#ffffff', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f5f5f5' }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, gap: 8 }}>
          {QUICK_QUESTIONS.map((q, idx) => (
            <TouchableOpacity
              key={idx}
              onPress={() => handleSend(q)}
              style={{
                backgroundColor: q.includes('แอดมิน') ? '#FFF0ED' : '#F5F5F5',
                borderWidth: 1,
                borderColor: q.includes('แอดมิน') ? '#EE4D2D' : '#E5E5E5',
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 14,
              }}
            >
              <Text style={{
                fontSize: 11.5,
                color: q.includes('แอดมิน') ? '#EE4D2D' : '#555',
                fontWeight: q.includes('แอดมิน') ? '500' : '300',
              }}>
                {q}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Messages ScrollView */}
      <ScrollView
        ref={scrollViewRef}
        style={{ flex: 1, padding: 14 }}
        contentContainerStyle={{ paddingBottom: 20 }}
        showsVerticalScrollIndicator={false}
      >
        {messages.map((m) => {
          const isUser = m.sender === 'user';
          const isAdmin = m.sender === 'admin';
          return (
            <View
              key={m.id}
              style={{
                flexDirection: isUser ? 'row-reverse' : 'row',
                marginBottom: 12,
                alignItems: 'flex-start',
                gap: 8,
              }}
            >
              {!isUser && (
                <View style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: isAdmin ? '#EE4D2D' : '#2E7D32',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <FontAwesome name={isAdmin ? 'user-secret' : 'android'} size={16} color="#fff" />
                </View>
              )}

              <View style={{ maxWidth: '78%' }}>
                <View style={{
                  backgroundColor: isUser ? '#EE4D2D' : isAdmin ? '#FFF8E1' : '#ffffff',
                  borderWidth: isUser ? 0 : 1,
                  borderColor: isAdmin ? '#FFE082' : '#EAEAEA',
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  borderRadius: 14,
                  borderTopRightRadius: isUser ? 2 : 14,
                  borderTopLeftRadius: !isUser ? 2 : 14,
                }}>
                  <Text style={{
                    fontSize: 13.5,
                    color: isUser ? '#ffffff' : '#222222',
                    lineHeight: 20,
                    fontWeight: '300',
                  }}>
                    {m.text}
                  </Text>
                </View>
                <Text style={{
                  fontSize: 10,
                  color: '#999',
                  marginTop: 3,
                  alignSelf: isUser ? 'flex-end' : 'flex-start',
                  fontWeight: '300',
                }}>
                  {m.timestamp}
                </Text>
              </View>
            </View>
          );
        })}

        {isTyping && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 }}>
            <ActivityIndicator size="small" color="#2E7D32" />
            <Text style={{ fontSize: 12, color: '#888', fontWeight: '300' }}>
              {mode === 'ai' ? 'น้องปิ่นโตกำลังคิดคำตอบ...' : 'แอดมินกำลังพิมพ์ข้อความ...'}
            </Text>
          </View>
        )}
      </ScrollView>

      {/* Input Action Bar */}
      <View style={{
        backgroundColor: '#ffffff',
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: Platform.OS === 'ios' ? 24 : 12,
        borderTopWidth: 1,
        borderTopColor: '#f0f0f0',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
      }}>
        <TextInput
          value={inputText}
          onChangeText={setInputText}
          placeholder={mode === 'ai' ? 'ถามน้องปิ่นโต AI ได้ทุกเรื่อง...' : 'พิมพ์ข้อความถึงเจ้าหน้าที่แอดมิน...'}
          placeholderTextColor="#999"
          style={{
            flex: 1,
            backgroundColor: '#F5F5F5',
            borderRadius: 20,
            paddingHorizontal: 14,
            paddingVertical: 8,
            fontSize: 13,
            color: '#222',
            fontWeight: '300',
          }}
          onSubmitEditing={() => handleSend()}
        />

        <TouchableOpacity
          onPress={() => handleSend()}
          disabled={!inputText.trim()}
          style={{
            width: 38,
            height: 38,
            borderRadius: 19,
            backgroundColor: inputText.trim() ? '#EE4D2D' : '#ddd',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <FontAwesome name="send" size={14} color="#fff" />
        </TouchableOpacity>
      </View>

      <BottomNavigation />
    </KeyboardAvoidingView>
  );
}
