import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

const API_BASE_URL = 'http://10.0.2.2:8000/api';

type TicketStatus = 'open' | 'in_progress' | 'resolved';
type TicketType = 'payment' | 'shipping' | 'product' | 'shop' | 'account' | 'other';

interface Ticket {
  id: string;
  ticket_no: string;
  type: TicketType;
  subject: string;
  message: string;
  reporter_name: string;
  reporter_email: string;
  status: TicketStatus;
  created_at: string;
  admin_note?: string;
}

const TYPE_LABELS: Record<TicketType, string> = {
  payment: 'การชำระเงิน', shipping: 'การจัดส่ง', product: 'สินค้า',
  shop: 'ร้านค้า', account: 'บัญชีผู้ใช้', other: 'อื่นๆ',
};
const TYPE_ICONS: Record<TicketType, string> = {
  payment: 'credit-card', shipping: 'truck', product: 'cube',
  shop: 'building', account: 'user', other: 'ellipsis-h',
};
const TYPE_COLORS: Record<TicketType, string> = {
  payment: '#3b82f6', shipping: '#8b5cf6', product: '#f59e0b',
  shop: '#10b981', account: '#ec4899', other: '#94a3b8',
};
const STATUS_MAP: Record<TicketStatus, { label: string; color: string; bg: string; icon: string }> = {
  open:        { label: 'เปิดอยู่',         color: '#ef4444', bg: '#fef2f2', icon: 'exclamation-circle' },
  in_progress: { label: 'กำลังดำเนินการ',  color: '#d97706', bg: '#fffbeb', icon: 'clock-o' },
  resolved:    { label: 'แก้ไขแล้ว',        color: '#059669', bg: '#ecfdf5', icon: 'check-circle' },
};

const MOCK_TICKETS: Ticket[] = [
  { id: '1', ticket_no: 'TK-0001', type: 'payment', subject: 'โอนเงินแล้วแต่ระบบไม่รับ', message: 'ฉันโอนเงินผ่าน PromptPay เมื่อวาน แต่ระบบยังแสดงว่ายังไม่ชำระ', reporter_name: 'สมใจ รักดี', reporter_email: 'somjai@email.com', status: 'open', created_at: '25 มิ.ย. 14:30' },
  { id: '2', ticket_no: 'TK-0002', type: 'shipping', subject: 'สินค้าไม่มาถึงนานเกิน 10 วัน', message: 'สั่งสินค้าไปนานมากแล้วแต่ยังไม่ได้รับ ร้านค้าก็ไม่ตอบ', reporter_name: 'วิชัย สุขสบาย', reporter_email: 'wichai@email.com', status: 'in_progress', created_at: '24 มิ.ย. 09:15', admin_note: 'ติดต่อร้านค้าเรียบร้อย กำลังติดตามพัสดุ' },
  { id: '3', ticket_no: 'TK-0003', type: 'product', subject: 'สินค้าผิดรุ่น ไม่ตรงตามที่สั่ง', message: 'ได้รับสินค้าสีแดง แต่ฉันสั่งสีน้ำเงิน อยากขอเปลี่ยนหรือคืนเงิน', reporter_name: 'นงนุช เก่งมาก', reporter_email: 'nongnuch@email.com', status: 'open', created_at: '23 มิ.ย. 16:45' },
  { id: '4', ticket_no: 'TK-0004', type: 'shop', subject: 'ร้านค้าส่งสินค้าปลอม', message: 'สินค้าที่ได้รับไม่ใช่ของแท้ตามที่โฆษณา มีหลักฐานภาพถ่าย', reporter_name: 'อรทัย มีปัญหา', reporter_email: 'orathai@email.com', status: 'open', created_at: '22 มิ.ย. 11:20' },
  { id: '5', ticket_no: 'TK-0005', type: 'account', subject: 'ลืมรหัสผ่านเข้าไม่ได้', message: 'ลองรีเซ็ตผ่านอีเมลแล้วแต่ไม่ได้รับอีเมล', reporter_name: 'ประเสริฐ ดีใจ', reporter_email: 'prasert@email.com', status: 'resolved', created_at: '20 มิ.ย. 08:00', admin_note: 'ส่ง reset link ใหม่ให้แล้ว ปัญหาแก้ไขได้แล้ว' },
];

