import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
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
import { supabase, uploadLocalFile } from '../../../../lib/supabase';

type Role = 'buyer' | 'seller' | 'admin';
type Status = 'active' | 'suspended' | 'banned';

interface User {
  id: string;
  name: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  address: string;
  avatar_url: string;
  role: Role;
  status: Status;
  created_at: string;
}

const ROLE_LABELS: Record<Role, string> = { buyer: 'ผู้ซื้อ', seller: 'ผู้ขาย', admin: 'แอดมิน' };
const ROLE_COLORS: Record<Role, string> = { buyer: '#3b82f6', seller: '#8b5cf6', admin: '#f59e0b' };
const STATUS_LABELS: Record<Status, string> = { active: 'ปกติ', suspended: 'ระงับ', banned: 'แบน' };
const STATUS_COLORS: Record<Status, string> = { active: '#10b981', suspended: '#f59e0b', banned: '#ef4444' };

const MOCK_USERS: User[] = [
  { id: '1', name: 'สมชาย ใจดี', first_name: 'สมชาย', last_name: 'ใจดี', email: 'somchai@email.com', phone: '', address: '', avatar_url: '', role: 'buyer', status: 'active', created_at: '2024-01-15' },
  { id: '2', name: 'นงนุช มีสุข', first_name: 'นงนุช', last_name: 'มีสุข', email: 'nongnuch@email.com', phone: '', address: '', avatar_url: '', role: 'seller', status: 'active', created_at: '2024-02-10' },
  { id: '3', name: 'อานนท์ วงศ์ไทย', first_name: 'อานนท์', last_name: 'วงศ์ไทย', email: 'arnon@email.com', phone: '', address: '', avatar_url: '', role: 'buyer', status: 'suspended', created_at: '2024-03-01' },
  { id: '4', name: 'รัตนา พลอยงาม', first_name: 'รัตนา', last_name: 'พลอยงาม', email: 'rattana@email.com', phone: '', address: '', avatar_url: '', role: 'seller', status: 'banned', created_at: '2023-12-20' },
  { id: '5', name: 'ธนากร สุขสันต์', first_name: 'ธนากร', last_name: 'สุขสันต์', email: 'thanakorn@email.com', phone: '', address: '', avatar_url: '', role: 'buyer', status: 'active', created_at: '2024-05-11' },
  { id: '6', name: 'วิภา ทองคำ', first_name: 'วิภา', last_name: 'ทองคำ', email: 'wipa@email.com', phone: '', address: '', avatar_url: '', role: 'seller', status: 'active', created_at: '2024-04-22' },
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

  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editTarget, setEditTarget] = useState<User | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formFirstName, setFormFirstName] = useState('');
  const [formLastName, setFormLastName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [pickedAvatarUri, setPickedAvatarUri] = useState<string | null>(null);

  const [walletModalVisible, setWalletModalVisible] = useState(false);
  const [walletTarget, setWalletTarget] = useState<User | null>(null);
  const [walletType, setWalletType] = useState<'credit' | 'debit'>('credit');
  const [walletAmount, setWalletAmount] = useState('');
  const [walletReason, setWalletReason] = useState('');
  const [isSavingWallet, setIsSavingWallet] = useState(false);

  const [notifModalVisible, setNotifModalVisible] = useState(false);
  const [notifTargetUser, setNotifTargetUser] = useState<User | null>(null);
  const [notifTitle, setNotifTitle] = useState('');
  const [notifDetail, setNotifDetail] = useState('');
  const [notifCategory, setNotifCategory] = useState('แจ้งเตือนรายบุคคล');
  const [isSendingNotif, setIsSendingNotif] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const { data, error } = await supabase
          .from('users')
          .select('id, username, level, first_name, last_name, email, phone, address, avatar_url, created_at')
          .order('created_at', { ascending: false });

        if (error || !data) throw error;

        setUsers(
          data.map((row) => ({
            id: String(row.id),
            name: [row.first_name, row.last_name].filter(Boolean).join(' ') || row.username,
            first_name: row.first_name || '',
            last_name: row.last_name || '',
            email: row.email || '',
            phone: row.phone || '',
            address: row.address || '',
            avatar_url: row.avatar_url || '',
            role: row.level === 'admin' ? 'admin' : 'buyer',
            status: 'active',
            created_at: String(row.created_at).slice(0, 10),
          }))
        );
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

  const handleDeleteUser = (user: User) => {
    Alert.alert('ลบผู้ใช้งาน', `คุณต้องการลบ "${user.name}" ออกจากระบบถาวรหรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบ',
        style: 'destructive',
        onPress: async () => {
          try {
            const { error } = await supabase.from('users').delete().eq('id', user.id);
            if (error) {
              throw new Error('ลบผู้ใช้งานไม่สำเร็จ');
            }
            setUsers((prev) => prev.filter((u) => u.id !== user.id));
          } catch (error) {
            Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถลบผู้ใช้งานได้');
          }
        },
      },
    ]);
  };

  const showActionSheet = (user: User) => {
    const opts: { text: string; onPress: () => void; style?: 'destructive' | 'cancel' }[] = [];
    opts.push({ text: '💬 แชทกับผู้ใช้นี้', onPress: () => openChatWithUser(user) });
    opts.push({ text: '🔔 ส่งการแจ้งเตือนถึงผู้ใช้นี้', onPress: () => openDirectNotif(user) });
    if (user.status !== 'active') opts.push({ text: '✅ คืนสถานะให้ใช้งานได้ปกติ', onPress: () => handleAction(user, 'restore') });
    if (user.status === 'active') opts.push({ text: '⏸ ระงับบัญชีชั่วคราว', onPress: () => handleAction(user, 'suspend') });
    if (user.status !== 'banned') opts.push({ text: '🚫 แบนบัญชีถาวร', onPress: () => handleAction(user, 'ban'), style: 'destructive' });
    if (user.role !== 'admin') opts.push({ text: '🛡 ปรับสิทธิ์เป็น Admin', onPress: () => handleAction(user, 'make_admin') });
    opts.push({ text: '🗑 ลบผู้ใช้งานถาวร', onPress: () => handleDeleteUser(user), style: 'destructive' });
    opts.push({ text: 'ยกเลิก', onPress: () => {}, style: 'cancel' });
    Alert.alert(`การจัดการสิทธิ์: ${user.name}`, user.email, opts);
  };

  const openChatWithUser = async (user: User) => {
    try {
      const { data: existing } = await supabase
        .from('conversations')
        .select('id')
        .eq('user_id', Number(user.id))
        .maybeSingle();

      let convId = existing?.id;
      if (!convId) {
        const { data: created, error } = await supabase
          .from('conversations')
          .insert({ user_id: Number(user.id), status: 'admin_active', needs_admin: false })
          .select('id')
          .single();
        if (error || !created) throw new Error('ไม่สามารถเปิดห้องแชทได้');
        convId = created.id;
      } else {
        await supabase
          .from('conversations')
          .update({ status: 'admin_active', updated_at: new Date().toISOString() })
          .eq('id', convId);
      }

      router.push(`/admin/chats/${convId}?name=${encodeURIComponent(user.name)}` as any);
    } catch (err: any) {
      Alert.alert('เกิดข้อผิดพลาด', err.message || 'ไม่สามารถเปิดแชทได้');
    }
  };

  const openWallet = (user: User) => {
    setWalletTarget(user);
    setWalletType('credit');
    setWalletAmount('');
    setWalletReason('');
    setWalletModalVisible(true);
  };

  const openDirectNotif = (user: User) => {
    setNotifTargetUser(user);
    setNotifCategory('แจ้งเตือนรายบุคคล');
    setNotifTitle('');
    setNotifDetail('');
    setNotifModalVisible(true);
  };

  const handleSendDirectNotif = async () => {
    if (!notifTargetUser) return;
    if (!notifTitle.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณาระบุหัวข้อการแจ้งเตือน');
      return;
    }
    if (!notifDetail.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณาระบุรายละเอียดข้อความ');
      return;
    }

    setIsSendingNotif(true);
    try {
      const { error } = await supabase.from('notifications').insert([
        {
          user_id: Number(notifTargetUser.id),
          category: notifCategory.trim() || 'แจ้งเตือนรายบุคคล',
          title: notifTitle.trim(),
          detail: notifDetail.trim(),
          icon: 'bell',
          icon_color: '#8b5cf6',
          is_read: false,
        },
      ]);
      if (error) throw error;
      setNotifModalVisible(false);
      Alert.alert('สำเร็จ', `ส่งการแจ้งเตือนถึงคุณ "${notifTargetUser.name}" เรียบร้อยแล้ว`);
    } catch (err: any) {
      Alert.alert('เกิดข้อผิดพลาด', err.message || 'ไม่สามารถส่งการแจ้งเตือนได้');
    } finally {
      setIsSendingNotif(false);
    }
  };

  const handleWalletAdjust = async () => {
    if (!walletTarget) return;
    const amount = Number(walletAmount);
    if (!amount || amount <= 0) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกจำนวนเงินให้ถูกต้อง');
      return;
    }

    setIsSavingWallet(true);
    try {
      const finalReason = walletReason.trim() || (walletType === 'credit' ? 'แอดมินเติมเงิน' : 'แอดมินหักเงิน');
      const { data: newBalance, error } = await supabase.rpc('adjust_wallet_balance', {
        p_user_id: Number(walletTarget.id),
        p_amount: amount,
        p_type: walletType,
        p_reason: finalReason,
        p_created_by: 'admin',
      });
      if (error) {
        throw new Error(error.message);
      }

      // Send notification to the user
      try {
        await supabase.from('notifications').insert([
          {
            user_id: Number(walletTarget.id),
            category: 'กระเป๋าเงิน',
            title: walletType === 'credit' ? 'เงินเข้า MyWallet สำเร็จ 💰' : 'หักเงินจาก MyWallet',
            detail:
              walletType === 'credit'
                ? `แอดมินได้เติมเงินเข้ากระเป๋าของคุณจำนวน ฿${amount.toLocaleString()} (${finalReason})`
                : `แอดมินได้ปรับลดยอดเงินในกระเป๋าของคุณจำนวน ฿${amount.toLocaleString()} (${finalReason})`,
            icon: 'credit-card',
            icon_color: walletType === 'credit' ? '#5b8c4d' : '#ef4444',
            link_url: '/wallet',
            is_read: false,
          },
        ]);
      } catch {}

      setWalletModalVisible(false);
      Alert.alert('สำเร็จ', `${walletType === 'credit' ? 'เติมเงิน' : 'หักเงิน'}เรียบร้อยแล้ว ยอดคงเหลือ ฿${Number(newBalance).toLocaleString()}`);
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถปรับยอดเงินได้');
    } finally {
      setIsSavingWallet(false);
    }
  };

  const openEdit = (user: User) => {
    setEditTarget(user);
    setFormFirstName(user.first_name);
    setFormLastName(user.last_name);
    setFormEmail(user.email);
    setFormPhone(user.phone);
    setFormAddress(user.address);
    setPickedAvatarUri(null);
    setEditModalVisible(true);
  };

  const pickAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    if (!result.canceled) {
      setPickedAvatarUri(result.assets[0].uri);
    }
  };

  const handleSaveEdit = async () => {
    if (!editTarget) return;
    if (!formFirstName.trim() || !formLastName.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกชื่อและนามสกุล');
      return;
    }

    setIsSaving(true);
    try {
      let avatarUrl = editTarget.avatar_url;

      if (pickedAvatarUri) {
        avatarUrl = await uploadLocalFile(pickedAvatarUri, 'avatars', 'image/jpeg');
      }

      const { error } = await supabase
        .from('users')
        .update({
          first_name: formFirstName.trim(),
          last_name: formLastName.trim(),
          email: formEmail.trim() || null,
          phone: formPhone.trim() || null,
          address: formAddress.trim() || null,
          avatar_url: avatarUrl || null,
        })
        .eq('id', editTarget.id);

      if (error) {
        throw new Error(error.code === '23505' ? 'อีเมลนี้ถูกใช้งานโดยผู้ใช้อื่นแล้ว' : 'บันทึกข้อมูลไม่สำเร็จ');
      }

      const newName = [formFirstName.trim(), formLastName.trim()].filter(Boolean).join(' ');

      setUsers((prev) =>
        prev.map((u) =>
          u.id === editTarget.id
            ? {
                ...u,
                name: newName,
                first_name: formFirstName.trim(),
                last_name: formLastName.trim(),
                email: formEmail.trim(),
                phone: formPhone.trim(),
                address: formAddress.trim(),
                avatar_url: avatarUrl,
              }
            : u
        )
      );

      setEditModalVisible(false);
      Alert.alert('สำเร็จ', 'บันทึกข้อมูลผู้ใช้เรียบร้อยแล้ว');
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถบันทึกข้อมูลได้');
    } finally {
      setIsSaving(false);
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
          filtered.map((user) => (
            <View
              key={user.id}
              className="bg-white rounded-xl border border-slate-200 mb-3 overflow-hidden"
            >
              <View className="p-4 flex-row items-center">
                {user.avatar_url ? (
                  <Image
                    source={{ uri: user.avatar_url }}
                    className="w-14 h-14 rounded-full mr-4"
                  />
                ) : (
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
                )}

                <View className="flex-1 mr-2">
                  <Text
                    className="font-ibm-bold text-base text-slate-800 mb-0.5"
                    numberOfLines={1}
                  >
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
                    <View
                      style={{
                        backgroundColor: `${STATUS_COLORS[user.status]}15`,
                        borderRadius: 8,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                      }}
                    >
                      <Text className="font-ibm-bold" style={{ color: STATUS_COLORS[user.status], fontSize: 10 }}>
                        {STATUS_LABELS[user.status]}
                      </Text>
                    </View>
                  </View>
                </View>

                <View className="flex-row items-center" style={{ gap: 5 }}>
                  <TouchableOpacity onPress={() => openChatWithUser(user)} className="w-8 h-8 rounded-lg bg-teal-50 items-center justify-center active:bg-teal-100">
                    <FontAwesome name="comments-o" size={14} color="#0d9488" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => openDirectNotif(user)} className="w-8 h-8 rounded-lg bg-purple-50 items-center justify-center active:bg-purple-100">
                    <FontAwesome name="bell-o" size={14} color="#8b5cf6" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => openWallet(user)} className="w-8 h-8 rounded-lg bg-emerald-50 items-center justify-center active:bg-emerald-100">
                    <FontAwesome name="money" size={14} color="#10b981" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => openEdit(user)} className="w-8 h-8 rounded-lg bg-blue-50 items-center justify-center active:bg-blue-100">
                    <FontAwesome name="pencil" size={13} color="#3b82f6" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => showActionSheet(user)} className="w-8 h-8 rounded-lg bg-slate-50 items-center justify-center active:bg-slate-100">
                    <FontAwesome name="ellipsis-v" size={14} color="#64748b" />
                  </TouchableOpacity>
                </View>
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

      <Modal visible={editModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10" style={{ maxHeight: '88%' }}>
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">แก้ไขข้อมูลผู้ใช้</Text>
              <TouchableOpacity onPress={() => setEditModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View className="items-center mb-5">
                <TouchableOpacity onPress={pickAvatar}>
                  {pickedAvatarUri || editTarget?.avatar_url ? (
                    <Image
                      source={{ uri: pickedAvatarUri || editTarget?.avatar_url }}
                      className="w-20 h-20 rounded-full"
                    />
                  ) : (
                    <FontAwesome name="user" size={32} color="#94a3b8" />
                  )}
                  <View className="absolute bottom-0 right-0">
                    <FontAwesome name="camera" size={11} color="#1e293b" />
                  </View>
                </TouchableOpacity>
                <Text className="font-ibm text-[11px] text-slate-400 mt-2">แตะเพื่อเปลี่ยนรูปโปรไฟล์</Text>
              </View>

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ชื่อ</Text>
              <TextInput
                value={formFirstName}
                onChangeText={setFormFirstName}
                placeholder="กรอกชื่อก"
                placeholderTextColor="#94a3b8"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
              />

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">นามสกุล</Text>
              <TextInput
                value={formLastName}
                onChangeText={setFormLastName}
                placeholder="กรอกนามสกุล"
                placeholderTextColor="#94a3b8"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
              />

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">อีเมล</Text>
              <TextInput
                value={formEmail}
                onChangeText={setFormEmail}
                placeholder="กรอกอีเมล"
                placeholderTextColor="#94a3b8"
                keyboardType="email-address"
                autoCapitalize="none"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
              />

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เบอร์โทรศัพท์</Text>
              <TextInput
                value={formPhone}
                onChangeText={setFormPhone}
                placeholder="กรอกเบอร์โทรศัพท์"
                placeholderTextColor="#94a3b8"
                keyboardType="phone-pad"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
              />

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ที่อยู่</Text>
              <TextInput
                value={formAddress}
                onChangeText={setFormAddress}
                placeholder="กรอกที่อยู่"
                placeholderTextColor="#94a3b8"
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-6"
                style={{ minHeight: 80 }}
              />

              <TouchableOpacity
                onPress={handleSaveEdit}
                disabled={isSaving}
                className={`py-4 rounded-xl items-center ${isSaving ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
              >
                {isSaving ? (
                  <ActivityIndicator color="white" />
                ) : (
                  <Text className="font-ibm-bold text-sm text-white">บันทึกการแก้ไข</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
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

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">จำนวนเงิน (บาท)</Text>
            <TextInput
              value={walletAmount}
              onChangeText={setWalletAmount}
              placeholder="0.00"
              placeholderTextColor="#94a3b8"
              keyboardType="decimal-pad"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
            />

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หมายเหตุ (ไม่บังคับ)</Text>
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

      {/* Direct Notification Modal */}
      <Modal visible={notifModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-2xl px-5 pt-6 pb-10" style={{ maxHeight: '88%' }}>
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <View className="flex-row items-center">
                <View className="w-8 h-8 rounded-lg bg-purple-100 items-center justify-center mr-2.5">
                  <FontAwesome name="bell" size={15} color="#8b5cf6" />
                </View>
                <View>
                  <Text className="font-ibm-bold text-base text-slate-800">ส่งแจ้งเตือนรายบุคคล</Text>
                  <Text className="font-ibm text-xs text-slate-400">
                    ถึง: {notifTargetUser?.name} (@{notifTargetUser?.id})
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setNotifModalVisible(false)} className="p-1">
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หมวดหมู่</Text>
              <TextInput
                value={notifCategory}
                onChangeText={setNotifCategory}
                placeholder="หมวดหมู่การแจ้งเตือน"
                placeholderTextColor="#94a3b8"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 font-ibm text-sm text-slate-800 mb-3"
              />

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">
                หัวข้อแจ้งเตือน <Text className="text-red-500">*</Text>
              </Text>
              <TextInput
                value={notifTitle}
                onChangeText={setNotifTitle}
                placeholder="เช่น อัปเดตสถานะบัญชี, แจ้งเตือนสิทธิพิเศษ"
                placeholderTextColor="#94a3b8"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 font-ibm text-sm text-slate-800 mb-3"
              />

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">
                ข้อความแจ้งเตือน <Text className="text-red-500">*</Text>
              </Text>
              <TextInput
                value={notifDetail}
                onChangeText={setNotifDetail}
                placeholder="ระบุข้อความที่ต้องการแจ้งให้ผู้ใช้ทราบ..."
                placeholderTextColor="#94a3b8"
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 font-ibm text-sm text-slate-800 mb-5 min-h-[80px]"
              />

              <TouchableOpacity
                onPress={handleSendDirectNotif}
                disabled={isSendingNotif}
                className={`py-3.5 rounded-xl items-center flex-row justify-center ${
                  isSendingNotif ? 'bg-purple-300' : 'bg-purple-600 active:bg-purple-700'
                }`}
              >
                {isSendingNotif && <ActivityIndicator size="small" color="#ffffff" className="mr-2" />}
                <FontAwesome name="paper-plane" size={14} color="#ffffff" />
                <Text className="font-ibm-bold text-sm text-white ml-2">ส่งการแจ้งเตือนทันที</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setNotifModalVisible(false);
                  router.push('/admin/notifications');
                }}
                className="mt-3 py-2 items-center"
              >
                <Text className="font-ibm text-xs text-purple-600">
                  ไปหน้าระบบจัดการการแจ้งเตือนทั้งหมด →
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
