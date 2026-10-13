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
import { adminListShopApplications, adminReviewShop } from '../../../../lib/api/admin';
import { toThaiMessage } from '../../../../lib/errors';
import { formatThaiDateShort } from '../../../../lib/labels';
import { getPublicSettings } from '../../../../lib/settings';
import { getSignedUrl } from '../../../../lib/supabase';
import type { AdminShopApplication } from '../../../../types/api';

type ShopStatus = 'pending' | 'approved' | 'rejected';
type TabKey = ShopStatus;

const TABS: { key: TabKey; label: string }[] = [
  { key: 'pending', label: 'รออนุมัติ' },
  { key: 'approved', label: 'อนุมัติแล้ว' },
  { key: 'rejected', label: 'ปฏิเสธ' },
];

const STATUS_STYLES: Record<ShopStatus, { label: string; textColor: string; bgColor: string }> = {
  pending: { label: 'รออนุมัติ', textColor: '#d97706', bgColor: '#fef9ee' },
  approved: { label: 'อนุมัติแล้ว', textColor: '#059669', bgColor: '#f0fdf4' },
  rejected: { label: 'ปฏิเสธ', textColor: '#dc2626', bgColor: '#fff1f2' },
};

const DOC_TYPE_LABELS: Record<string, string> = {
  id_card: 'บัตรประชาชน',
  selfie: 'รูปถ่ายคู่บัตร',
  farmer_registration: 'ทะเบียนเกษตรกร',
};