type TabKey = 'all' | TicketStatus;
const TABS: { key: TabKey; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'open', label: 'เปิดอยู่' },
  { key: 'in_progress', label: 'ดำเนินการ' },
  { key: 'resolved', label: 'แก้ไขแล้ว' },
];

export default function AdminTicketsScreen() {
  const router = useRouter();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [filtered, setFiltered] = useState<Ticket[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>('open');
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [adminNote, setAdminNote] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/admin/tickets`);
        setTickets(res.ok ? await res.json() : MOCK_TICKETS);
      } catch {
        setTickets(MOCK_TICKETS);
      } finally {
        setIsFetching(false);
      }
    })();
  }, []);

  useEffect(() => {
    setFiltered(activeTab === 'all' ? tickets : tickets.filter((t) => t.status === activeTab));
  }, [tickets, activeTab]);

  const openTicket = (ticket: Ticket) => {
    setSelectedTicket(ticket);
    setAdminNote(ticket.admin_note ?? '');
  };

  const handleUpdateStatus = async (newStatus: TicketStatus) => {
    if (!selectedTicket) return;
    setIsLoading(true);
    try {
      await fetch(`${API_BASE_URL}/admin/tickets/${selectedTicket.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus, admin_note: adminNote }),
      });
      setTickets((prev) =>
        prev.map((t) => (t.id === selectedTicket.id ? { ...t, status: newStatus, admin_note: adminNote } : t))
      );
      setSelectedTicket((prev) => (prev ? { ...prev, status: newStatus, admin_note: adminNote } : null));
      Alert.alert('สำเร็จ', 'อัปเดตสถานะและการบันทึกเรียบร้อยแล้ว');
    } catch {
      Alert.alert('ข้อผิดพลาด', 'ไม่สามารถอัปเดตข้อมูลได้ในขณะนี้');
    } finally {
      setIsLoading(false);
    }
  };

  const openCount = tickets.filter((t) => t.status === 'open').length;

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center">
        <ActivityIndicator size="large" color="#fbbf24" />
        <Text className="font-ibm text-xs text-slate-400 mt-4 tracking-wide">กำลังดึงข้อมูลรายงานปัญหา...</Text>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#f8fafc]">
      <View className="bg-slate-900 px-4 pt-14 pb-5 shadow-md flex-row items-center justify-between z-10">
        <TouchableOpacity
          onPress={() => router.back()}
          className="flex-row items-center bg-slate-800 rounded-xl px-3 py-2"
        >
          <FontAwesome name="chevron-left" size={14} color="#fbbf24" />
          <Text className="font-ibm-bold text-xs text-slate-200 ml-2">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="headphones" size={18} color="#fbbf24" />
          <Text className="font-ibm-bold text-lg text-white ml-2 tracking-wide">ศูนย์ช่วยเหลือ</Text>
        </View>
        {openCount > 0 ? (
          <View className="bg-red-500 rounded-lg px-2.5 py-1 items-center justify-center">
            <Text className="font-ibm-bold text-[10px] text-white">รอแก้ {openCount}</Text>
          </View>
        ) : (
          <View style={{ width: 60 }} />
        )}
      </View>

      <View className="flex-row px-4 pt-5 pb-2" style={{ gap: 10 }}>
        {(['open', 'in_progress', 'resolved'] as TicketStatus[]).map((s) => {
          const st = STATUS_MAP[s];
          return (
            <View key={s} className="flex-1 bg-white rounded-2xl border border-slate-100 p-3 items-center shadow-sm">
              <View className="w-8 h-8 rounded-full items-center justify-center mb-1" style={{ backgroundColor: st.bg }}>
                <FontAwesome name={st.icon as any} size={14} color={st.color} />
              </View>
              <Text className="font-ibm-bold text-lg text-slate-700">
                {tickets.filter((t) => t.status === s).length}
              </Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">{st.label}</Text>
            </View>
          );
        })}
      </View>

      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 12 }}
        >
          {TABS.map((tab) => (
            <TouchableOpacity
              key={tab.key}
              onPress={() => setActiveTab(tab.key)}
              style={{ marginRight: 10 }}
              className={`px-5 py-2 rounded-full border shadow-sm ${
                activeTab === tab.key ? 'bg-amber-400 border-amber-400' : 'bg-white border-slate-200'
              }`}
            >
              <Text className={`font-ibm-bold text-xs ${activeTab === tab.key ? 'text-slate-900' : 'text-slate-500'}`}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {filtered.length === 0 ? (
          <View className="items-center justify-center py-24">
            <View className="w-20 h-20 bg-slate-100 rounded-full items-center justify-center mb-4">
              <FontAwesome name="check-circle-o" size={32} color="#94a3b8" />
            </View>
            <Text className="font-ibm-bold text-base text-slate-600">ยอดเยี่ยม!</Text>
            <Text className="font-ibm text-xs text-slate-400 mt-1">ไม่มีรายงานปัญหาในหมวดหมู่นี้</Text>
          </View>
        ) : (
          filtered.map((ticket) => {
            const typeColor = TYPE_COLORS[ticket.type];
            const st = STATUS_MAP[ticket.status];
            return (
              <TouchableOpacity
                key={ticket.id}
                onPress={() => openTicket(ticket)}
                className="bg-white rounded-3xl border border-slate-100 mb-4 shadow-sm overflow-hidden"
                activeOpacity={0.7}
              >
                <View className="p-4 pt-5">
                  <View className="flex-row items-center justify-between mb-3">
                    <View
                      className="flex-row items-center"
                      style={{
                        backgroundColor: `${typeColor}15`,
                        borderRadius: 8,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                      }}
                    >
                      <FontAwesome name={TYPE_ICONS[ticket.type] as any} size={10} color={typeColor} />
                      <Text style={{ color: typeColor, fontSize: 10, fontFamily: 'IBMPlexSansThai-Bold', marginLeft: 6 }}>
                        {TYPE_LABELS[ticket.type]}
                      </Text>
                    </View>
                    <View
                      className="flex-row items-center border"
                      style={{
                        backgroundColor: st.bg,
                        borderColor: `${st.color}30`,
                        borderRadius: 99,
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                      }}
                    >
                      <FontAwesome name={st.icon as any} size={10} color={st.color} />
                      <Text style={{ color: st.color, fontSize: 10, fontFamily: 'IBMPlexSansThai-Bold', marginLeft: 6 }}>
                        {st.label}
                      </Text>
                    </View>
                  </View>

                  <Text className="font-ibm-bold text-base text-slate-800 mb-1.5" numberOfLines={1}>
                    {ticket.subject}
                  </Text>
                  <Text className="font-ibm text-xs text-slate-500 mb-4 leading-5" numberOfLines={2}>
                    {ticket.message}
                  </Text>

                  <View className="flex-row items-center justify-between pt-3 border-t border-slate-100">
                    <View className="flex-row items-center flex-1 pr-2">
                      <View className="w-6 h-6 bg-slate-100 rounded-full items-center justify-center mr-2">
                        <FontAwesome name="user" size={10} color="#94a3b8" />
                      </View>
                      <Text className="font-ibm text-[10px] text-slate-500" numberOfLines={1}>
                        {ticket.reporter_name}
                      </Text>
                    </View>
                    <Text className="font-ibm text-[10px] text-slate-400 bg-slate-50 px-2 py-1 rounded-md">
                      {ticket.created_at}
                    </Text>
                  </View>
                </View>

                {ticket.admin_note && (
                  <View className="bg-amber-50 px-4 py-2.5 border-t border-amber-100 flex-row items-center">
                    <FontAwesome name="pencil-square-o" size={12} color="#d97706" />
                    <Text className="font-ibm text-[10px] text-amber-700 ml-2 flex-1" numberOfLines={1}>
                      {ticket.admin_note}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      <Modal visible={!!selectedTicket} animationType="slide" transparent>
        <View className="flex-1 bg-slate-900/40 justify-end">
          <View className="bg-white rounded-t-[32px] overflow-hidden shadow-2xl" style={{ maxHeight: '90%' }}>
            {selectedTicket && (
              <>
                <View className="items-center pt-3 pb-1">
                  <View className="w-12 h-1.5 bg-slate-200 rounded-full" />
                </View>

                <View className="flex-row items-start justify-between px-6 pt-4 pb-5 border-b border-slate-100">
                  <View style={{ flex: 1, marginRight: 16 }}>
                    <View className="flex-row items-center mb-1">
                      <Text className="font-ibm-bold text-[10px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md">
                        {selectedTicket.ticket_no}
                      </Text>
                    </View>
                    <Text className="font-ibm-bold text-lg text-slate-800 leading-6 mt-1">
                      {selectedTicket.subject}
                    </Text>
                  </View>
                  <TouchableOpacity 
                    onPress={() => setSelectedTicket(null)}
                    className="w-8 h-8 bg-slate-100 rounded-full items-center justify-center"
                  >
                    <FontAwesome name="times" size={14} color="#64748b" />
                  </TouchableOpacity>
                </View>

                <ScrollView contentContainerStyle={{ padding: 24, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
                  <View className="bg-slate-50 rounded-2xl border border-slate-100 p-4 mb-6">
                    <View className="flex-row items-center mb-3 pb-3 border-b border-slate-200">
                      <View className="w-10 h-10 bg-white rounded-full items-center justify-center shadow-sm mr-3">
                        <FontAwesome name="user" size={16} color="#94a3b8" />
                      </View>
                      <View className="flex-1">
                        <Text className="font-ibm-bold text-sm text-slate-700">{selectedTicket.reporter_name}</Text>
                        <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">{selectedTicket.reporter_email}</Text>
                      </View>
                    </View>
                    <View className="flex-row items-center">
                      <FontAwesome name="clock-o" size={12} color="#94a3b8" />
                      <Text className="font-ibm text-xs text-slate-500 ml-2">แจ้งเมื่อ: {selectedTicket.created_at}</Text>
                    </View>
                  </View>

                  <Text className="font-ibm-bold text-sm text-slate-800 mb-2">รายละเอียดปัญหา</Text>
                  <View className="bg-white border border-slate-200 rounded-2xl p-4 mb-6 shadow-sm">
                    <Text className="font-ibm text-sm text-slate-600 leading-6">
                      {selectedTicket.message}
                    </Text>
                  </View>

                  <Text className="font-ibm-bold text-sm text-slate-800 mb-2">บันทึกช่วยจำ (Admin Note)</Text>
                  <TextInput
                    value={adminNote}
                    onChangeText={setAdminNote}
                    placeholder="พิมพ์โน้ตสำหรับการดำเนินงานนี้..."
                    placeholderTextColor="#cbd5e1"
                    multiline
                    className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-4 font-ibm text-sm text-slate-700 mb-6"
                    style={{ textAlignVertical: 'top', minHeight: 90 }}
                  />

                  <Text className="font-ibm-bold text-sm text-slate-800 mb-3">อัปเดตสถานะล่าสุด</Text>
                  <View className="flex-row mb-5" style={{ gap: 10 }}>
                    {selectedTicket.status !== 'in_progress' && (
                      <TouchableOpacity
                        onPress={() => handleUpdateStatus('in_progress')}
                        disabled={isLoading}
                        className="flex-1 flex-row items-center justify-center bg-amber-50 border border-amber-200 py-3.5 rounded-xl"
                      >
                        <FontAwesome name="wrench" size={14} color="#d97706" />
                        <Text className="font-ibm-bold text-xs text-amber-700 ml-2">กำลังดำเนินการ</Text>
                      </TouchableOpacity>
                    )}
                    {selectedTicket.status !== 'resolved' && (
                      <TouchableOpacity
                        onPress={() => handleUpdateStatus('resolved')}
                        disabled={isLoading}
                        className="flex-1 flex-row items-center justify-center bg-emerald-500 py-3.5 rounded-xl shadow-sm"
                      >
                        <FontAwesome name="check-circle" size={14} color="#ffffff" />
                        <Text className="font-ibm-bold text-xs text-white ml-2">ปัญหาถูกแก้ไขแล้ว</Text>
                      </TouchableOpacity>
                    )}
                    {selectedTicket.status !== 'open' && (
                      <TouchableOpacity
                        onPress={() => handleUpdateStatus('open')}
                        disabled={isLoading}
                        className="flex-1 flex-row items-center justify-center bg-white border border-slate-300 py-3.5 rounded-xl"
                      >
                        <FontAwesome name="undo" size={12} color="#64748b" />
                        <Text className="font-ibm-bold text-xs text-slate-600 ml-2">เปิดพิจารณาใหม่</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  <TouchableOpacity
                    onPress={() => handleUpdateStatus(selectedTicket.status)}
                    disabled={isLoading}
                    className="bg-slate-900 py-4 rounded-xl items-center shadow-md"
                  >
                    {isLoading ? (
                      <ActivityIndicator color="white" />
                    ) : (
                      <Text className="font-ibm-bold text-sm text-white tracking-wide">บันทึกข้อมูลอย่างเดียว</Text>
                    )}
                  </TouchableOpacity>
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}