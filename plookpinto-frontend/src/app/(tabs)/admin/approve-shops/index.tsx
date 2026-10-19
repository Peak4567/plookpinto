import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { callRpc } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { getSignedUrl, supabase } from '../../../../lib/supabase';

type ShopStatus = 'pending' | 'approved' | 'rejected';

/** One item of `admin_list_shop_requests` (WP-4 §C.1 row 28): `{shop: <shops row>, owner: {...}}`. */
interface ShopRow {
  id: number;
  shop_name: string;
  category: string | null;
  status: ShopStatus;
  reason: string | null;
  created_at: string;
  id_card_url: string | null;
  selfie_url: string | null;
  farmer_registration_url: string | null;
  /** Seller MOU version accepted when the application was sent (null = not accepted / older rows). */
  mou_version?: number | null;
}

interface ShopRequestRow {
  shop: ShopRow;
  owner: {
    id: number;
    username: string;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
  } | null;
}

interface ShopRequest {
  id: string;
  shopId: number;
  shop_name: string;
  owner_name: string;
  owner_email: string;
  category: string;
  submitted_at: string;
  mou_version: number | null;
  status: ShopStatus;
  reason?: string;
  docs: { label: string; path: string }[];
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

function toShopRequest(row: ShopRequestRow): ShopRequest {
  const { shop, owner } = row;
  const docs = [
    { label: 'บัตรประชาชน', path: shop.id_card_url },
    { label: 'รูปถ่ายคู่บัตร', path: shop.selfie_url },
    { label: 'ทะเบียนเกษตรกร', path: shop.farmer_registration_url },
  ].filter((d): d is { label: string; path: string } => !!d.path);

  return {
    id: String(shop.id),
    shopId: shop.id,
    shop_name: shop.shop_name,
    owner_name:
      [owner?.first_name, owner?.last_name].filter(Boolean).join(' ') || owner?.username || 'ไม่ทราบชื่อ',
    owner_email: owner?.email || '',
    category: shop.category || 'ไม่ระบุหมวดหมู่',
    submitted_at: String(shop.created_at).slice(0, 10),
    mou_version: shop.mou_version ?? null,
    status: shop.status,
    reason: shop.reason || undefined,
    docs,
  };
}

export default function AdminApproveShopsScreen() {
  const router = useRouter();
  const [shops, setShops] = useState<ShopRequest[]>([]);
  const [filtered, setFiltered] = useState<ShopRequest[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('pending');
  const [loadingId, setLoadingId] = useState<string | null>(null);
  // Reject-reason modal: Alert.prompt is iOS-only, so the input lives in a Modal that works on Android too
  const [rejectTarget, setRejectTarget] = useState<ShopRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const loadShops = useCallback(async () => {
    setIsFetching(true);
    setLoadError(null);
    try {
      try {
        const rows = await callRpc<ShopRequestRow[]>('admin_list_shop_requests', { p_status: null });
        if (Array.isArray(rows) && rows.length > 0) {
          setShops(rows.map(toShopRequest));
          return;
        }
      } catch {}

      // Direct fallback query from shops table
      const { data, error } = await supabase
        .from('shops')
        .select('*, users(id, username, first_name, last_name, email)')
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        const mapped: ShopRequestRow[] = data.map((item: any) => ({
          shop: {
            id: item.id,
            shop_name: item.shop_name,
            category: item.category,
            status: item.status,
            reason: item.reason,
            created_at: item.created_at,
            id_card_url: item.id_card_url,
            selfie_url: item.selfie_url,
            farmer_registration_url: item.farmer_registration_url,
            mou_version: null,
          },
          owner: item.users
            ? {
                id: item.users.id,
                username: item.users.username,
                first_name: item.users.first_name,
                last_name: item.users.last_name,
                email: item.users.email,
              }
            : null,
        }));
        setShops(mapped.map(toShopRequest));
      } else {
        setShops([]);
      }
    } catch (error) {
      setShops([]);
      setLoadError(toThaiMessage(error));
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    loadShops();
  }, [loadShops]);

  useEffect(() => {
    setFiltered(activeTab === 'all' ? shops : shops.filter((s) => s.status === activeTab));
  }, [shops, activeTab]);

  const pendingCount = shops.filter((s) => s.status === 'pending').length;

  const openDoc = async (path: string) => {
    try {
      const url = await getSignedUrl(path, 300);
      await Linking.openURL(url);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    }
  };

  const applyDecision = async (shop: ShopRequest, decision: 'approve' | 'reject', reason?: string) => {
    setLoadingId(shop.id);
    try {
      const nextStatus: ShopStatus = decision === 'approve' ? 'approved' : 'rejected';
      try {
        await callRpc<{ shop_id: number; status: ShopStatus }>('admin_review_shop', {
          p_shop_id: shop.shopId,
          p_decision: decision,
          p_reason: decision === 'reject' ? reason ?? null : null,
        });
      } catch {
        // Direct database update fallback
        const { error: dbErr } = await supabase
          .from('shops')
          .update({
            status: nextStatus,
            reason: decision === 'reject' ? reason ?? null : null,
          })
          .eq('id', shop.shopId);
        if (dbErr) throw dbErr;
      }

      setShops((prev) =>
        prev.map((s) =>
          s.id === shop.id ? { ...s, status: nextStatus, reason: nextStatus === 'rejected' ? reason : undefined } : s
        )
      );
      Alert.alert('สำเร็จ', decision === 'approve' ? 'อนุมัติร้านค้าเรียบร้อยแล้ว' : 'ส่งการปฏิเสธแล้ว');
    } catch (error) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(error));
    } finally {
      setLoadingId(null);
    }
  };

