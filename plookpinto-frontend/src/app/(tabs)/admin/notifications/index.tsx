import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { formatDateTime, formatRelativeTime } from '../../../../lib/format';
import { supabase } from '../../../../lib/supabase';

interface NotificationItem {
  id: string;
  user_id: number | null;
  is_broadcast: boolean;
  recipient_name: string;
  recipient_username: string | null;
  recipient_email: string | null;
  category: string;
  title: string;
  detail: string;
  icon: string;
  iconColor: string;
  link_url?: string | null;
  is_read: boolean;
  created_at: string;
}

interface UserOption {
  id: number;
  username: string;
  name: string;
  email: string | null;
}

const CATEGORY_PRESETS = [
  { label: 'แจ้งเตือนรายบุคคล', icon: 'user', color: '#8b5cf6' },
  { label: 'อัปเดตคำสั่งซื้อ', icon: 'shopping-bag', color: '#5b8c4d' },
  { label: 'อัปเดตบริการเติมเงิน', icon: 'credit-card', color: '#3182ce' },
  { label: 'โปรโมชั่น Live', icon: 'video-camera', color: '#e53e3e' },
  { label: 'อัปเดตจากแอพ PlookPinto', icon: 'leaf', color: '#dd6b20' },
  { label: 'ประกาศสำคัญ', icon: 'bullhorn', color: '#dc2626' },
];

const ICON_OPTIONS = [
  'bell',
  'shopping-bag',
  'credit-card',
  'video-camera',
  'leaf',
  'bullhorn',
  'gift',
  'shield',
  'tag',
  'info-circle',
  'star',
  'thumbs-up',
];

const COLOR_OPTIONS = [
  '#5b8c4d', // PlookPinto Green
  '#3182ce', // Blue
  '#8b5cf6', // Purple
  '#e53e3e', // Red
  '#dd6b20', // Orange
  '#f59e0b', // Amber
  '#059669', // Emerald
  '#475569', // Slate
];

type FilterTab = 'all' | 'individual' | 'broadcast';

