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
import { useAuth } from '../../../../context/AuthContext';
import { ApiError, callRpc } from '../../../../lib/api/core';
import { adminSetUserPhone } from '../../../../lib/api/profile';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase, uploadPublicFile } from '../../../../lib/supabase';
import { isValidThaiPhone } from '../../../../lib/validate';

type Role = 'buyer' | 'seller' | 'staff' | 'admin';
// The server has one non-active state (`users.status`: 'active' | 'suspended'); there is no separate ban.
type Status = 'active' | 'suspended';

/** Thai text for the machine codes raised by `admin_set_user_level` / `admin_set_user_status` (WP-3/WP-4). */
const USER_ACTION_ERROR_TH: Record<string, string> = {
  SELF_LEVEL_CHANGE: 'ไม่สามารถเปลี่ยนสิทธิ์ของบัญชีตนเองได้',
  LAST_ADMIN: 'ต้องมีผู้ดูแลระบบที่ใช้งานอยู่อย่างน้อยหนึ่งคนเสมอ ไม่สามารถลดสิทธิ์คนสุดท้ายได้',
  CANNOT_CHANGE_SELF: 'ไม่สามารถเปลี่ยนสถานะบัญชีของตัวเองได้',
  NOT_FOUND: 'ไม่พบผู้ใช้งานนี้',
};

function userActionErrorMessage(error: unknown): string {
  if (error instanceof ApiError && USER_ACTION_ERROR_TH[error.code]) return USER_ACTION_ERROR_TH[error.code];
  return toThaiMessage(error);
}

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

const ROLE_LABELS: Record<Role, string> = { buyer: 'ผู้ซื้อ', seller: 'ผู้ขาย', staff: 'เจ้าหน้าที่จุดรับ (Staff)', admin: 'แอดมิน' };
const ROLE_COLORS: Record<Role, string> = { buyer: '#3b82f6', seller: '#8b5cf6', staff: '#0891b2', admin: '#f59e0b' };
const STATUS_LABELS: Record<Status, string> = { active: 'ปกติ', suspended: 'ระงับ' };
const STATUS_COLORS: Record<Status, string> = { active: '#10b981', suspended: '#f59e0b' };

type FilterTab = 'all' | 'buyer' | 'seller' | 'staff' | 'suspended';

const TABS: { key: FilterTab; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'buyer', label: 'ผู้ซื้อ' },
  { key: 'seller', label: 'ผู้ขาย' },
  { key: 'staff', label: 'เจ้าหน้าที่' },
  { key: 'suspended', label: 'ระงับบัญชี' },
];

