import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

const API_BASE_URL = 'http://10.0.2.2:8000/api';

type Role = 'buyer' | 'seller' | 'admin';
type Status = 'active' | 'suspended' | 'banned';

interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: Status;
  created_at: string;
}

const ROLE_LABELS: Record<Role, string> = { buyer: 'ผู้ซื้อ', seller: 'ผู้ขาย', admin: 'แอดมิน' };
const ROLE_COLORS: Record<Role, string> = { buyer: '#3b82f6', seller: '#8b5cf6', admin: '#f59e0b' };
const STATUS_LABELS: Record<Status, string> = { active: 'ปกติ', suspended: 'ระงับ', banned: 'แบน' };
const STATUS_COLORS: Record<Status, string> = { active: '#10b981', suspended: '#f59e0b', banned: '#ef4444' };

const MOCK_USERS: User[] = [
  { id: '1', name: 'สมชาย ใจดี', email: 'somchai@email.com', role: 'buyer', status: 'active', created_at: '2024-01-15' },
  { id: '2', name: 'นงนุช มีสุข', email: 'nongnuch@email.com', role: 'seller', status: 'active', created_at: '2024-02-10' },
  { id: '3', name: 'อานนท์ วงศ์ไทย', email: 'arnon@email.com', role: 'buyer', status: 'suspended', created_at: '2024-03-01' },
  { id: '4', name: 'รัตนา พลอยงาม', email: 'rattana@email.com', role: 'seller', status: 'banned', created_at: '2023-12-20' },
  { id: '5', name: 'ธนากร สุขสันต์', email: 'thanakorn@email.com', role: 'buyer', status: 'active', created_at: '2024-05-11' },
  { id: '6', name: 'วิภา ทองคำ', email: 'wipa@email.com', role: 'seller', status: 'active', created_at: '2024-04-22' },
];

type FilterTab = 'all' | 'buyer' | 'seller' | 'suspended' | 'banned';

const TABS: { key: FilterTab; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'buyer', label: 'ผู้ซื้อ' },
  { key: 'seller', label: 'ผู้ขาย' },
  { key: 'suspended', label: 'ระงับบัญชี' },
  { key: 'banned', label: 'แบนถาวร' },
];

