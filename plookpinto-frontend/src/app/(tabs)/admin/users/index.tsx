import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { adminAdjustWallet, adminSetUserLevel, adminSetUserStatus } from '../../../../lib/api/admin';
import { toThaiMessage } from '../../../../lib/errors';
import { useAuth } from '../../../../context/AuthContext';
import { supabase } from '../../../../lib/supabase';
import { parseMoney } from '../../../../lib/validate';

type Role = 'buyer' | 'seller' | 'admin' | 'staff';
type Level = 'user' | 'staff' | 'admin';
type UserStatus = 'active' | 'suspended';

interface AdminUser {
  id: string;
  name: string;
  email: string;
  avatar_url: string;
  level: string | null;
  status: UserStatus;
  role: Role;
  created_at: string;
}

const ROLE_LABELS: Record<Role, string> = { buyer: 'ผู้ซื้อ', seller: 'ผู้ขาย', admin: 'แอดมิน', staff: 'เจ้าหน้าที่' };
const ROLE_COLORS: Record<Role, string> = { buyer: '#3b82f6', seller: '#8b5cf6', admin: '#f59e0b', staff: '#2563eb' };

/** Level picker labels (DESIGN-V3 E.4 FE-4 / C.3 `admin_set_user_level`). */
const LEVEL_LABEL: Record<Level, string> = {
  user: 'ผู้ใช้ทั่วไป',
  staff: 'เจ้าหน้าที่หน้างาน (staff)',
  admin: 'ผู้ดูแลระบบ',
};
const LEVEL_RANK: Record<Level, number> = { user: 0, staff: 1, admin: 2 };
const LEVEL_CONFIRM_TEXT: Record<Level, string> = {
  user: 'ถอดสิทธิ์พิเศษ และเปลี่ยนเป็นผู้ใช้ทั่วไป',
  staff: 'ให้สิทธิ์เจ้าหน้าที่: ตรวจรับสินค้า ส่งมอบสินค้า และดูรายการรับสินค้าเท่านั้น',
  admin: 'ให้สิทธิ์ผู้ดูแลระบบ: เข้าถึงทุกส่วนของระบบแอดมิน',
};

type FilterTab = 'all' | 'buyer' | 'seller' | 'admin' | 'staff' | 'suspended';

const TABS: { key: FilterTab; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'buyer', label: 'ผู้ซื้อ' },
  { key: 'seller', label: 'ผู้ขาย' },
  { key: 'admin', label: 'แอดมิน' },
  { key: 'staff', label: 'เจ้าหน้าที่' },
  { key: 'suspended', label: 'ถูกระงับ' },
];