  const submitReject = async () => {
    const target = rejectTarget;
    const reason = rejectReason.trim();
    if (!target) return;
    if (!reason) {
      Alert.alert('แจ้งเตือน', 'กรุณาระบุเหตุผลการปฏิเสธ');
      return;
    }
    setRejectTarget(null);
    setRejectReason('');
    await applyDecision(target, 'reject', reason);
  };

  const handleDecision = (shop: ShopRequest, decision: 'approve' | 'reject') => {
    if (decision === 'reject') {
      setRejectReason('');
      setRejectTarget(shop);
    } else {
      Alert.alert('อนุมัติร้านค้า', `คุณต้องการอนุมัติร้าน "${shop.shop_name}" ใช่หรือไม่?`, [
        { text: 'ยกเลิก', style: 'cancel' },
        { text: 'อนุมัติ', onPress: () => applyDecision(shop, 'approve') },
      ]);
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
      <View className="flex-1 bg-[#f8fafc] items-center justify-center px-6">
        <Text className="font-ibm-bold text-slate-600 text-sm text-center">โหลดคำขอร้านค้าไม่สำเร็จ</Text>
        <Text className="font-ibm text-xs text-slate-400 mt-1 text-center">{loadError}</Text>
        <TouchableOpacity onPress={loadShops} className="bg-[#5b8c4d] rounded-xl px-6 py-2.5 mt-4 active:bg-[#4a733e]">
          <Text className="font-ibm-bold text-white">ลองอีกครั้ง</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.back()} className="mt-3 py-2">
          <Text className="font-ibm-bold text-slate-500">กลับ</Text>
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
                      <View
                        className={`flex-row items-center px-2 py-1 rounded-xl mb-1 ${shop.mou_version ? 'bg-emerald-50' : 'bg-amber-50'}`}
                      >
                        <FontAwesome name="file-text-o" size={10} color={shop.mou_version ? '#059669' : '#d97706'} />
                        <Text
                          className="font-ibm text-[10px] ml-1.5"
                          style={{ color: shop.mou_version ? '#059669' : '#d97706' }}
                        >
                          {shop.mou_version ? `MOU เวอร์ชัน ${shop.mou_version}` : 'ยังไม่ได้ยอมรับ MOU'}
                        </Text>
                      </View>
                    </View>

                    {shop.docs.length > 0 && (
                      <View className="flex-row flex-wrap mt-2">
                        {shop.docs.map((doc) => (
                          <TouchableOpacity
                            key={doc.label}
                            onPress={() => openDoc(doc.path)}
                            className="flex-row items-center bg-indigo-50 px-2.5 py-1.5 rounded-xl mr-2 mb-1"
                          >
                            <FontAwesome name="file-o" size={10} color="#4f46e5" />
                            <Text className="font-ibm-bold text-[10px] text-indigo-600 ml-1.5">{doc.label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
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
                      onPress={() => handleDecision(shop, 'reject')}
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
                      onPress={() => handleDecision(shop, 'approve')}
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
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal
        visible={rejectTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setRejectTarget(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1 items-center justify-center px-6" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}
        >
          <View className="bg-white rounded-2xl p-5 w-full">
            <Text className="font-ibm-bold text-base text-slate-800">ระบุเหตุผล</Text>
            <Text className="font-ibm text-xs text-slate-400 mt-1">เหตุผลการปฏิเสธ (ส่งให้เจ้าของร้าน)</Text>
            <TextInput
              className="mt-3 border border-slate-200 rounded-xl px-3 py-2 font-ibm text-slate-800"
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder="กรอกเหตุผล"
              placeholderTextColor="#a0aec0"
              multiline
              maxLength={300}
              autoFocus
            />
            <View className="flex-row justify-end mt-4" style={{ gap: 10 }}>
              <TouchableOpacity onPress={() => setRejectTarget(null)} className="px-4 py-2">
                <Text className="font-ibm-bold text-slate-500">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={submitReject} className="bg-red-500 rounded-xl px-4 py-2">
                <Text className="font-ibm-bold text-white">ปฏิเสธ</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
