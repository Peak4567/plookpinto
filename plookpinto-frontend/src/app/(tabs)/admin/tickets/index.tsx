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
import { formatDateTime } from '../../../../lib/format';
import { supabase } from '../../../../lib/supabase';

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
  const [loadError, setLoadError] = useState(false);

  const fetchTickets = React.useCallback(async () => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const { data, error } = await supabase
        .from('tickets')
        .select('id, ticket_no, type, subject, message, status, admin_note, created_at, users(username, first_name, last_name, email)')
        .order('created_at', { ascending: false });
      if (error || !Array.isArray(data)) {
        setTickets([]);
        setLoadError(true);
        return;
      }
      setTickets(
        data.map((t: any) => {
          const reporterName =
            [t.users?.first_name, t.users?.last_name].filter(Boolean).join(' ').trim() || t.users?.username || '-';
          return {
            id: t.id,
            ticket_no: t.ticket_no,
            type: t.type,
            subject: t.subject,
            message: t.message,
            reporter_name: reporterName,
            reporter_email: t.users?.email || '-',
            status: t.status,
            created_at: formatDateTime(t.created_at),
            admin_note: t.admin_note || undefined,
          };
        })
      );
    } catch {
      setTickets([]);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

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
      const noteToSave = adminNote.trim() || null;
      const { data, error } = await supabase
        .from('tickets')
        .update({ status: newStatus, admin_note: noteToSave })
        .eq('id', selectedTicket.id)
        .select('id');
      if (error || !data || data.length === 0) {
        Alert.alert('ข้อผิดพลาด', 'ไม่สำเร็จ — อาจไม่มีสิทธิ์หรือข้อมูลถูกลบไปแล้ว');
        return;
      }
      setTickets((prev) =>
        prev.map((t) => (t.id === selectedTicket.id ? { ...t, status: newStatus, admin_note: noteToSave ?? undefined } : t))
      );
      setSelectedTicket((prev) => (prev ? { ...prev, status: newStatus, admin_note: noteToSave ?? undefined } : null));
      setAdminNote(noteToSave ?? '');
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

  if (loadError) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center px-8">
        <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
        <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดรายงานปัญหาไม่สำเร็จ</Text>
        <TouchableOpacity onPress={fetchTickets} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
          <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#f8fafc]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="headphones" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-lg text-slate-800 ml-2 tracking-wide">ศูนย์ช่วยเหลือ</Text>
        </View>
        {openCount > 0 ? (
          <View className="bg-red-500 rounded-xl px-2.5 py-1 items-center justify-center">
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
            <View key={s} className="flex-1 bg-white rounded-xl border border-slate-200 p-3 items-center">
              <View className="mb-1">
                <FontAwesome name={st.icon as any} size={18} color={st.color} />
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
              className={`px-5 py-2 rounded-full border ${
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
            <View className="mb-4">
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
                className="bg-white rounded-xl border border-slate-200 mb-3 overflow-hidden"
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
                      <Text className="font-ibm-bold" style={{ color: typeColor, fontSize: 10, marginLeft: 6 }}>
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
                      <Text className="font-ibm-bold" style={{ color: st.color, fontSize: 10, marginLeft: 6 }}>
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
                      <View className="mr-2">
                        <FontAwesome name="user" size={10} color="#94a3b8" />
                      </View>
                      <Text className="font-ibm text-[10px] text-slate-500" numberOfLines={1}>
                        {ticket.reporter_name}
                      </Text>
                    </View>
                    <Text className="font-ibm text-[10px] text-slate-400 bg-slate-50 px-2 py-1 rounded-xl">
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
          <View className="bg-white rounded-t-xl overflow-hidden" style={{ maxHeight: '90%' }}>
            {selectedTicket && (
              <>
                <View className="items-center pt-3 pb-1">
                  <View className="w-12 h-1.5 bg-slate-200 rounded-full" />
                </View>

                <View className="flex-row items-start justify-between px-6 pt-4 pb-5 border-b border-slate-100">
                  <View style={{ flex: 1, marginRight: 16 }}>
                    <View className="flex-row items-center mb-1">
                      <Text className="font-ibm-bold text-[10px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded-xl">
                        {selectedTicket.ticket_no}
                      </Text>
                    </View>
                    <Text className="font-ibm-bold text-lg text-slate-800 leading-6 mt-1">
                      {selectedTicket.subject}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setSelectedTicket(null)} className="w-8 h-8 items-center justify-center">
                    <FontAwesome name="times" size={16} color="#64748b" />
                  </TouchableOpacity>
                </View>

                <ScrollView contentContainerStyle={{ padding: 24, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
                  <View className="bg-slate-50 rounded-xl border border-slate-200 p-4 mb-6">
                    <View className="flex-row items-center mb-3 pb-3 border-b border-slate-200">
                      <View className="mr-3">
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
                  <View className="bg-white border border-slate-200 rounded-xl p-4 mb-6">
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
                    className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-4 font-ibm text-sm text-slate-700 mb-6"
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
                        className="flex-1 flex-row items-center justify-center bg-emerald-500 py-3.5 rounded-xl"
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
                    className="bg-[#6b9649] py-4 rounded-xl items-center"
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