export default function AdminUsersScreen() {
  const router = useRouter();
  const { profile: myProfile } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [filtered, setFiltered] = useState<AdminUser[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [sellerIds, setSellerIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [levelTarget, setLevelTarget] = useState<AdminUser | null>(null);

  const [suspendModalVisible, setSuspendModalVisible] = useState(false);
  const [suspendTarget, setSuspendTarget] = useState<AdminUser | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const suspendSubmitRef = useRef(false);

  const [walletModalVisible, setWalletModalVisible] = useState(false);
  const [walletTarget, setWalletTarget] = useState<AdminUser | null>(null);
  const [walletType, setWalletType] = useState<'credit' | 'debit'>('credit');
  const [walletAmount, setWalletAmount] = useState('');
  const [walletReason, setWalletReason] = useState('');
  const [isSavingWallet, setIsSavingWallet] = useState(false);
  const walletSubmitRef = useRef(false);

  const fetchUsers = useCallback(async () => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const [{ data, error }, { data: shopRows, error: shopError }] = await Promise.all([
        supabase
          .from('users')
          .select('id, username, level, status, first_name, last_name, email, avatar_url, created_at')
          .order('created_at', { ascending: false }),
        supabase.from('shops').select('user_id, status').eq('status', 'approved'),
      ]);

      if (error) throw error;
      if (shopError) throw shopError;

      const sellerIdSet = new Set<string>((shopRows ?? []).map((r: any) => String(r.user_id)));
      setSellerIds(sellerIdSet);

      setUsers(
        (data ?? []).map((row) => {
          const id = String(row.id);
          const role: Role =
            row.level === 'admin' ? 'admin' : row.level === 'staff' ? 'staff' : sellerIdSet.has(id) ? 'seller' : 'buyer';
          return {
            id,
            name: [row.first_name, row.last_name].filter(Boolean).join(' ') || row.username,
            email: row.email || '',
            avatar_url: row.avatar_url || '',
            level: row.level,
            status: (row.status as UserStatus) || 'active',
            role,
            created_at: String(row.created_at).slice(0, 10),
          };
        })
      );
    } catch {
      setUsers([]);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  useEffect(() => {
    let result = users;
    if (activeTab === 'suspended') {
      result = result.filter((u) => u.status === 'suspended');
    } else if (activeTab !== 'all') {
      result = result.filter((u) => u.role === activeTab);
    }
    if (searchText.trim()) {
      const q = searchText.toLowerCase();
      result = result.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
    }
    setFiltered(result);
  }, [users, activeTab, searchText]);

  const isSelf = (user: AdminUser) => !!myProfile && String(myProfile.id) === user.id;

  /** Assigns / removes the `staff` level (or user/admin) via `admin_set_user_level`. The server also
   * enforces CANNOT_DEMOTE_SELF; the client check only avoids a pointless round-trip. */
  const handleSetLevel = (user: AdminUser, target: Level) => {
    const current = ((user.level as Level) ?? 'user') as Level;
    if (target === current) {
      Alert.alert('ไม่มีการเปลี่ยนแปลง', `บัญชีนี้เป็น${LEVEL_LABEL[target]}อยู่แล้ว`);
      return;
    }
    if (isSelf(user) && LEVEL_RANK[target] < LEVEL_RANK[current]) {
      Alert.alert('ไม่สามารถดำเนินการได้', 'คุณไม่สามารถลดสิทธิ์บัญชีของตนเองได้');
      return;
    }

    Alert.alert(
      `เปลี่ยนเป็น${LEVEL_LABEL[target]}`,
      `${LEVEL_CONFIRM_TEXT[target]}\n\nบัญชี: "${user.name}"`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ยืนยัน',
          onPress: async () => {
            setBusyId(user.id);
            try {
              await adminSetUserLevel({ p_user_id: Number(user.id), p_level: target });
              setUsers((prev) =>
                prev.map((u) => {
                  if (u.id !== user.id) return u;
                  const nextRole: Role =
                    target === 'admin' ? 'admin' : target === 'staff' ? 'staff' : sellerIds.has(u.id) ? 'seller' : 'buyer';
                  return { ...u, level: target, role: nextRole };
                })
              );
            } catch (err) {
              Alert.alert('ผิดพลาด', toThaiMessage(err));
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  /** Modal instead of Alert: Android alerts show at most 3 buttons. */
  const openLevelPicker = (user: AdminUser) => {
    setLevelTarget(user);
  };

  const pickLevel = (target: Level) => {
    const user = levelTarget;
    setLevelTarget(null);
    if (user) handleSetLevel(user, target);
  };

  const openSuspendModal = (user: AdminUser) => {
    if (isSelf(user)) {
      Alert.alert('ไม่สามารถดำเนินการได้', 'คุณไม่สามารถระงับบัญชีของตนเองได้');
      return;
    }
    setSuspendTarget(user);
    setSuspendReason('');
    setSuspendModalVisible(true);
  };

  const handleReactivate = (user: AdminUser) => {
    Alert.alert('เปิดใช้งานบัญชี', `ต้องการเปิดใช้งานบัญชี "${user.name}" อีกครั้งหรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'เปิดใช้งาน',
        onPress: async () => {
          setBusyId(user.id);
          try {
            await adminSetUserStatus({ p_user_id: Number(user.id), p_status: 'active', p_reason: 'เปิดใช้งานอีกครั้งโดยแอดมิน' });
            setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, status: 'active' } : u)));
          } catch (err) {
            Alert.alert('ผิดพลาด', toThaiMessage(err));
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const confirmSuspend = async () => {
    if (!suspendTarget || suspendSubmitRef.current) return;
    if (!suspendReason.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณาระบุเหตุผลการระงับบัญชี');
      return;
    }
    suspendSubmitRef.current = true;
    setBusyId(suspendTarget.id);
    try {
      await adminSetUserStatus({
        p_user_id: Number(suspendTarget.id),
        p_status: 'suspended',
        p_reason: suspendReason.trim(),
      });
      setUsers((prev) => prev.map((u) => (u.id === suspendTarget.id ? { ...u, status: 'suspended' } : u)));
      setSuspendModalVisible(false);
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      suspendSubmitRef.current = false;
      setBusyId(null);
    }
  };

  const showActionSheet = (user: AdminUser) => {
    const opts: { text: string; onPress: () => void; style?: 'destructive' | 'cancel' }[] = [];
    if (user.status === 'suspended') {
      opts.push({ text: 'เปิดใช้งานบัญชี', onPress: () => handleReactivate(user) });
    } else {
      opts.push({ text: 'ระงับบัญชีชั่วคราว', onPress: () => openSuspendModal(user), style: 'destructive' });
    }
    opts.push({
      text: 'กำหนดระดับสิทธิ์ (ผู้ใช้ / เจ้าหน้าที่ / แอดมิน)',
      onPress: () => openLevelPicker(user),
    });
    opts.push({ text: 'ยกเลิก', onPress: () => {}, style: 'cancel' });
    Alert.alert(`การจัดการสิทธิ์: ${user.name}`, user.email, opts);
  };

  const openWallet = (user: AdminUser) => {
    setWalletTarget(user);
    setWalletType('credit');
    setWalletAmount('');
    setWalletReason('');
    setWalletModalVisible(true);
  };

  const handleWalletAdjust = async () => {
    if (!walletTarget || walletSubmitRef.current) return;
    const amount = parseMoney(walletAmount, { max: 100_000 });
    if (amount === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกจำนวนเงินให้ถูกต้อง (0.01 - 100,000 บาท)');
      return;
    }
    if (walletReason.trim().length < 3) {
      Alert.alert('ข้อผิดพลาด', 'กรุณาระบุหมายเหตุอย่างน้อย 3 ตัวอักษร');
      return;
    }

    walletSubmitRef.current = true;
    setIsSavingWallet(true);
    try {
      const { balance } = await adminAdjustWallet({
        p_user_id: Number(walletTarget.id),
        p_amount: amount,
        p_direction: walletType,
        p_reason: walletReason.trim(),
      });
      setWalletModalVisible(false);
      Alert.alert('สำเร็จ', `${walletType === 'credit' ? 'เติมเงิน' : 'หักเงิน'}เรียบร้อยแล้ว ยอดคงเหลือ ฿${balance.toLocaleString()}`);
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      walletSubmitRef.current = false;
      setIsSavingWallet(false);
    }
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center">
        <ActivityIndicator size="large" color="#fbbf24" />
        <Text className="font-ibm text-xs text-slate-400 mt-4 tracking-wide">กำลังเชื่อมต่อฐานข้อมูล...</Text>
      </View>
    );
  }

  if (loadError) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center px-8">
        <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
        <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดข้อมูลผู้ใช้งานไม่สำเร็จ</Text>
        <Text className="font-ibm text-xs text-slate-400 mt-1 text-center">กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่</Text>
        <TouchableOpacity onPress={fetchUsers} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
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
          <FontAwesome name="users" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-lg text-slate-800 ml-2 tracking-wide">จัดการสมาชิก</Text>
        </View>
        <View className="bg-[#e2edd9] rounded-xl px-2.5 py-1">
          <Text className="font-ibm-bold text-[10px] text-[#5b8c4d]">{users.length} บัญชี</Text>
        </View>
      </View>

      <View className="px-4 pt-5 pb-3">
        <View className="flex-row items-center bg-white border border-slate-200 rounded-xl px-4 py-3">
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
              className={`px-5 py-2 rounded-full border ${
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
            <View className="mb-4">
              <FontAwesome name="search-minus" size={28} color="#94a3b8" />
            </View>
            <Text className="font-ibm-bold text-base text-slate-600">ไม่พบข้อมูลผู้ใช้งาน</Text>
            <Text className="font-ibm text-xs text-slate-400 mt-1">ลองเปลี่ยนคำค้นหา หรือเปลี่ยนแท็บตัวกรอง</Text>
          </View>
        ) : (
          filtered.map((user) => {
            const busy = busyId === user.id;
            return (
              <View
                key={user.id}
                className="bg-white rounded-xl border border-slate-200 mb-3 overflow-hidden"
                style={{ opacity: user.status === 'suspended' ? 0.65 : 1 }}
              >
                <View className="p-4 flex-row items-center">
                  {user.avatar_url ? (
                    <Image source={{ uri: user.avatar_url }} className="w-14 h-14 rounded-full mr-4" />
                  ) : (
                    <View
                      className="w-14 h-14 rounded-full items-center justify-center mr-4"
                      style={{ backgroundColor: `${ROLE_COLORS[user.role]}20` }}
                    >
                      <Text className="font-ibm-bold text-xl" style={{ color: ROLE_COLORS[user.role] }}>
                        {user.name.charAt(0)}
                      </Text>
                    </View>
                  )}

                  <View className="flex-1 mr-2">
                    <Text className="font-ibm-bold text-base text-slate-800 mb-0.5" numberOfLines={1}>
                      {user.name}
                    </Text>
                    <Text className="font-ibm text-xs text-slate-500 mb-2" numberOfLines={1}>
                      {user.email || 'ไม่มีอีเมล'}
                    </Text>

                    <View className="flex-row items-center">
                      <View
                        style={{
                          backgroundColor: ROLE_COLORS[user.role],
                          borderRadius: 8,
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          marginRight: 6,
                        }}
                      >
                        <Text className="font-ibm-bold text-white" style={{ fontSize: 10 }}>
                          {ROLE_LABELS[user.role]}
                        </Text>
                      </View>
                      {user.status === 'suspended' && (
                        <View style={{ backgroundColor: '#ef4444', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                          <Text className="font-ibm-bold text-white" style={{ fontSize: 10 }}>ถูกระงับ</Text>
                        </View>
                      )}
                    </View>
                  </View>

                  {busy ? (
                    <ActivityIndicator size="small" color="#5b8c4d" />
                  ) : (
                    <View className="flex-row items-center" style={{ gap: 8 }}>
                      <TouchableOpacity onPress={() => openWallet(user)} className="w-10 h-10 items-center justify-center">
                        <FontAwesome name="money" size={16} color="#10b981" />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => showActionSheet(user)} className="w-10 h-10 items-center justify-center">
                        <FontAwesome name="ellipsis-v" size={16} color="#64748b" />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                <View className="bg-slate-50 px-4 py-2 border-t border-slate-100 flex-row justify-between items-center">
                  <Text className="font-ibm text-[10px] text-slate-400">รหัสบัญชี: #{user.id}</Text>
                  <Text className="font-ibm text-[10px] text-slate-400">
                    <FontAwesome name="calendar" size={10} color="#94a3b8" /> เข้าร่วม {user.created_at}
                  </Text>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={levelTarget !== null} animationType="slide" transparent onRequestClose={() => setLevelTarget(null)}>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-1">
              <Text className="font-ibm-bold text-base text-slate-800">กำหนดระดับสิทธิ์</Text>
              <TouchableOpacity onPress={() => setLevelTarget(null)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <Text className="font-ibm text-xs text-slate-500 mb-4">{levelTarget?.name}</Text>

            {(['user', 'staff', 'admin'] as Level[]).map((lvl) => {
              const current = ((levelTarget?.level as Level) ?? 'user') as Level;
              const isCurrent = lvl === current;
              return (
                <TouchableOpacity
                  key={lvl}
                  onPress={() => pickLevel(lvl)}
                  disabled={isCurrent}
                  className={`flex-row items-center justify-between border rounded-xl px-4 py-3.5 mb-2.5 ${
                    isCurrent ? 'bg-slate-100 border-slate-200' : 'bg-white border-slate-300'
                  }`}
                >
                  <View className="flex-row items-center">
                    <View
                      className="w-3 h-3 rounded-full mr-3"
                      style={{ backgroundColor: ROLE_COLORS[lvl === 'user' ? 'buyer' : lvl] }}
                    />
                    <Text className="font-ibm-bold text-sm text-slate-800">{LEVEL_LABEL[lvl]}</Text>
                  </View>
                  {isCurrent && <Text className="font-ibm text-[11px] text-slate-400">ปัจจุบัน</Text>}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>

      <Modal visible={suspendModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">
                ระงับบัญชี{suspendTarget ? `: ${suspendTarget.name}` : ''}
              </Text>
              <TouchableOpacity onPress={() => setSuspendModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เหตุผล</Text>
            <TextInput
              value={suspendReason}
              onChangeText={setSuspendReason}
              placeholder="เช่น ละเมิดข้อตกลงการใช้งาน..."
              placeholderTextColor="#94a3b8"
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-6"
              style={{ minHeight: 90 }}
            />

            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => setSuspendModalVisible(false)}
                className="flex-1 border border-slate-300 py-4 rounded-xl items-center"
              >
                <Text className="font-ibm-bold text-sm text-slate-600">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={confirmSuspend} className="flex-1 bg-red-500 py-4 rounded-xl items-center">
                <Text className="font-ibm-bold text-sm text-white">ยืนยันการระงับ</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={walletModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">
                จัดการยอดเงิน: {walletTarget?.name}
              </Text>
              <TouchableOpacity onPress={() => setWalletModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <View className="flex-row mb-4" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => setWalletType('credit')}
                className={`flex-1 flex-row items-center justify-center py-3 rounded-xl border ${
                  walletType === 'credit' ? 'bg-emerald-50 border-emerald-400' : 'border-slate-200'
                }`}
              >
                <FontAwesome name="plus-circle" size={14} color={walletType === 'credit' ? '#059669' : '#94a3b8'} />
                <Text className={`font-ibm-bold text-xs ml-2 ${walletType === 'credit' ? 'text-emerald-600' : 'text-slate-500'}`}>
                  เติมเงิน
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setWalletType('debit')}
                className={`flex-1 flex-row items-center justify-center py-3 rounded-xl border ${
                  walletType === 'debit' ? 'bg-red-50 border-red-400' : 'border-slate-200'
                }`}
              >
                <FontAwesome name="minus-circle" size={14} color={walletType === 'debit' ? '#dc2626' : '#94a3b8'} />
                <Text className={`font-ibm-bold text-xs ml-2 ${walletType === 'debit' ? 'text-red-600' : 'text-slate-500'}`}>
                  หักเงิน
                </Text>
              </TouchableOpacity>
            </View>

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">จำนวนเงิน (บาท, สูงสุด 100,000)</Text>
            <TextInput
              value={walletAmount}
              onChangeText={setWalletAmount}
              placeholder="0.00"
              placeholderTextColor="#94a3b8"
              keyboardType="decimal-pad"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
            />

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หมายเหตุ (อย่างน้อย 3 ตัวอักษร)</Text>
            <TextInput
              value={walletReason}
              onChangeText={setWalletReason}
              placeholder="เช่น คืนเงินค่าจัดส่ง, โบนัสกิจกรรม..."
              placeholderTextColor="#94a3b8"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-6"
            />

            <TouchableOpacity
              onPress={handleWalletAdjust}
              disabled={isSavingWallet}
              className={`py-4 rounded-xl items-center ${isSavingWallet ? 'bg-slate-300' : walletType === 'credit' ? 'bg-emerald-500' : 'bg-red-500'}`}
            >
              {isSavingWallet ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text className="font-ibm-bold text-sm text-white">
                  {walletType === 'credit' ? 'ยืนยันเติมเงิน' : 'ยืนยันหักเงิน'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