export default function AdminUsersScreen() {
  const router = useRouter();
  const [users, setUsers] = useState<User[]>([]);
  const [filtered, setFiltered] = useState<User[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('all');

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/admin/users`);
        setUsers(res.ok ? await res.json() : MOCK_USERS);
      } catch {
        setUsers(MOCK_USERS);
      } finally {
        setIsFetching(false);
      }
    })();
  }, []);

  useEffect(() => {
    let result = users;
    if (activeTab !== 'all') {
      if (activeTab === 'suspended' || activeTab === 'banned') {
        result = result.filter((u) => u.status === activeTab);
      } else {
        result = result.filter((u) => u.role === activeTab);
      }
    }
    if (searchText.trim()) {
      const q = searchText.toLowerCase();
      result = result.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
    }
    setFiltered(result);
  }, [users, activeTab, searchText]);

  const handleAction = (user: User, action: 'ban' | 'suspend' | 'restore' | 'make_admin') => {
    const labels = { ban: 'แบนผู้ใช้นี้', suspend: 'ระงับผู้ใช้นี้', restore: 'คืนสถานะปกติ', make_admin: 'เปลี่ยนเป็น Admin' };
    Alert.alert(labels[action], `คุณต้องการดำเนินการนี้กับ "${user.name}" ใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ยืนยัน',
        style: action === 'ban' ? 'destructive' : 'default',
        onPress: () => {
          const newStatus: Status = action === 'ban' ? 'banned' : action === 'suspend' ? 'suspended' : 'active';
          const newRole: Role | undefined = action === 'make_admin' ? 'admin' : undefined;
          setUsers((prev) =>
            prev.map((u) =>
              u.id === user.id ? { ...u, ...(newRole ? { role: newRole } : { status: newStatus }) } : u
            )
          );
        },
      },
    ]);
  };

  const showActionSheet = (user: User) => {
    const opts: { text: string; onPress: () => void; style?: 'destructive' | 'cancel' }[] = [];
    if (user.status !== 'active') opts.push({ text: '✅ คืนสถานะให้ใช้งานได้ปกติ', onPress: () => handleAction(user, 'restore') });
    if (user.status === 'active') opts.push({ text: '⏸ ระงับบัญชีชั่วคราว', onPress: () => handleAction(user, 'suspend') });
    if (user.status !== 'banned') opts.push({ text: '🚫 แบนบัญชีถาวร', onPress: () => handleAction(user, 'ban'), style: 'destructive' });
    if (user.role !== 'admin') opts.push({ text: '🛡 ปรับสิทธิ์เป็น Admin', onPress: () => handleAction(user, 'make_admin') });
    opts.push({ text: 'ยกเลิก', onPress: () => {}, style: 'cancel' });
    Alert.alert(`การจัดการสิทธิ์: ${user.name}`, user.email, opts);
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center">
        <ActivityIndicator size="large" color="#fbbf24" />
        <Text className="font-ibm text-xs text-slate-400 mt-4 tracking-wide">กำลังเชื่อมต่อฐานข้อมูล...</Text>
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
          <FontAwesome name="users" size={16} color="#fbbf24" />
          <Text className="font-ibm-bold text-lg text-white ml-2 tracking-wide">จัดการสมาชิก</Text>
        </View>
        <View className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1">
          <Text className="font-ibm-bold text-[10px] text-amber-400">{users.length} บัญชี</Text>
        </View>
      </View>

      <View className="px-4 pt-5 pb-3">
        <View className="flex-row items-center bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-sm">
          <FontAwesome name="search" size={16} color="#94a3b8" />
          <TextInput
            value={searchText}
            onChangeText={setSearchText}
            placeholder="พิมพ์ชื่อ หรืออีเมลเพื่อค้นหา..."
            placeholderTextColor="#cbd5e1"
            className="flex-1 ml-3 font-ibm text-sm text-slate-800"
          />
          {searchText.length > 0 && (
            <TouchableOpacity onPress={() => setSearchText('')} className="p-1">
              <FontAwesome name="times-circle" size={16} color="#cbd5e1" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12, paddingTop: 4 }}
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
              <Text
                className={`font-ibm-bold text-xs ${
                  activeTab === tab.key ? 'text-slate-900' : 'text-slate-500'
                }`}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 80 }}
        showsVerticalScrollIndicator={false}
      >
        {filtered.length === 0 ? (
          <View className="items-center justify-center py-24">
            <View className="w-20 h-20 bg-slate-100 rounded-full items-center justify-center mb-4">
              <FontAwesome name="search-minus" size={28} color="#94a3b8" />
            </View>
            <Text className="font-ibm-bold text-base text-slate-600">ไม่พบข้อมูลผู้ใช้งาน</Text>
            <Text className="font-ibm text-xs text-slate-400 mt-1">ลองเปลี่ยนคำค้นหา หรือเปลี่ยนแท็บตัวกรอง</Text>
          </View>
        ) : (
          filtered.map((user) => (
            <View
              key={user.id}
              className="bg-white rounded-3xl border border-slate-100 mb-4 shadow-sm overflow-hidden"
            >
              <View className="p-4 flex-row items-center">
                <View 
                  className="w-14 h-14 rounded-full items-center justify-center mr-4"
                  style={{ backgroundColor: `${ROLE_COLORS[user.role]}20` }}
                >
                  <Text 
                    className="font-ibm-bold text-xl"
                    style={{ color: ROLE_COLORS[user.role] }}
                  >
                    {user.name.charAt(0)}
                  </Text>
                </View>

                <View className="flex-1 mr-2">
                  <Text
                    className="font-ibm-bold text-base text-slate-800 mb-0.5"
                    numberOfLines={1}
                  >
                    {user.name}
                  </Text>
                  <Text className="font-ibm text-xs text-slate-500 mb-2" numberOfLines={1}>
                    {user.email}
                  </Text>
                  
                  <View className="flex-row items-center">
                    <View
                      style={{
                        backgroundColor: ROLE_COLORS[user.role],
                        borderRadius: 8,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        marginRight: 6
                      }}
                    >
                      <Text style={{ color: '#fff', fontSize: 10, fontFamily: 'IBMPlexSansThai-Bold' }}>
                        {ROLE_LABELS[user.role]}
                      </Text>
                    </View>
                    <View
                      style={{
                        backgroundColor: `${STATUS_COLORS[user.status]}15`,
                        borderRadius: 8,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                      }}
                    >
                      <Text style={{ color: STATUS_COLORS[user.status], fontSize: 10, fontFamily: 'IBMPlexSansThai-Bold' }}>
                        {STATUS_LABELS[user.status]}
                      </Text>
                    </View>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={() => showActionSheet(user)}
                  className="w-10 h-10 bg-slate-50 border border-slate-200 rounded-full items-center justify-center shadow-sm"
                >
                  <FontAwesome name="ellipsis-v" size={16} color="#64748b" />
                </TouchableOpacity>
              </View>
              
              <View className="bg-slate-50 px-4 py-2 border-t border-slate-100 flex-row justify-between items-center">
                <Text className="font-ibm text-[10px] text-slate-400">รหัสบัญชี: #{user.id}</Text>
                <Text className="font-ibm text-[10px] text-slate-400">
                  <FontAwesome name="calendar" size={10} color="#94a3b8" /> เข้าร่วม {user.created_at}
                </Text>
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}