export default function AdminApproveShopsScreen() {
  const router = useRouter();
  const [shops, setShops] = useState<AdminShopApplication[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('pending');
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const decisionSubmitRef = useRef(false);
  const [currentMouVersion, setCurrentMouVersion] = useState<number | null>(null);

  useEffect(() => {
    getPublicSettings()
      .then((settings) => setCurrentMouVersion(settings?.legal?.seller_mou ?? null))
      .catch(() => setCurrentMouVersion(null));
  }, []);

  const [rejectModalVisible, setRejectModalVisible] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<AdminShopApplication | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [docsModalVisible, setDocsModalVisible] = useState(false);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsForShop, setDocsForShop] = useState<AdminShopApplication | null>(null);
  const [signedDocs, setSignedDocs] = useState<{ doc_type: string; url: string }[]>([]);

  const fetchShops = useCallback(async (status: TabKey) => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const rows = await adminListShopApplications({ p_status: status, p_limit: 100 });
      setShops(rows);
    } catch {
      setShops([]);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchShops(activeTab);
  }, [activeTab, fetchShops]);

  const applyDecision = async (shop: AdminShopApplication, decision: 'approve' | 'reject', reason?: string) => {
    if (decisionSubmitRef.current) return;
    decisionSubmitRef.current = true;
    setLoadingId(shop.shop.id);
    try {
      await adminReviewShop({ p_shop_id: shop.shop.id, p_decision: decision, p_reason: reason ?? '' });
      setShops((prev) => prev.filter((s) => s.shop.id !== shop.shop.id));
      Alert.alert('สำเร็จ', decision === 'approve' ? 'อนุมัติร้านค้าเรียบร้อยแล้ว' : 'ส่งการปฏิเสธแล้ว');
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      decisionSubmitRef.current = false;
      setLoadingId(null);
    }
  };

  const openRejectModal = (shop: AdminShopApplication) => {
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
    await applyDecision(rejectTarget, 'reject', rejectReason.trim());
    setRejectTarget(null);
  };

  const handleDecision = (shop: AdminShopApplication, decision: 'approve' | 'reject') => {
    if (decision === 'reject') {
      openRejectModal(shop);
    } else {
      Alert.alert('อนุมัติร้านค้า', `คุณต้องการอนุมัติร้าน "${shop.shop.shop_name}" ใช่หรือไม่?`, [
        { text: 'ยกเลิก', style: 'cancel' },
        { text: 'อนุมัติ', onPress: () => applyDecision(shop, 'approve') },
      ]);
    }
  };

  const openDocs = async (shop: AdminShopApplication) => {
    setDocsForShop(shop);
    setDocsModalVisible(true);
    setDocsLoading(true);
    setSignedDocs([]);
    try {
      const urls = await Promise.all(
        shop.documents.map(async (doc) => ({ doc_type: doc.doc_type, url: await getSignedUrl(doc.storage_path, 300) }))
      );
      setSignedDocs(urls);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', err instanceof Error ? err.message : 'ไม่สามารถเปิดดูเอกสารได้');
      setDocsModalVisible(false);
    } finally {
      setDocsLoading(false);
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
        <TouchableOpacity onPress={() => fetchShops(activeTab)} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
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
        <View style={{ width: 60 }} />
      </View>

      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12, paddingTop: 16 }}
        >
          {TABS.map((tab) => {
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
        {shops.length === 0 ? (
          <View className="items-center justify-center py-24">
            <View className="mb-4">
              <FontAwesome name="inbox" size={28} color="#94a3b8" />
            </View>
            <Text className="font-ibm-bold text-base text-slate-600">ไม่มีคำขอในหมวดหมู่นี้</Text>
            <Text className="font-ibm text-xs text-slate-400 mt-1">รายการร้านค้าที่รอการพิจารณาจะแสดงที่นี่</Text>
          </View>
        ) : (
          shops.map((row) => {
            const s = STATUS_STYLES[row.shop.status];
            const loading = loadingId === row.shop.id;
            const ownerName = [row.owner.first_name, row.owner.last_name].filter(Boolean).join(' ') || row.owner.username;
            return (
              <View key={row.shop.id} className="bg-white rounded-xl border border-slate-200 mb-4 overflow-hidden">
                <View className="p-4 flex-row items-start">
                  <View className="mr-4">
                    <FontAwesome name="shopping-bag" size={24} color="#6366f1" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View className="flex-row items-start justify-between mb-1">
                      <Text className="font-ibm-bold text-base text-slate-800 flex-1 mr-2" numberOfLines={1}>
                        {row.shop.shop_name}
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
                    <Text className="font-ibm text-xs text-slate-500">โดย: {ownerName}</Text>
                    <Text className="font-ibm text-xs text-slate-400 mb-2">{row.owner.email || 'ไม่มีอีเมล'}</Text>

                    <View className="flex-row items-center flex-wrap">
                      <View className="flex-row items-center bg-slate-50 px-2 py-1 rounded-xl mr-2 mb-1">
                        <FontAwesome name="tag" size={10} color="#64748b" />
                        <Text className="font-ibm text-[10px] text-slate-500 ml-1.5">{row.shop.category || 'ไม่ระบุหมวดหมู่'}</Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => openDocs(row)}
                        className="flex-row items-center bg-blue-50 px-2 py-1 rounded-xl mb-1"
                      >
                        <FontAwesome name="file-text-o" size={10} color="#2563eb" />
                        <Text className="font-ibm text-[10px] text-blue-600 ml-1.5">
                          ดูเอกสาร ({row.documents.length})
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>

                {row.shop.status === 'rejected' && row.shop.reason && (
                  <View className="mx-4 mb-4 bg-red-50 border border-red-100 rounded-xl p-3">
                    <Text className="font-ibm-bold text-[10px] text-red-500">เหตุผลที่ไม่อนุมัติ:</Text>
                    <Text className="font-ibm text-xs text-red-400 mt-1">{row.shop.reason}</Text>
                  </View>
                )}

                {(() => {
                  // MOU acceptance recorded on the shop row (DESIGN-V3 B.4). Informational only.
                  const mouVersion = typeof row.shop.mou_version === 'number' ? row.shop.mou_version : null;
                  const mouAcceptedAt = typeof row.shop.mou_accepted_at === 'string' ? row.shop.mou_accepted_at : null;
                  const isCurrent = mouVersion !== null && currentMouVersion !== null && mouVersion === currentMouVersion;
                  return (
                    <View className="mx-4 mb-4 bg-slate-50 border border-slate-200 rounded-xl p-3">
                      <View className="flex-row items-center justify-between">
                        <Text className="font-ibm-bold text-[10px] text-slate-500">MOU ที่ยอมรับ</Text>
                        {mouVersion !== null && currentMouVersion !== null && !isCurrent && (
                          <View className="bg-red-100 rounded-full px-2 py-0.5">
                            <Text className="font-ibm-bold text-[10px] text-red-600">ไม่ใช่เวอร์ชันปัจจุบัน</Text>
                          </View>
                        )}
                      </View>
                      <Text className="font-ibm text-xs text-slate-700 mt-1">
                        {mouVersion === null
                          ? 'ยังไม่ได้ยอมรับ MOU'
                          : `เวอร์ชัน ${mouVersion}${mouAcceptedAt ? ` เมื่อ ${formatThaiDateShort(mouAcceptedAt)}` : ''}`}
                      </Text>
                    </View>
                  );
                })()}

                {row.shop.status === 'pending' && (
                  <View className="px-4 pb-4 pt-1 flex-row">
                    <TouchableOpacity
                      onPress={() => handleDecision(row, 'reject')}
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
                      onPress={() => handleDecision(row, 'approve')}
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

      <Modal visible={rejectModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">
                ระบุเหตุผลการปฏิเสธ{rejectTarget ? `: ${rejectTarget.shop.shop_name}` : ''}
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

      <Modal visible={docsModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10" style={{ maxHeight: '88%' }}>
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">
                เอกสารร้านค้า{docsForShop ? `: ${docsForShop.shop.shop_name}` : ''}
              </Text>
              <TouchableOpacity onPress={() => setDocsModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            {docsLoading ? (
              <ActivityIndicator size="large" color="#5b8c4d" />
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                {signedDocs.length === 0 ? (
                  <Text className="font-ibm text-xs text-slate-400 py-6 text-center">ไม่มีเอกสารแนบ</Text>
                ) : (
                  signedDocs.map((doc, idx) => (
                    <View key={idx} className="mb-5">
                      <Text className="font-ibm-bold text-xs text-slate-600 mb-2">
                        {DOC_TYPE_LABELS[doc.doc_type] ?? doc.doc_type}
                      </Text>
                      <Image
                        source={{ uri: doc.url }}
                        className="w-full rounded-xl bg-slate-100"
                        style={{ height: 320 }}
                        resizeMode="contain"
                      />
                    </View>
                  ))
                )}
                <Text className="font-ibm text-[10px] text-slate-400 text-center mb-2">
                  ลิงก์เอกสารนี้หมดอายุใน 5 นาที (เพื่อความปลอดภัยของข้อมูลส่วนบุคคล)
                </Text>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}