export default function AdminNotificationsScreen() {
  const router = useRouter();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('all');

  // Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [editTarget, setEditTarget] = useState<NotificationItem | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Form Fields
  const [formTargetType, setFormTargetType] = useState<'broadcast' | 'individual'>('individual');
  const [formSelectedUserId, setFormSelectedUserId] = useState<number | null>(null);
  const [userSearchText, setUserSearchText] = useState('');
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [formCategory, setFormCategory] = useState('แจ้งเตือนรายบุคคล');
  const [formTitle, setFormTitle] = useState('');
  const [formDetail, setFormDetail] = useState('');
  const [formIcon, setFormIcon] = useState('bell');
  const [formIconColor, setFormIconColor] = useState('#8b5cf6');
  const [formLinkUrl, setFormLinkUrl] = useState('');

  // Fetch users & notifications
  const fetchData = async () => {
    try {
      // 1. Fetch Users
      const { data: usersData } = await supabase
        .from('users')
        .select('id, username, first_name, last_name, email')
        .order('id', { ascending: true });

      const mappedUsers: UserOption[] = (usersData || []).map((u: any) => ({
        id: u.id,
        username: u.username,
        name: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username,
        email: u.email || null,
      }));
      setUsers(mappedUsers);

      // 2. Fetch Notifications with users join
      const { data: notifData, error } = await supabase
        .from('notifications')
        .select('id, user_id, category, title, detail, icon, icon_color, link_url, is_read, created_at, users(id, username, first_name, last_name, email)')
        .order('created_at', { ascending: false });

      if (error) throw error;

      if (notifData) {
        const mappedNotifs: NotificationItem[] = notifData.map((row: any) => {
          const u = row.users;
          const isBroadcast = row.user_id === null;
          const rName = isBroadcast
            ? 'ทุกคน (Broadcast)'
            : u
            ? [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || u.username
            : `ผู้ใช้ #${row.user_id}`;

          return {
            id: String(row.id),
            user_id: row.user_id,
            is_broadcast: isBroadcast,
            recipient_name: rName,
            recipient_username: u?.username || null,
            recipient_email: u?.email || null,
            category: row.category || 'อัปเดตระบบ',
            title: row.title,
            detail: row.detail,
            icon: row.icon || 'bell',
            iconColor: row.icon_color || '#5b8c4d',
            link_url: row.link_url,
            is_read: Boolean(row.is_read),
            created_at: row.created_at,
          };
        });
        setNotifications(mappedNotifs);
      }
    } catch (err: any) {
      console.warn('Error fetching notifications:', err.message);
    } finally {
      setIsFetching(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    fetchData();
  };

  // Filtered Notifications
  const filteredNotifications = useMemo(() => {
    let result = notifications;

    if (activeTab === 'individual') {
      result = result.filter((n) => !n.is_broadcast);
    } else if (activeTab === 'broadcast') {
      result = result.filter((n) => n.is_broadcast);
    }

    if (searchText.trim()) {
      const q = searchText.toLowerCase();
      result = result.filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.detail.toLowerCase().includes(q) ||
          n.category.toLowerCase().includes(q) ||
          n.recipient_name.toLowerCase().includes(q) ||
          (n.recipient_username && n.recipient_username.toLowerCase().includes(q))
      );
    }

    return result;
  }, [notifications, activeTab, searchText]);

  // Statistics
  const stats = useMemo(() => {
    const total = notifications.length;
    const individual = notifications.filter((n) => !n.is_broadcast).length;
    const broadcast = notifications.filter((n) => n.is_broadcast).length;
    return { total, individual, broadcast };
  }, [notifications]);

  // Filtered users for dropdown
  const filteredUsers = useMemo(() => {
    if (!userSearchText.trim()) return users;
    const q = userSearchText.toLowerCase();
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        (u.email && u.email.toLowerCase().includes(q))
    );
  }, [users, userSearchText]);

  // Selected User Object
  const selectedUserObj = useMemo(() => {
    return users.find((u) => u.id === formSelectedUserId) || null;
  }, [users, formSelectedUserId]);

  // Open Create Modal
  const openCreateModal = (preselectedUserId?: number) => {
    setEditTarget(null);
    if (preselectedUserId) {
      setFormTargetType('individual');
      setFormSelectedUserId(preselectedUserId);
    } else {
      setFormTargetType('individual');
      setFormSelectedUserId(users[0]?.id || null);
    }
    setUserSearchText('');
    setShowUserDropdown(false);
    setFormCategory('แจ้งเตือนรายบุคคล');
    setFormTitle('');
    setFormDetail('');
    setFormIcon('bell');
    setFormIconColor('#8b5cf6');
    setFormLinkUrl('');
    setModalVisible(true);
  };

  // Open Edit Modal
  const openEditModal = (item: NotificationItem) => {
    setEditTarget(item);
    if (item.is_broadcast) {
      setFormTargetType('broadcast');
      setFormSelectedUserId(null);
    } else {
      setFormTargetType('individual');
      setFormSelectedUserId(item.user_id);
    }
    setUserSearchText('');
    setShowUserDropdown(false);
    setFormCategory(item.category);
    setFormTitle(item.title);
    setFormDetail(item.detail);
    setFormIcon(item.icon);
    setFormIconColor(item.iconColor);
    setFormLinkUrl(item.link_url || '');
    setModalVisible(true);
  };

  // Apply Category Preset
  const handleSelectPreset = (preset: (typeof CATEGORY_PRESETS)[0]) => {
    setFormCategory(preset.label);
    setFormIcon(preset.icon);
    setFormIconColor(preset.color);
  };

  // Save Notification (Create / Edit)
  const handleSave = async () => {
    if (!formTitle.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณาระบุหัวข้อการแจ้งเตือน');
      return;
    }
    if (!formDetail.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณาระบุรายละเอียดข้อความแจ้งเตือน');
      return;
    }
    if (formTargetType === 'individual' && !formSelectedUserId) {
      Alert.alert('แจ้งเตือน', 'กรุณาเลือกผู้ใช้งานที่ต้องการส่งแจ้งเตือนรายบุคคล');
      return;
    }

    setIsSaving(true);
    try {
      const targetUserId = formTargetType === 'individual' ? formSelectedUserId : null;
      const payload = {
        user_id: targetUserId,
        category: formCategory.trim() || (targetUserId ? 'แจ้งเตือนรายบุคคล' : 'อัปเดตระบบ'),
        title: formTitle.trim(),
        detail: formDetail.trim(),
        icon: formIcon,
        icon_color: formIconColor,
        link_url: formLinkUrl.trim() || null,
        updated_at: new Date().toISOString(),
      };

      if (editTarget) {
        // Edit existing notification
        const { error } = await supabase.from('notifications').update(payload).eq('id', editTarget.id);
        if (error) throw error;
        Alert.alert('สำเร็จ', 'แก้ไขข้อมูลการแจ้งเตือนเรียบร้อยแล้ว');
      } else {
        // Create new notification
        const { error } = await supabase.from('notifications').insert([{ ...payload, is_read: false }]);
        if (error) throw error;
        Alert.alert(
          'สำเร็จ',
          targetUserId
            ? `ส่งการแจ้งเตือนรายบุคคลถึงคุณ "${selectedUserObj?.name || 'ผู้ใช้'}" เรียบร้อยแล้ว`
            : 'ส่งการแจ้งเตือนถึงทุกคนในระบบเรียบร้อยแล้ว'
        );
      }

      setModalVisible(false);
      await fetchData();
    } catch (err: any) {
      console.error('Error saving notification:', err);
      Alert.alert('เกิดข้อผิดพลาด', err.message || 'ไม่สามารถบันทึกการแจ้งเตือนได้');
    } finally {
      setIsSaving(false);
    }
  };

  // Delete Notification
  const handleDelete = (item: NotificationItem) => {
    Alert.alert(
      'ยืนยันการลบ',
      `คุณต้องการลบการแจ้งเตือน "${item.title}" ใช่หรือไม่? ผู้รับจะไม่สามารถเห็นการแจ้งเตือนนี้อีกต่อไป`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ลบรายการ',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await supabase.from('notifications').delete().eq('id', item.id);
              if (error) throw error;
              setNotifications((prev) => prev.filter((n) => n.id !== item.id));
              Alert.alert('สำเร็จ', 'ลบการแจ้งเตือนเรียบร้อยแล้ว');
            } catch (err: any) {
              Alert.alert('เกิดข้อผิดพลาด', err.message || 'ไม่สามารถลบได้');
            }
          },
        },
      ]
    );
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      {/* ─── Header ─── */}
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center p-1">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>

        <View className="items-center">
          <Text className="text-base font-ibm-bold text-slate-800">จัดการระบบแจ้งเตือน</Text>
          <Text className="text-[11px] font-ibm text-slate-400">แก้ไขและส่งแจ้งเตือนรายบุคคล/ทุกคน</Text>
        </View>

        <TouchableOpacity
          onPress={() => openCreateModal()}
          className="bg-[#5b8c4d] px-3 py-1.5 rounded-lg flex-row items-center active:opacity-80"
        >
          <FontAwesome name="plus" size={12} color="#ffffff" />
          <Text className="text-xs font-ibm-bold text-white ml-1.5">สร้าง</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#5b8c4d']} />}
      >
        {/* ─── Overview Stats ─── */}
        <View className="px-4 mt-4 flex-row justify-between">
          <View className="bg-white rounded-xl p-3.5 w-[31%] border border-slate-200">
            <View className="flex-row items-center justify-between mb-1">
              <Text className="text-[11px] font-ibm-bold text-slate-500">ทั้งหมด</Text>
              <FontAwesome name="bell-o" size={13} color="#475569" />
            </View>
            <Text className="text-xl font-ibm-bold text-slate-800">{stats.total}</Text>
          </View>

          <View className="bg-white rounded-xl p-3.5 w-[31%] border border-purple-100 bg-purple-50/30">
            <View className="flex-row items-center justify-between mb-1">
              <Text className="text-[11px] font-ibm-bold text-purple-600">รายบุคคล</Text>
              <FontAwesome name="user" size={13} color="#8b5cf6" />
            </View>
            <Text className="text-xl font-ibm-bold text-purple-700">{stats.individual}</Text>
          </View>

          <View className="bg-white rounded-xl p-3.5 w-[31%] border border-blue-100 bg-blue-50/30">
            <View className="flex-row items-center justify-between mb-1">
              <Text className="text-[11px] font-ibm-bold text-blue-600">ทุกคน (All)</Text>
              <FontAwesome name="users" size={13} color="#3182ce" />
            </View>
            <Text className="text-xl font-ibm-bold text-blue-700">{stats.broadcast}</Text>
          </View>
        </View>

        {/* ─── Search Bar ─── */}
        <View className="px-4 mt-4">
          <View className="flex-row items-center bg-white border border-slate-200 rounded-xl px-3 py-2">
            <FontAwesome name="search" size={14} color="#94a3b8" />
            <TextInput
              placeholder="ค้นหาข้อความ, หัวข้อ, หรือชื่อผู้รับ..."
              placeholderTextColor="#94a3b8"
              value={searchText}
              onChangeText={setSearchText}
              className="flex-1 ml-2 text-xs font-ibm text-slate-800 p-0"
            />
            {searchText ? (
              <TouchableOpacity onPress={() => setSearchText('')} className="p-1">
                <FontAwesome name="times-circle" size={14} color="#94a3b8" />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* ─── Filter Tabs ─── */}
        <View className="px-4 mt-3 flex-row">
          <TouchableOpacity
            onPress={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-full mr-2 ${
              activeTab === 'all' ? 'bg-[#5b8c4d]' : 'bg-white border border-slate-200'
            }`}
          >
            <Text className={`text-xs font-ibm-bold ${activeTab === 'all' ? 'text-white' : 'text-slate-600'}`}>
              ทั้งหมด ({stats.total})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveTab('individual')}
            className={`px-3 py-1.5 rounded-full mr-2 ${
              activeTab === 'individual' ? 'bg-[#8b5cf6]' : 'bg-white border border-slate-200'
            }`}
          >
            <Text className={`text-xs font-ibm-bold ${activeTab === 'individual' ? 'text-white' : 'text-slate-600'}`}>
              รายบุคคล ({stats.individual})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveTab('broadcast')}
            className={`px-3 py-1.5 rounded-full ${
              activeTab === 'broadcast' ? 'bg-[#3182ce]' : 'bg-white border border-slate-200'
            }`}
          >
            <Text className={`text-xs font-ibm-bold ${activeTab === 'broadcast' ? 'text-white' : 'text-slate-600'}`}>
              ทุกคน ({stats.broadcast})
            </Text>
          </TouchableOpacity>
        </View>

        {/* ─── Notifications List ─── */}
        <View className="px-4 mt-4">
          {isFetching ? (
            <View className="py-12 items-center justify-center">
              <ActivityIndicator size="small" color="#5b8c4d" />
              <Text className="text-xs font-ibm text-slate-400 mt-2">กำลังโหลดรายการแจ้งเตือน...</Text>
            </View>
          ) : filteredNotifications.length === 0 ? (
            <View className="bg-white rounded-2xl p-8 items-center justify-center border border-slate-200 mt-2">
              <View className="w-16 h-16 rounded-full bg-slate-100 items-center justify-center mb-3">
                <FontAwesome name="bell-slash-o" size={26} color="#94a3b8" />
              </View>
              <Text className="text-sm font-ibm-bold text-slate-700">ไม่พบรายการแจ้งเตือน</Text>
              <Text className="text-xs font-ibm text-slate-400 text-center mt-1">
                {searchText ? 'ไม่พบข้อความที่ตรงกับการค้นหา' : 'คุณยังไม่ได้สร้างการแจ้งเตือนในระบบ'}
              </Text>
              <TouchableOpacity
                onPress={() => openCreateModal()}
                className="mt-4 bg-[#5b8c4d] px-4 py-2 rounded-xl flex-row items-center"
              >
                <FontAwesome name="plus" size={12} color="#ffffff" />
                <Text className="text-xs font-ibm-bold text-white ml-2">สร้างการแจ้งเตือนใหม่</Text>
              </TouchableOpacity>
            </View>
          ) : (
            filteredNotifications.map((noti) => (
              <View
                key={noti.id}
                className="bg-white rounded-2xl p-4 mb-3 border border-slate-200 shadow-sm"
              >
                {/* Header Row: Target & Category & Actions */}
                <View className="flex-row items-center justify-between pb-3 border-b border-slate-100 mb-3">
                  {/* Recipient Badge */}
                  <View className="flex-row items-center flex-1 pr-2">
                    {noti.is_broadcast ? (
                      <View className="flex-row items-center bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-full">
                        <FontAwesome name="users" size={11} color="#2563eb" />
                        <Text className="text-[11px] font-ibm-bold text-blue-700 ml-1.5">
                          ส่งถึงทุกคน (Broadcast)
                        </Text>
                      </View>
                    ) : (
                      <View className="flex-row items-center bg-purple-50 border border-purple-200 px-2.5 py-1 rounded-full flex-shrink">
                        <FontAwesome name="user" size={11} color="#7c3aed" />
                        <Text className="text-[11px] font-ibm-bold text-purple-700 ml-1.5" numberOfLines={1}>
                          รายบุคคล: {noti.recipient_name}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Actions: Edit & Delete */}
                  <View className="flex-row items-center">
                    <TouchableOpacity
                      onPress={() => openEditModal(noti)}
                      className="p-1.5 bg-slate-100 rounded-lg mr-2 active:bg-slate-200"
                    >
                      <FontAwesome name="pencil" size={12} color="#475569" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDelete(noti)}
                      className="p-1.5 bg-red-50 rounded-lg active:bg-red-100"
                    >
                      <FontAwesome name="trash" size={12} color="#ef4444" />
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Body Row: Icon + Content */}
                <View className="flex-row items-start">
                  <View
                    style={{ backgroundColor: `${noti.iconColor}15` }}
                    className="w-10 h-10 rounded-xl items-center justify-center mr-3 mt-0.5"
                  >
                    <FontAwesome name={noti.icon as any} size={16} color={noti.iconColor} />
                  </View>

                  <View className="flex-1">
                    <View className="flex-row items-center justify-between mb-1">
                      <Text style={{ color: noti.iconColor }} className="text-[11px] font-ibm-bold">
                        {noti.category}
                      </Text>
                      <Text className="text-[10px] font-ibm text-slate-400">
                        {formatRelativeTime(noti.created_at)}
                      </Text>
                    </View>

                    <Text className="text-sm font-ibm-bold text-slate-800 mb-1 leading-5">{noti.title}</Text>
                    <Text className="text-xs font-ibm text-slate-500 leading-4">{noti.detail}</Text>

                    {/* Metadata Footer */}
                    <View className="flex-row items-center justify-between mt-3 pt-2 border-t border-slate-50">
                      <Text className="text-[10px] font-ibm text-slate-400">
                        สร้างเมื่อ: {formatDateTime(noti.created_at)}
                      </Text>

                      {!noti.is_broadcast && (
                        <View className="flex-row items-center">
                          <View
                            className={`w-2 h-2 rounded-full mr-1.5 ${
                              noti.is_read ? 'bg-slate-300' : 'bg-emerald-500'
                            }`}
                          />
                          <Text
                            className={`text-[10px] font-ibm-bold ${
                              noti.is_read ? 'text-slate-400' : 'text-emerald-600'
                            }`}
                          >
                            {noti.is_read ? 'อ่านแล้ว' : 'ยังไม่อ่าน'}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* ─── Create / Edit Modal ─── */}
      <Modal visible={modalVisible} transparent animationType="slide">
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-white rounded-t-3xl max-h-[90%] p-5 pb-8">
            {/* Modal Header */}
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100">
              <View className="flex-row items-center">
                <View className="w-8 h-8 rounded-lg bg-[#5b8c4d]/10 items-center justify-center mr-2.5">
                  <FontAwesome name={editTarget ? 'pencil' : 'bell'} size={15} color="#5b8c4d" />
                </View>
                <Text className="text-base font-ibm-bold text-slate-800">
                  {editTarget ? 'แก้ไขการแจ้งเตือน' : 'สร้างการแจ้งเตือนใหม่'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setModalVisible(false)} className="p-1">
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} className="mt-3">
              {/* 1. Target Audience Switcher */}
              <Text className="text-xs font-ibm-bold text-slate-700 mb-2">กลุ่มเป้าหมายผู้รับ</Text>
              <View className="flex-row bg-slate-100 p-1 rounded-xl mb-4">
                <TouchableOpacity
                  onPress={() => {
                    setFormTargetType('individual');
                    if (!formSelectedUserId && users.length > 0) {
                      setFormSelectedUserId(users[0].id);
                    }
                  }}
                  className={`flex-1 py-2 rounded-lg flex-row items-center justify-center ${
                    formTargetType === 'individual' ? 'bg-white shadow-sm' : ''
                  }`}
                >
                  <FontAwesome
                    name="user"
                    size={12}
                    color={formTargetType === 'individual' ? '#8b5cf6' : '#64748b'}
                  />
                  <Text
                    className={`text-xs ml-1.5 font-ibm-bold ${
                      formTargetType === 'individual' ? 'text-purple-700' : 'text-slate-500'
                    }`}
                  >
                    ระบุรายบุคคล
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    setFormTargetType('broadcast');
                    setFormSelectedUserId(null);
                  }}
                  className={`flex-1 py-2 rounded-lg flex-row items-center justify-center ${
                    formTargetType === 'broadcast' ? 'bg-white shadow-sm' : ''
                  }`}
                >
                  <FontAwesome
                    name="users"
                    size={12}
                    color={formTargetType === 'broadcast' ? '#3182ce' : '#64748b'}
                  />
                  <Text
                    className={`text-xs ml-1.5 font-ibm-bold ${
                      formTargetType === 'broadcast' ? 'text-blue-700' : 'text-slate-500'
                    }`}
                  >
                    ทุกคนในระบบ (Broadcast)
                  </Text>
                </TouchableOpacity>
              </View>

              {/* 2. Select Individual User (If Target = Individual) */}
              {formTargetType === 'individual' && (
                <View className="mb-4">
                  <Text className="text-xs font-ibm-bold text-slate-700 mb-1.5">
                    เลือกผู้ใช้งานที่ต้องการส่งแจ้งเตือน:
                  </Text>

                  {/* Selected User Display / Trigger */}
                  <TouchableOpacity
                    onPress={() => setShowUserDropdown(!showUserDropdown)}
                    className="border border-purple-200 bg-purple-50/40 rounded-xl p-3 flex-row items-center justify-between"
                  >
                    <View className="flex-row items-center flex-1 pr-2">
                      <View className="w-8 h-8 rounded-full bg-purple-200 items-center justify-center mr-2.5">
                        <FontAwesome name="user" size={13} color="#7c3aed" />
                      </View>
                      <View className="flex-1">
                        <Text className="text-xs font-ibm-bold text-slate-800" numberOfLines={1}>
                          {selectedUserObj ? selectedUserObj.name : 'กดเพื่อเลือกผู้ใช้งาน'}
                        </Text>
                        <Text className="text-[10px] font-ibm text-slate-500">
                          {selectedUserObj
                            ? `@${selectedUserObj.username} ${
                                selectedUserObj.email ? `• ${selectedUserObj.email}` : ''
                              }`
                            : 'แตะที่นี่เพื่อค้นหาและเลือกผู้รับ'}
                        </Text>
                      </View>
                    </View>
                    <FontAwesome name={showUserDropdown ? 'chevron-up' : 'chevron-down'} size={12} color="#7c3aed" />
                  </TouchableOpacity>

                  {/* User Selection List Dropdown */}
                  {showUserDropdown && (
                    <View className="mt-2 border border-slate-200 rounded-xl bg-white p-2 shadow-md max-h-56">
                      <View className="flex-row items-center bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 mb-2">
                        <FontAwesome name="search" size={12} color="#94a3b8" />
                        <TextInput
                          placeholder="ค้นหาชื่อ, username หรือ email..."
                          placeholderTextColor="#94a3b8"
                          value={userSearchText}
                          onChangeText={setUserSearchText}
                          className="flex-1 ml-2 text-xs font-ibm text-slate-800 p-0"
                        />
                      </View>

                      <ScrollView nestedScrollEnabled className="max-h-40">
                        {filteredUsers.length === 0 ? (
                          <Text className="text-xs font-ibm text-slate-400 text-center py-3">
                            ไม่พบบัญชีผู้ใช้ที่ค้นหา
                          </Text>
                        ) : (
                          filteredUsers.map((u) => {
                            const isSelected = formSelectedUserId === u.id;
                            return (
                              <TouchableOpacity
                                key={u.id}
                                onPress={() => {
                                  setFormSelectedUserId(u.id);
                                  setShowUserDropdown(false);
                                }}
                                className={`flex-row items-center p-2 rounded-lg mb-1 ${
                                  isSelected ? 'bg-purple-100' : 'active:bg-slate-100'
                                }`}
                              >
                                <View
                                  className={`w-7 h-7 rounded-full items-center justify-center mr-2 ${
                                    isSelected ? 'bg-purple-600' : 'bg-slate-200'
                                  }`}
                                >
                                  <FontAwesome
                                    name="user"
                                    size={11}
                                    color={isSelected ? '#ffffff' : '#64748b'}
                                  />
                                </View>
                                <View className="flex-1">
                                  <Text
                                    className={`text-xs ${
                                      isSelected ? 'font-ibm-bold text-purple-900' : 'font-ibm text-slate-800'
                                    }`}
                                  >
                                    {u.name} (@{u.username})
                                  </Text>
                                  {u.email ? (
                                    <Text className="text-[10px] font-ibm text-slate-400">{u.email}</Text>
                                  ) : null}
                                </View>
                                {isSelected && <FontAwesome name="check" size={12} color="#7c3aed" />}
                              </TouchableOpacity>
                            );
                          })
                        )}
                      </ScrollView>
                    </View>
                  )}
                </View>
              )}

              {/* 3. Category Presets & Input */}
              <Text className="text-xs font-ibm-bold text-slate-700 mb-1.5">หมวดหมู่การแจ้งเตือน</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-2.5">
                {CATEGORY_PRESETS.map((preset) => {
                  const isSelected = formCategory === preset.label;
                  return (
                    <TouchableOpacity
                      key={preset.label}
                      onPress={() => handleSelectPreset(preset)}
                      className={`px-3 py-1.5 rounded-full mr-2 flex-row items-center border ${
                        isSelected
                          ? 'border-emerald-600 bg-emerald-50'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <FontAwesome
                        name={preset.icon as any}
                        size={11}
                        color={isSelected ? '#059669' : '#64748b'}
                      />
                      <Text
                        className={`text-xs ml-1.5 ${
                          isSelected ? 'font-ibm-bold text-emerald-800' : 'font-ibm text-slate-600'
                        }`}
                      >
                        {preset.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <TextInput
                placeholder="หรือระบุหมวดหมู่เอง..."
                placeholderTextColor="#94a3b8"
                value={formCategory}
                onChangeText={setFormCategory}
                className="border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800 mb-4 bg-slate-50"
              />

              {/* 4. Icon & Color Picker */}
              <View className="flex-row justify-between mb-4">
                {/* Icon Selection */}
                <View className="w-[58%]">
                  <Text className="text-xs font-ibm-bold text-slate-700 mb-1.5">ไอคอน</Text>
                  <View className="flex-row flex-wrap border border-slate-200 rounded-xl p-2 bg-slate-50">
                    {ICON_OPTIONS.map((ic) => {
                      const isSelected = formIcon === ic;
                      return (
                        <TouchableOpacity
                          key={ic}
                          onPress={() => setFormIcon(ic)}
                          className={`w-8 h-8 rounded-lg items-center justify-center m-1 ${
                            isSelected ? 'bg-[#5b8c4d]' : 'bg-white border border-slate-200'
                          }`}
                        >
                          <FontAwesome
                            name={ic as any}
                            size={14}
                            color={isSelected ? '#ffffff' : '#64748b'}
                          />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Color Selection */}
                <View className="w-[38%]">
                  <Text className="text-xs font-ibm-bold text-slate-700 mb-1.5">สีไอคอน</Text>
                  <View className="flex-row flex-wrap border border-slate-200 rounded-xl p-2 bg-slate-50">
                    {COLOR_OPTIONS.map((clr) => {
                      const isSelected = formIconColor === clr;
                      return (
                        <TouchableOpacity
                          key={clr}
                          onPress={() => setFormIconColor(clr)}
                          style={{ backgroundColor: clr }}
                          className={`w-7 h-7 rounded-full m-1 items-center justify-center ${
                            isSelected ? 'border-2 border-white ring-2 ring-slate-800' : ''
                          }`}
                        >
                          {isSelected && <FontAwesome name="check" size={11} color="#ffffff" />}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>

              {/* 5. Title & Detail */}
              <Text className="text-xs font-ibm-bold text-slate-700 mb-1.5">
                หัวข้อการแจ้งเตือน <Text className="text-red-500">*</Text>
              </Text>
              <TextInput
                placeholder="เช่น คำสั่งซื้อสำเร็จแล้ว, แจ้งเตือนสิทธิพิเศษ"
                placeholderTextColor="#94a3b8"
                value={formTitle}
                onChangeText={setFormTitle}
                className="border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800 mb-3"
              />

              <Text className="text-xs font-ibm-bold text-slate-700 mb-1.5">
                รายละเอียดข้อความ <Text className="text-red-500">*</Text>
              </Text>
              <TextInput
                placeholder="ระบุข้อความแจ้งเตือนที่ต้องการให้ผู้ใช้เห็น..."
                placeholderTextColor="#94a3b8"
                value={formDetail}
                onChangeText={setFormDetail}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                className="border border-slate-200 rounded-xl px-3 py-2 text-xs font-ibm text-slate-800 mb-4 min-h-[75px]"
              />

              {/* 6. Live Preview */}
              <Text className="text-xs font-ibm-bold text-slate-700 mb-1.5">
                ตัวอย่างการแสดงผล (Preview ในแอพของผู้ใช้)
              </Text>
              <View className="bg-white border border-slate-200 rounded-xl p-3.5 flex-row items-start mb-5 shadow-xs">
                <View
                  style={{ backgroundColor: `${formIconColor}15` }}
                  className="w-10 h-10 rounded-xl items-center justify-center mr-3 mt-0.5"
                >
                  <FontAwesome name={formIcon as any} size={16} color={formIconColor} />
                </View>
                <View className="flex-1">
                  <View className="flex-row items-center justify-between mb-0.5">
                    <Text style={{ color: formIconColor }} className="text-[10px] font-ibm-bold uppercase">
                      {formCategory || 'หมวดหมู่'}
                    </Text>
                    <Text className="text-[10px] font-ibm text-slate-400">เมื่อสักครู่</Text>
                  </View>
                  <Text className="text-xs font-ibm-bold text-slate-800 mb-0.5">
                    {formTitle || '(ยังไม่ได้ระบุหัวข้อ)'}
                  </Text>
                  <Text className="text-[11px] font-ibm text-slate-500" numberOfLines={2}>
                    {formDetail || '(ยังไม่ได้ระบุข้อความ)'}
                  </Text>
                </View>
              </View>

              {/* Submit Buttons */}
              <View className="flex-row items-center justify-end">
                <TouchableOpacity
                  onPress={() => setModalVisible(false)}
                  disabled={isSaving}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 mr-2 active:bg-slate-50"
                >
                  <Text className="text-xs font-ibm-bold text-slate-600">ยกเลิก</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleSave}
                  disabled={isSaving}
                  className="bg-[#5b8c4d] px-5 py-2.5 rounded-xl flex-row items-center active:opacity-80"
                >
                  {isSaving && <ActivityIndicator size="small" color="#ffffff" className="mr-2" />}
                  <FontAwesome name={editTarget ? 'save' : 'paper-plane'} size={12} color="#ffffff" />
                  <Text className="text-xs font-ibm-bold text-white ml-2">
                    {editTarget ? 'บันทึกการแก้ไข' : formTargetType === 'individual' ? 'ส่งแจ้งเตือนรายบุคคล' : 'ส่งแจ้งเตือนทุกคน'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
