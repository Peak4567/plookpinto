import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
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
import { getSession } from '../../../../lib/session';
import { MAX_IMAGE_BYTES, supabase, uploadLocalFile } from '../../../../lib/supabase';
import { parseMoney } from '../../../../lib/validate';

type Role = 'buyer' | 'seller' | 'admin';

interface User {
  id: string;
  name: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  address: string;
  avatar_url: string;
  level: string | null;
  role: Role;
  created_at: string;
}

const ROLE_LABELS: Record<Role, string> = { buyer: 'ผู้ซื้อ', seller: 'ผู้ขาย', admin: 'แอดมิน' };
const ROLE_COLORS: Record<Role, string> = { buyer: '#3b82f6', seller: '#8b5cf6', admin: '#f59e0b' };

type FilterTab = 'all' | 'buyer' | 'seller' | 'admin';

const TABS: { key: FilterTab; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'buyer', label: 'ผู้ซื้อ' },
  { key: 'seller', label: 'ผู้ขาย' },
  { key: 'admin', label: 'แอดมิน' },
];

export default function AdminUsersScreen() {
  const router = useRouter();
  const [users, setUsers] = useState<User[]>([]);
  const [filtered, setFiltered] = useState<User[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentUsername, setCurrentUsername] = useState<string | null>(null);
  const [sellerIds, setSellerIds] = useState<Set<string>>(new Set());

  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editTarget, setEditTarget] = useState<User | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formFirstName, setFormFirstName] = useState('');
  const [formLastName, setFormLastName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [pickedAvatarUri, setPickedAvatarUri] = useState<string | null>(null);
  const [pickedAvatarMime, setPickedAvatarMime] = useState<string | null>(null);

  const [walletModalVisible, setWalletModalVisible] = useState(false);
  const [walletTarget, setWalletTarget] = useState<User | null>(null);
  const [walletType, setWalletType] = useState<'credit' | 'debit'>('credit');
  const [walletAmount, setWalletAmount] = useState('');
  const [walletReason, setWalletReason] = useState('');
  const [isSavingWallet, setIsSavingWallet] = useState(false);

  const fetchUsers = useCallback(async () => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const session = await getSession();
      setCurrentUserId(session?.userId ?? null);
      setCurrentUsername(session?.username ?? null);

      const [{ data, error }, { data: shopRows, error: shopError }] = await Promise.all([
        supabase
          .from('users')
          .select('id, username, level, first_name, last_name, email, phone, address, avatar_url, created_at')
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
          const role: Role = row.level === 'admin' ? 'admin' : sellerIdSet.has(id) ? 'seller' : 'buyer';
          return {
            id,
            name: [row.first_name, row.last_name].filter(Boolean).join(' ') || row.username,
            first_name: row.first_name || '',
            last_name: row.last_name || '',
            email: row.email || '',
            phone: row.phone || '',
            address: row.address || '',
            avatar_url: row.avatar_url || '',
            level: row.level,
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
    if (activeTab !== 'all') {
      result = result.filter((u) => u.role === activeTab);
    }
    if (searchText.trim()) {
      const q = searchText.toLowerCase();
      result = result.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
    }
    setFiltered(result);
  }, [users, activeTab, searchText]);

  const handleToggleAdmin = (user: User) => {
    const makeAdmin = user.role !== 'admin';

    if (!makeAdmin && currentUserId && String(user.id) === String(currentUserId)) {
      Alert.alert('ไม่สามารถดำเนินการได้', 'คุณไม่สามารถถอดสิทธิ์ Admin ของตัวเองได้');
      return;
    }

    const label = makeAdmin ? 'เปลี่ยนเป็น Admin' : 'ถอดสิทธิ์ Admin';
    Alert.alert(label, `คุณต้องการดำเนินการนี้กับ "${user.name}" ใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ยืนยัน',
        onPress: async () => {
          const newLevel = makeAdmin ? 'admin' : 'user';
          const { data, error } = await supabase
            .from('users')
            .update({ level: newLevel })
            .eq('id', user.id)
            .select('id');

          if (error || !data || data.length === 0) {
            Alert.alert('ผิดพลาด', 'ไม่สำเร็จ — อาจไม่มีสิทธิ์หรือข้อมูลถูกลบไปแล้ว');
            return;
          }

          setUsers((prev) =>
            prev.map((u) =>
              u.id === user.id
                ? { ...u, level: newLevel, role: newLevel === 'admin' ? 'admin' : sellerIds.has(u.id) ? 'seller' : 'buyer' }
                : u
            )
          );
        },
      },
    ]);
  };

  const handleUnavailableAction = (action: 'ban' | 'suspend' | 'restore') => {
    Alert.alert('ฟีเจอร์ยังไม่พร้อม', 'ฟีเจอร์ระงับ/แบนบัญชียังไม่พร้อม (ต้องเพิ่มคอลัมน์ในฐานข้อมูลก่อน)');
  };

  const handleDeleteUser = (user: User) => {
    if (currentUserId && String(user.id) === String(currentUserId)) {
      Alert.alert('ไม่สามารถดำเนินการได้', 'คุณไม่สามารถลบบัญชีของตัวเองได้');
      return;
    }
    if (user.role === 'admin') {
      Alert.alert('ไม่สามารถดำเนินการได้', 'ไม่สามารถลบบัญชีแอดมินคนอื่นได้');
      return;
    }

    Alert.alert(
      'ลบผู้ใช้งาน',
      `คุณต้องการลบ "${user.name}" ออกจากระบบถาวรหรือไม่?\n\nคำเตือน: คำสั่งซื้อ ร้านค้า และประวัติการใช้งานที่เกี่ยวข้องกับบัญชีนี้อาจถูกลบไปด้วย การกระทำนี้ไม่สามารถย้อนกลับได้`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ลบ',
          style: 'destructive',
          onPress: async () => {
            const { data, error } = await supabase.from('users').delete().eq('id', user.id).select('id');
            if (error || !data || data.length === 0) {
              Alert.alert('ผิดพลาด', 'ไม่สำเร็จ — อาจไม่มีสิทธิ์หรือข้อมูลถูกลบไปแล้ว');
              return;
            }
            setUsers((prev) => prev.filter((u) => u.id !== user.id));
          },
        },
      ]
    );
  };

  const showActionSheet = (user: User) => {
    const opts: { text: string; onPress: () => void; style?: 'destructive' | 'cancel' }[] = [];
    opts.push({ text: '⏸ ระงับบัญชีชั่วคราว', onPress: () => handleUnavailableAction('suspend') });
    opts.push({ text: '🚫 แบนบัญชีถาวร', onPress: () => handleUnavailableAction('ban'), style: 'destructive' });
    opts.push({
      text: user.role === 'admin' ? '🛡 ถอดสิทธิ์ Admin' : '🛡 ปรับสิทธิ์เป็น Admin',
      onPress: () => handleToggleAdmin(user),
    });
    opts.push({ text: '🗑 ลบผู้ใช้งานถาวร', onPress: () => handleDeleteUser(user), style: 'destructive' });
    opts.push({ text: 'ยกเลิก', onPress: () => {}, style: 'cancel' });
    Alert.alert(`การจัดการสิทธิ์: ${user.name}`, user.email, opts);
  };

  const openWallet = (user: User) => {
    setWalletTarget(user);
    setWalletType('credit');
    setWalletAmount('');
    setWalletReason('');
    setWalletModalVisible(true);
  };

  const handleWalletAdjust = async () => {
    if (!walletTarget || isSavingWallet) return;
    const amount = parseMoney(walletAmount, { max: 1_000_000 });
    if (amount === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกจำนวนเงินให้ถูกต้อง (ไม่เกิน 1,000,000 บาท)');
      return;
    }

    setIsSavingWallet(true);
    try {
      const { data: newBalance, error } = await supabase.rpc('adjust_wallet_balance', {
        p_user_id: Number(walletTarget.id),
        p_amount: amount,
        p_type: walletType,
        p_reason: walletReason.trim() || (walletType === 'credit' ? 'แอดมินเติมเงิน' : 'แอดมินหักเงิน'),
        p_created_by: `admin:${currentUsername ?? 'unknown'}`,
      });
      if (error) {
        throw new Error(error.message);
      }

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
    setPickedAvatarMime(null);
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
      setPickedAvatarMime(result.assets[0].mimeType ?? null);
    }
  };

  const handleSaveEdit = async () => {
    if (!editTarget || isSaving) return;
    if (!formFirstName.trim() || !formLastName.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกชื่อและนามสกุล');
      return;
    }

    setIsSaving(true);
    try {
      let avatarUrl = editTarget.avatar_url;

      if (pickedAvatarUri) {
        avatarUrl = await uploadLocalFile(pickedAvatarUri, 'avatars', pickedAvatarMime || 'image/jpeg', {
          maxBytes: MAX_IMAGE_BYTES,
        });
      }

      const { data, error } = await supabase
        .from('users')
        .update({
          first_name: formFirstName.trim(),
          last_name: formLastName.trim(),
          email: formEmail.trim() || null,
          phone: formPhone.trim() || null,
          address: formAddress.trim() || null,
          avatar_url: avatarUrl || null,
        })
        .eq('id', editTarget.id)
        .select('id');

      if (error) {
        throw new Error(error.code === '23505' ? 'อีเมลนี้ถูกใช้งานโดยผู้ใช้อื่นแล้ว' : 'บันทึกข้อมูลไม่สำเร็จ');
      }
      if (!data || data.length === 0) {
        throw new Error('ไม่สำเร็จ — อาจไม่มีสิทธิ์หรือข้อมูลถูกลบไปแล้ว');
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
                  </View>
                </View>

                <View className="flex-row items-center" style={{ gap: 8 }}>
                  <TouchableOpacity onPress={() => openWallet(user)} className="w-10 h-10 items-center justify-center">
                    <FontAwesome name="money" size={16} color="#10b981" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => openEdit(user)} className="w-10 h-10 items-center justify-center">
                    <FontAwesome name="pencil" size={15} color="#3b82f6" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => showActionSheet(user)} className="w-10 h-10 items-center justify-center">
                    <FontAwesome name="ellipsis-v" size={16} color="#64748b" />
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
                      source={{ uri: pickedAvatarUri || editTarget?.avatar_url || undefined }}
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
                placeholder="กรอกชื่อ"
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
    </View>
  );
}
