import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { adminListPayments, adminResolvePayment } from '../../../../lib/api/admin';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { getSignedUrl } from '../../../../lib/supabase';
import type { AdminPaymentRow, PaymentStatus } from '../../../../types/api';

type TabKey = PaymentStatus;
const TABS: { key: TabKey; label: string }[] = [
  { key: 'manual_review', label: 'รอตรวจสอบ' },
  { key: 'pending', label: 'รอชำระ' },
  { key: 'verifying', label: 'กำลังตรวจ' },
  { key: 'paid', label: 'สำเร็จ' },
  { key: 'rejected', label: 'ปฏิเสธ' },
  { key: 'expired', label: 'หมดอายุ' },
];

export default function AdminPaymentsScreen() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>('manual_review');
  const [payments, setPayments] = useState<AdminPaymentRow[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const submitRef = useRef(false);

  const [slipModalVisible, setSlipModalVisible] = useState(false);
  const [slipLoading, setSlipLoading] = useState(false);
  const [slipUrls, setSlipUrls] = useState<string[]>([]);

  const [decisionModalVisible, setDecisionModalVisible] = useState(false);
  const [decisionTarget, setDecisionTarget] = useState<AdminPaymentRow | null>(null);
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve');
  const [decisionNote, setDecisionNote] = useState('');
  const [creditIfLate, setCreditIfLate] = useState(false);

  const fetchPayments = useCallback(async (status: TabKey) => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const rows = await adminListPayments({ p_status: status, p_limit: 100 });
      setPayments(rows);
    } catch {
      setPayments([]);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchPayments(activeTab);
  }, [activeTab, fetchPayments]);

  const openSlips = async (payment: AdminPaymentRow) => {
    setSlipModalVisible(true);
    setSlipLoading(true);
    setSlipUrls([]);
    try {
      const urls = await Promise.all(payment.slips.map((s) => getSignedUrl(s.storage_path, 300)));
      setSlipUrls(urls);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', err instanceof Error ? err.message : 'ไม่สามารถเปิดดูสลิปได้');
      setSlipModalVisible(false);
    } finally {
      setSlipLoading(false);
    }
  };

  const openDecisionModal = (payment: AdminPaymentRow, d: 'approve' | 'reject') => {
    setDecisionTarget(payment);
    setDecision(d);
    setDecisionNote('');
    setCreditIfLate(false);
    setDecisionModalVisible(true);
  };

  const confirmDecision = async () => {
    if (!decisionTarget || submitRef.current) return;
    if (!decisionNote.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณาระบุหมายเหตุ');
      return;
    }
    submitRef.current = true;
    setBusyId(decisionTarget.id);
    try {
      const result = await adminResolvePayment({
        p_payment_id: decisionTarget.id,
        p_decision: decision,
        p_note: decisionNote.trim(),
        p_credit_wallet_if_late: creditIfLate,
      });
      setPayments((prev) => prev.filter((p) => p.id !== decisionTarget.id));
      setDecisionModalVisible(false);
      Alert.alert('สำเร็จ', `อัปเดตสถานะการชำระเงินเป็น ${result.status} แล้ว`);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      submitRef.current = false;
      setBusyId(null);
    }
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center">
        <ActivityIndicator size="large" color="#5b8c4d" />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="credit-card" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">ตรวจสอบการชำระเงิน</Text>
        </View>
        <View className="w-14" />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="bg-white border-b border-slate-100" contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 10 }}>
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            onPress={() => setActiveTab(tab.key)}
            style={{ marginRight: 8 }}
            className={`px-4 py-2 rounded-xl border ${activeTab === tab.key ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
          >
            <Text className={`font-ibm-bold text-xs ${activeTab === tab.key ? 'text-white' : 'text-slate-500'}`}>{tab.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {loadError ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดรายการชำระเงินไม่สำเร็จ</Text>
          <TouchableOpacity onPress={() => fetchPayments(activeTab)} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {payments.length === 0 ? (
            <View className="items-center justify-center py-24">
              <FontAwesome name="inbox" size={28} color="#94a3b8" />
              <Text className="font-ibm-bold text-base text-slate-600 mt-4">ไม่มีรายการในหมวดนี้</Text>
            </View>
          ) : (
            payments.map((payment) => {
              const busy = busyId === payment.id;
              return (
                <View key={payment.id} className="bg-white rounded-xl border border-slate-200 mb-3 p-3.5">
                  <View className="flex-row items-center justify-between mb-1.5">
                    <Text className="font-ibm-bold text-sm text-slate-800">
                      {payment.purpose === 'order' ? `คำสั่งซื้อ ${payment.order_no ?? ''}` : 'เติมเงิน'}
                    </Text>
                    <Text className="font-ibm-bold text-sm text-[#5b8c4d]">฿{payment.amount.toLocaleString()}</Text>
                  </View>
                  <Text className="font-ibm text-xs text-slate-500">ผู้ใช้: {payment.user.username}</Text>
                  <Text className="font-ibm text-xs text-slate-400 mt-0.5">สร้างเมื่อ {formatDateTime(payment.created_at)}</Text>
                  <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">สลิป {payment.slips.length} รายการ</Text>

                  <View className="flex-row flex-wrap mt-3" style={{ gap: 8 }}>
                    {payment.slips.length > 0 && (
                      <TouchableOpacity
                        onPress={() => openSlips(payment)}
                        className="flex-1 bg-blue-50 border border-blue-100 py-2.5 rounded-xl items-center justify-center flex-row"
                      >
                        <FontAwesome name="image" size={12} color="#2563eb" />
                        <Text className="font-ibm-bold text-xs text-blue-600 ml-2">ดูสลิป</Text>
                      </TouchableOpacity>
                    )}
                    {(activeTab === 'manual_review' || activeTab === 'pending') && (
                      <>
                        <TouchableOpacity
                          onPress={() => openDecisionModal(payment, 'reject')}
                          disabled={busy}
                          className="bg-red-50 border border-red-100 py-2.5 px-4 rounded-xl items-center justify-center"
                        >
                          <Text className="font-ibm-bold text-xs text-red-500">ปฏิเสธ</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => openDecisionModal(payment, 'approve')}
                          disabled={busy}
                          className="flex-1 bg-emerald-500 py-2.5 rounded-xl items-center justify-center"
                        >
                          {busy ? <ActivityIndicator size="small" color="#fff" /> : (
                            <Text className="font-ibm-bold text-xs text-white">อนุมัติการชำระเงิน</Text>
                          )}
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      <Modal visible={slipModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10" style={{ maxHeight: '88%' }}>
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">สลิปการโอนเงิน</Text>
              <TouchableOpacity onPress={() => setSlipModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            {slipLoading ? (
              <ActivityIndicator size="large" color="#5b8c4d" />
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                {slipUrls.map((url, idx) => (
                  <Image
                    key={idx}
                    source={{ uri: url }}
                    className="w-full rounded-xl bg-slate-100 mb-4"
                    style={{ height: 360 }}
                    resizeMode="contain"
                  />
                ))}
                <Text className="font-ibm text-[10px] text-slate-400 text-center mb-2">
                  ลิงก์สลิปนี้หมดอายุใน 5 นาที
                </Text>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <Modal visible={decisionModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">
                {decision === 'approve' ? 'อนุมัติการชำระเงิน' : 'ปฏิเสธการชำระเงิน'}
              </Text>
              <TouchableOpacity onPress={() => setDecisionModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หมายเหตุ</Text>
            <TextInput
              value={decisionNote}
              onChangeText={setDecisionNote}
              placeholder="เช่น ตรวจสอบสลิปแล้วถูกต้อง..."
              placeholderTextColor="#94a3b8"
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
              style={{ minHeight: 90 }}
            />

            {decision === 'approve' && (
              <View className="flex-row items-center justify-between mb-6 bg-amber-50 border border-amber-100 rounded-xl p-3">
                <View className="flex-1 pr-4">
                  <Text className="font-ibm-bold text-xs text-amber-700">เครดิตเข้ากระเป๋าแม้คำสั่งซื้อถูกยกเลิกไปแล้ว</Text>
                  <Text className="font-ibm text-[10px] text-amber-600 mt-0.5">ใช้เมื่อผู้ซื้อโอนเงินล่าช้าหลังคำสั่งซื้อถูกยกเลิก</Text>
                </View>
                <Switch value={creditIfLate} onValueChange={setCreditIfLate} trackColor={{ true: '#5b8c4d' }} />
              </View>
            )}

            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => setDecisionModalVisible(false)}
                className="flex-1 border border-slate-300 py-4 rounded-xl items-center"
              >
                <Text className="font-ibm-bold text-sm text-slate-600">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={confirmDecision}
                className={`flex-1 py-4 rounded-xl items-center ${decision === 'approve' ? 'bg-emerald-500' : 'bg-red-500'}`}
              >
                <Text className="font-ibm-bold text-sm text-white">ยืนยัน</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
