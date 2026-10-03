import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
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
import { supabase } from '../../../../lib/supabase';

type ShopStatus = 'pending' | 'approved' | 'rejected';

interface ShopRequest {
  id: string;
  shop_name: string;
  owner_name: string;
  owner_email: string;
  category: string;
  submitted_at: string;
  status: ShopStatus;
  reason?: string;
}

type TabKey = ShopStatus | 'all';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'pending', label: 'รออนุมัติ' },
  { key: 'approved', label: 'อนุมัติแล้ว' },
  { key: 'rejected', label: 'ปฏิเสธ' },
];

const STATUS_STYLES: Record<ShopStatus, { label: string; textColor: string; bgColor: string }> = {
  pending:  { label: 'รออนุมัติ',   textColor: '#d97706', bgColor: '#fef9ee' },
  approved: { label: 'อนุมัติแล้ว', textColor: '#059669', bgColor: '#f0fdf4' },
  rejected: { label: 'ปฏิเสธ',      textColor: '#dc2626', bgColor: '#fff1f2' },
};

export default function AdminApproveShopsScreen() {
  const router = useRouter();
  const [shops, setShops] = useState<ShopRequest[]>([]);
  const [filtered, setFiltered] = useState<ShopRequest[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('pending');
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const [rejectModalVisible, setRejectModalVisible] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<ShopRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const fetchShops = useCallback(async () => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const { data, error } = await supabase
        .from('shops')
        .select('id, shop_name, category, status, reason, created_at, users(username, first_name, last_name, email)')
        .order('created_at', { ascending: false });

      if (error) throw error;

      setShops(
        (data ?? []).map((row: any) => ({
          id: String(row.id),
          shop_name: row.shop_name,
          owner_name:
            [row.users?.first_name, row.users?.last_name].filter(Boolean).join(' ') ||
            row.users?.username ||
            'ไม่ทราบชื่อ',
          owner_email: row.users?.email || '',
          category: row.category || 'ไม่ระบุหมวดหมู่',
          submitted_at: String(row.created_at).slice(0, 10),
          status: row.status,
          reason: row.reason || undefined,
        }))
      );
    } catch {
      setShops([]);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchShops();
  }, [fetchShops]);

  useEffect(() => {
    setFiltered(activeTab === 'all' ? shops : shops.filter((s) => s.status === activeTab));
  }, [shops, activeTab]);

  const pendingCount = shops.filter((s) => s.status === 'pending').length;

  const applyDecision = async (shop: ShopRequest, decision: 'approved' | 'rejected', reason?: string) => {
    setLoadingId(shop.id);
    try {
      const { data, error } = await supabase
        .from('shops')
        .update({ status: decision, reason: decision === 'rejected' ? reason || null : null })
        .eq('id', shop.id)
        .select('id');

      if (error || !data || data.length === 0) {
        Alert.alert('ข้อผิดพลาด', 'ไม่สำเร็จ — อาจไม่มีสิทธิ์หรือข้อมูลถูกลบไปแล้ว');
        return;
      }

      setShops((prev) => prev.map((s) => (s.id === shop.id ? { ...s, status: decision, reason } : s)));
      Alert.alert('สำเร็จ', decision === 'approved' ? 'อนุมัติร้านค้าเรียบร้อยแล้ว' : 'ส่งการปฏิเสธแล้ว');
    } catch {
      Alert.alert('ข้อผิดพลาด', 'ไม่สามารถดำเนินการได้');
    } finally {
      setLoadingId(null);
    }
  };

  const openRejectModal = (shop: ShopRequest) => {
    setRejectTarget(shop);
    setRejectReason('');
    setRejectModalVisible(true);
  };

  const confirmReject = async () => {
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณาระบุเหตุผลการปฏิเสธ');
      return;
    }
    setRejectModalVisible(false);
    await applyDecision(rejectTarget, 'rejected', rejectReason.trim());
    setRejectTarget(null);
  };

  const handleDecision = (shop: ShopRequest, decision: 'approved' | 'rejected') => {
    if (decision === 'rejected') {
      openRejectModal(shop);
    } else {
      Alert.alert('อนุมัติร้านค้า', `คุณต้องการอนุมัติร้าน "${shop.shop_name}" ใช่หรือไม่?`, [
        { text: 'ยกเลิก', style: 'cancel' },
        { text: 'อนุมัติ', onPress: () => applyDecision(shop, 'approved') },
      ]);
    }
  };

  const handleReconsider = async (shop: ShopRequest) => {
    setLoadingId(shop.id);
    try {
      const { data, error } = await supabase
        .from('shops')
        .update({ status: 'pending', reason: null })
        .eq('id', shop.id)
        .select('id');

      if (error || !data || data.length === 0) {
        Alert.alert('ข้อผิดพลาด', 'ไม่สำเร็จ — อาจไม่มีสิทธิ์หรือข้อมูลถูกลบไปแล้ว');
        return;
      }

      setShops((prev) => prev.map((s) => (s.id === shop.id ? { ...s, status: 'pending', reason: undefined } : s)));
    } catch {
      Alert.alert('ข้อผิดพลาด', 'ไม่สามารถดำเนินการได้');
    } finally {
      setLoadingId(null);
    }
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center">
        <ActivityIndicator size="large" color="#fbbf24" />
        <Text className="font-ibm text-xs text-slate-400 mt-4 tracking-wide">กำลังโหลดคำขอร้านค้า...</Text>
      </View>
    );
  }

  if (loadError) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center px-8">
        <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
        <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดคำขอร้านค้าไม่สำเร็จ</Text>
        <Text className="font-ibm text-xs text-slate-400 mt-1 text-center">กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่</Text>
        <TouchableOpacity onPress={fetchShops} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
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
          <FontAwesome name="check-square-o" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-lg text-slate-800 ml-2 tracking-wide">อนุมัติร้านค้า</Text>
        </View>
        {pendingCount > 0 ? (
          <View className="bg-[#e2edd9] rounded-xl px-2.5 py-1 items-center justify-center">
            <Text className="font-ibm-bold text-[10px] text-[#5b8c4d]">{pendingCount} รายการ</Text>
          </View>
        ) : (
          <View style={{ width: 60 }} />
        )}
      </View>

      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12, paddingTop: 16 }}
        >
          {TABS.map((tab) => {
            const count = tab.key === 'all' ? shops.length : shops.filter((s) => s.status === tab.key).length;
            const isActive = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                onPress={() => setActiveTab(tab.key)}
                style={{ marginRight: 10 }}
                className={`px-5 py-2 rounded-full border flex-row items-center ${
                  isActive ? 'bg-amber-400 border-amber-400' : 'bg-white border-slate-200'
                }`}
              >
                <Text className={`font-ibm-bold text-xs ${isActive ? 'text-slate-900' : 'text-slate-500'}`}>
                  {tab.label}
                </Text>
                <View
                  style={{ marginLeft: 6 }}
                  className={`rounded-full px-1.5 py-0.5 ${isActive ? 'bg-white/40' : 'bg-slate-100'}`}
                >
                  <Text className={`font-ibm-bold text-[10px] ${isActive ? 'text-slate-900' : 'text-slate-500'}`}>
                    {count}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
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
              <FontAwesome name="inbox" size={28} color="#94a3b8" />
            </View>
            <Text className="font-ibm-bold text-base text-slate-600">ไม่มีคำขอในหมวดหมู่นี้</Text>
            <Text className="font-ibm text-xs text-slate-400 mt-1">รายการร้านค้าที่รอการพิจารณาจะแสดงที่นี่</Text>
          </View>
        ) : (
          filtered.map((shop) => {
            const s = STATUS_STYLES[shop.status];
            const loading = loadingId === shop.id;
            return (
              <View key={shop.id} className="bg-white rounded-xl border border-slate-200 mb-4 overflow-hidden">
                <View className="p-4 flex-row items-start">
                  <View className="mr-4">
                    <FontAwesome name="shopping-bag" size={24} color="#6366f1" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View className="flex-row items-start justify-between mb-1">
                      <Text className="font-ibm-bold text-base text-slate-800 flex-1 mr-2" numberOfLines={1}>
                        {shop.shop_name}
                      </Text>
                      <View
                        style={{
                          backgroundColor: s.bgColor,
                          borderRadius: 8,
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          alignSelf: 'flex-start',
                        }}
                      >
                        <Text className="font-ibm-bold" style={{ color: s.textColor, fontSize: 10 }}>
                          {s.label}
                        </Text>
                      </View>
                    </View>
                    <Text className="font-ibm text-xs text-slate-500">โดย: {shop.owner_name}</Text>
                    <Text className="font-ibm text-xs text-slate-400 mb-2">{shop.owner_email}</Text>

                    <View className="flex-row items-center flex-wrap">
                      <View className="flex-row items-center bg-slate-50 px-2 py-1 rounded-xl mr-2 mb-1">
                        <FontAwesome name="tag" size={10} color="#64748b" />
                        <Text className="font-ibm text-[10px] text-slate-500 ml-1.5">{shop.category}</Text>
                      </View>
                      <View className="flex-row items-center bg-slate-50 px-2 py-1 rounded-xl mb-1">
                        <FontAwesome name="calendar" size={10} color="#64748b" />
                        <Text className="font-ibm text-[10px] text-slate-500 ml-1.5">{shop.submitted_at}</Text>
                      </View>
                    </View>
                  </View>
                </View>

                {shop.status === 'rejected' && shop.reason && (
                  <View className="mx-4 mb-4 bg-red-50 border border-red-100 rounded-xl p-3">
                    <Text className="font-ibm-bold text-[10px] text-red-500">เหตุผลที่ไม่อนุมัติ:</Text>
                    <Text className="font-ibm text-xs text-red-400 mt-1">{shop.reason}</Text>
                  </View>
                )}

                {shop.status === 'pending' && (
                  <View className="px-4 pb-4 pt-1 flex-row">
                    <TouchableOpacity
                      onPress={() => handleDecision(shop, 'rejected')}
                      disabled={loading}
                      className="flex-1 bg-red-50 border border-red-100 py-3 rounded-xl mr-2 flex-row items-center justify-center"
                    >
                      {loading ? (
                        <ActivityIndicator size="small" color="#ef4444" />
                      ) : (
                        <>
                          <FontAwesome name="times" size={14} color="#ef4444" />
                          <Text className="font-ibm-bold text-xs text-red-500 ml-2">ปฏิเสธ</Text>
                        </>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDecision(shop, 'approved')}
                      disabled={loading}
                      className="flex-1 bg-emerald-500 py-3 rounded-xl ml-2 flex-row items-center justify-center"
                    >
                      {loading ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <>
                          <FontAwesome name="check" size={14} color="#ffffff" />
                          <Text className="font-ibm-bold text-xs text-white ml-2">อนุมัติร้านค้า</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                )}

                {shop.status !== 'pending' && (
                  <TouchableOpacity
                    onPress={() => handleReconsider(shop)}
                    disabled={loading}
                    className="bg-slate-50 border-t border-slate-100 py-3 flex-row items-center justify-center"
                  >
                    {loading ? (
                      <ActivityIndicator size="small" color="#64748b" />
                    ) : (
                      <>
                        <FontAwesome name="refresh" size={12} color="#64748b" />
                        <Text className="font-ibm-bold text-xs text-slate-500 ml-2">ดึงกลับมาพิจารณาใหม่</Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={rejectModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">
                ระบุเหตุผลการปฏิเสธ{rejectTarget ? `: ${rejectTarget.shop_name}` : ''}
              </Text>
              <TouchableOpacity onPress={() => setRejectModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เหตุผล (ส่งให้เจ้าของร้าน)</Text>
            <TextInput
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder="เช่น เอกสารไม่ครบถ้วน..."
              placeholderTextColor="#94a3b8"
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-6"
              style={{ minHeight: 90 }}
            />

            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => setRejectModalVisible(false)}
                className="flex-1 border border-slate-300 py-4 rounded-xl items-center"
              >
                <Text className="font-ibm-bold text-sm text-slate-600">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={confirmReject} className="flex-1 bg-red-500 py-4 rounded-xl items-center">
                <Text className="font-ibm-bold text-sm text-white">ยืนยันการปฏิเสธ</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