export default function AdminUsersScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [filtered, setFiltered] = useState<User[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('all');

  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editTarget, setEditTarget] = useState<User | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formFirstName, setFormFirstName] = useState('');
  const [formLastName, setFormLastName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [pickedAvatarUri, setPickedAvatarUri] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const { data, error } = await supabase
          .from('users')
          .select('id, username, level, status, first_name, last_name, email, phone, address, avatar_url, created_at')
          .order('created_at', { ascending: false });

        if (error || !data) throw error ?? new Error('no data');
        setLoadError(false);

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
            role: row.level === 'admin' ? 'admin' : row.level === 'staff' ? 'staff' : 'buyer',
            status: row.status === 'suspended' ? 'suspended' : 'active',
            created_at: String(row.created_at).slice(0, 10),
          }))
        );
      } catch {
        // no fake rows: mock ids collided with real users, so show an error instead
        setUsers([]);
        setLoadError(true);
      } finally {
        setIsFetching(false);
      }
    })();
  }, [reloadKey]);

  useEffect(() => {
    let result = users;
    if (activeTab !== 'all') {
      if (activeTab === 'suspended') {
        result = result.filter((u) => u.status === 'suspended');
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

  const isSelf = (user: User) => !!profile && String(profile.id) === user.id;

  const handleAction = (user: User, action: 'suspend' | 'restore' | 'make_admin' | 'make_staff') => {
    const labels = { suspend: 'ระงับผู้ใช้นี้', restore: 'ปลดระงับผู้ใช้', make_admin: 'เปลี่ยนเป็น Admin', make_staff: 'เปลี่ยนเป็นเจ้าหน้าที่จุดรับ (Staff)' };
    Alert.alert(labels[action], `คุณต้องการดำเนินการนี้กับ "${user.name}" ใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ยืนยัน',
        style: action === 'suspend' ? 'destructive' : 'default',
        onPress: async () => {
          try {
            if (action === 'make_admin' || action === 'make_staff') {
              const newRole: Role = action === 'make_admin' ? 'admin' : 'staff';
              // the server rejects self-change (SELF_LEVEL_CHANGE) and demoting the last admin (LAST_ADMIN)
              await callRpc('admin_set_user_level', { p_target_user_id: Number(user.id), p_level: newRole });
              setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, role: newRole } : u)));
            } else {
              const newStatus: Status = action === 'suspend' ? 'suspended' : 'active';
              // suspend also revokes the user's sessions and trusted devices on the server
              await callRpc('admin_set_user_status', { p_user_id: Number(user.id), p_status: newStatus });
              setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, status: newStatus } : u)));
            }
          } catch (error) {
            Alert.alert('ผิดพลาด', userActionErrorMessage(error));
          }
        },
      },
    ]);
  };

  const showActionSheet = (user: User) => {
    if (isSelf(user)) {
      Alert.alert('ไม่สามารถดำเนินการได้', 'ไม่สามารถเปลี่ยนสถานะหรือสิทธิ์ของบัญชีตนเองได้');
      return;
    }
    const opts: { text: string; onPress: () => void; style?: 'destructive' | 'cancel' }[] = [];
    if (user.status !== 'active') opts.push({ text: '✅ ปลดระงับให้ใช้งานได้ปกติ', onPress: () => handleAction(user, 'restore') });
    if (user.status === 'active') opts.push({ text: '⏸ ระงับบัญชี', onPress: () => handleAction(user, 'suspend'), style: 'destructive' });
    if (user.role !== 'admin') opts.push({ text: '🛡 ปรับสิทธิ์เป็น Admin', onPress: () => handleAction(user, 'make_admin') });
    if (user.role !== 'staff' && user.role !== 'admin') opts.push({ text: '🏫 ปรับสิทธิ์เป็นเจ้าหน้าที่จุดรับ (Staff)', onPress: () => handleAction(user, 'make_staff') });
    opts.push({ text: 'ยกเลิก', onPress: () => {}, style: 'cancel' });
    Alert.alert(`การจัดการสิทธิ์: ${user.name}`, user.email, opts);
  };

  const openEdit = (user: User) => {
    setEditTarget(user);
    setFormFirstName(user.first_name);
    setFormLastName(user.last_name);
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
    if (formPhone.trim() && !isValidThaiPhone(formPhone.trim())) {
      Alert.alert('ข้อผิดพลาด', 'เบอร์โทรศัพท์ต้องเป็นตัวเลข 9-10 หลัก ขึ้นต้นด้วย 0');
      return;
    }

    setIsSaving(true);
    try {
      let avatarUrl = editTarget.avatar_url;

      if (pickedAvatarUri) {
        const uploaded = await uploadPublicFile(pickedAvatarUri, 'public-media', 'avatars', 'image/jpeg');
        avatarUrl = uploaded.publicUrl;
      }

      // phone is not in the users UPDATE grant (cutover): admins change it through the RPC.
      const { data: updated, error } = await supabase
        .from('users')
        .update({
          first_name: formFirstName.trim(),
          last_name: formLastName.trim(),
          address: formAddress.trim() || null,
          avatar_url: avatarUrl || null,
        })
        .eq('id', editTarget.id)
        .select('id')
        .maybeSingle();

      if (error) {
        throw new Error('บันทึกข้อมูลไม่สำเร็จ');
      }
      if (!updated) throw new Error('ไม่พบผู้ใช้งานนี้ ไม่สามารถบันทึกได้');

      const phoneChanged = formPhone.trim() !== (editTarget.phone ?? '').trim();
      const savedPhone = phoneChanged
        ? (await adminSetUserPhone(Number(editTarget.id), formPhone.trim())).phone ?? ''
        : editTarget.phone;

      const newName = [formFirstName.trim(), formLastName.trim()].filter(Boolean).join(' ');

      setUsers((prev) =>
        prev.map((u) =>
          u.id === editTarget.id
            ? {
                ...u,
                name: newName,
                first_name: formFirstName.trim(),
                last_name: formLastName.trim(),
                phone: savedPhone,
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
      <View className="flex-1 bg-[#f8fafc] items-center justify-center px-6">
        <Text className="font-ibm-bold text-slate-600 text-sm text-center">โหลดรายชื่อสมาชิกไม่สำเร็จ</Text>
        <TouchableOpacity
          onPress={() => {
            setIsFetching(true);
            setReloadKey((k) => k + 1);
          }}
          className="mt-4 bg-[#5b8c4d] px-6 py-2.5 rounded-xl"
        >
          <Text className="font-ibm-bold text-white text-sm">ลองอีกครั้ง</Text>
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

                <View className="flex-row items-center" style={{ gap: 8 }}>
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

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">อีเมล (เปลี่ยนไม่ได้จากหน้านี้)</Text>
              <Text className="bg-slate-100 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-500 mb-4">
                {editTarget?.email || 'ไม่มีอีเมล'}
              </Text>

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
    </View>
  );
}
