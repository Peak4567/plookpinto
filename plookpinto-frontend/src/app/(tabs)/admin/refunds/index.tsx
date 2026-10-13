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
import { adminDecideRefund, adminListRefunds } from '../../../../lib/api/admin';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { getSignedUrl } from '../../../../lib/supabase';
import { parseMoney } from '../../../../lib/validate';
import type { AdminRefundRow, RefundMethod, RefundStatus } from '../../../../types/api';

type TabKey = RefundStatus;
const TABS: { key: TabKey; label: string }[] = [
  { key: 'pending', label: 'รอดำเนินการ' },
  { key: 'approved', label: 'อนุมัติแล้ว' },
  { key: 'rejected', label: 'ปฏิเสธ' },
  { key: 'cancelled', label: 'ยกเลิกโดยผู้ซื้อ' },
];

export default function AdminRefundsScreen() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>('pending');
  const [refunds, setRefunds] = useState<AdminRefundRow[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const submitRef = useRef(false);

  const [evidenceModalVisible, setEvidenceModalVisible] = useState(false);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [evidenceUrls, setEvidenceUrls] = useState<string[]>([]);

  const [decisionModalVisible, setDecisionModalVisible] = useState(false);
  const [decisionTarget, setDecisionTarget] = useState<AdminRefundRow | null>(null);
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve');
  // FE-5 / C.5: admin picks the method. Coupon is the default for approvals (business policy).
  const [method, setMethod] = useState<RefundMethod>('coupon');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [manualRef, setManualRef] = useState('');
  // order_item_id -> qty string, defaults to the full refundable qty of each item.
  const [restockQtys, setRestockQtys] = useState<Record<number, string>>({});

  const fetchRefunds = useCallback(async (status: TabKey) => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const rows = await adminListRefunds({ p_status: status, p_limit: 100 });
      setRefunds(rows);
    } catch {
      setRefunds([]);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchRefunds(activeTab);
  }, [activeTab, fetchRefunds]);

  const openEvidence = async (refund: AdminRefundRow) => {
    if (refund.evidence_paths.length === 0) {
      Alert.alert('แจ้งเตือน', 'ไม่มีหลักฐานแนบ');
      return;
    }
    setEvidenceModalVisible(true);
    setEvidenceLoading(true);
    setEvidenceUrls([]);
    try {
      const urls = await Promise.all(refund.evidence_paths.map((p) => getSignedUrl(p, 300)));
      setEvidenceUrls(urls);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', err instanceof Error ? err.message : 'ไม่สามารถเปิดดูหลักฐานได้');
      setEvidenceModalVisible(false);
    } finally {
      setEvidenceLoading(false);
    }
  };

  const openDecisionModal = (refund: AdminRefundRow, d: 'approve' | 'reject') => {
    setDecisionTarget(refund);
    setDecision(d);
    setMethod('coupon');
    setAmount(String(refund.requested_amount));
    setNote('');
    setManualRef('');
    // Default restock = full refundable qty remaining on each item (qty - refunded_qty).
    const defaults: Record<number, string> = {};
    refund.items.forEach((item) => {
      defaults[item.order_item_id] = String(Math.max(0, item.qty - item.refunded_qty));
    });
    setRestockQtys(defaults);
    setDecisionModalVisible(true);
  };

  const confirmDecision = async () => {
    if (!decisionTarget || submitRef.current) return;

    if (decision === 'reject' && !note.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณาระบุหมายเหตุเหตุผลการปฏิเสธ');
      return;
    }

    // C8: a free order (total 0, paid fully by coupon) is refunded only as a replacement coupon, and the
    // amount cap is the requested amount (the server caps requests at coupon_discount_amount).
    const isFreeOrder = decisionTarget.order_total <= 0;
    const effectiveMethod: RefundMethod = isFreeOrder ? 'coupon' : method;

    let amountNum: number | null = null;
    let restock: { order_item_id: number; qty: number }[] = [];
    if (decision === 'approve') {
      amountNum = parseMoney(amount, { max: isFreeOrder ? decisionTarget.requested_amount : decisionTarget.order_total });
      if (amountNum === null) {
        Alert.alert('ข้อผิดพลาด', 'กรุณากรอกจำนวนเงินที่คืนให้ถูกต้อง');
        return;
      }
      if (effectiveMethod === 'manual_transfer' && !manualRef.trim()) {
        Alert.alert('ข้อผิดพลาด', 'กรุณาระบุเลขอ้างอิงการโอนเงินคืน');
        return;
      }

      for (const item of decisionTarget.items) {
        const maxQty = Math.max(0, item.qty - item.refunded_qty);
        const raw = restockQtys[item.order_item_id] ?? '0';
        const qty = Number(raw);
        if (!Number.isInteger(qty) || qty < 0 || qty > maxQty) {
          Alert.alert('ข้อผิดพลาด', `จำนวนคืนสต็อกของ "${item.product_name}" ต้องเป็นจำนวนเต็ม 0-${maxQty}`);
          return;
        }
        if (qty > 0) {
          restock.push({ order_item_id: item.order_item_id, qty });
        }
      }
    }

    submitRef.current = true;
    setBusyId(decisionTarget.id);
    try {
      const result = await adminDecideRefund({
        p_refund_id: decisionTarget.id,
        p_decision: decision,
        p_method: decision === 'approve' ? effectiveMethod : undefined,
        p_amount: decision === 'approve' ? amountNum : undefined,
        p_restock: decision === 'approve' ? restock : undefined,
        p_admin_note: note.trim() || null,
        p_manual_ref: decision === 'approve' && effectiveMethod === 'manual_transfer' ? manualRef.trim() : null,
      });
      setRefunds((prev) => prev.filter((r) => r.id !== decisionTarget.id));
      setDecisionModalVisible(false);
      if (result.coupon) {
        Alert.alert(
          'สำเร็จ',
          `อนุมัติคืนเงินเป็นคูปองแล้ว\nรหัสคูปอง: ${result.coupon.code}\nมูลค่า ฿${result.coupon.amount.toLocaleString()} · หมดอายุ ${formatDateTime(result.coupon.expires_at)}`
        );
      } else {
        Alert.alert('สำเร็จ', `อัปเดตคำขอคืนเงินเป็น ${result.status} แล้ว`);
      }
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      submitRef.current = false;
      setBusyId(null);
    }
  };

  // C8: total 0 ⇒ free order (paid by coupon); its refund is coupon-only.
  const isFreeTarget = decisionTarget !== null && decisionTarget.order_total <= 0;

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
          <FontAwesome name="undo" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">คำขอคืนเงิน</Text>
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
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดคำขอคืนเงินไม่สำเร็จ</Text>
          <TouchableOpacity onPress={() => fetchRefunds(activeTab)} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {refunds.length === 0 ? (
            <View className="items-center justify-center py-24">
              <FontAwesome name="inbox" size={28} color="#94a3b8" />
              <Text className="font-ibm-bold text-base text-slate-600 mt-4">ไม่มีคำขอในหมวดนี้</Text>
            </View>
          ) : (
            refunds.map((refund) => {
              const busy = busyId === refund.id;
              return (
                <View key={refund.id} className="bg-white rounded-xl border border-slate-200 mb-3 p-3.5">
                  <View className="flex-row items-center justify-between mb-1.5">
                    <Text className="font-ibm-bold text-sm text-slate-800">คำสั่งซื้อ {refund.order_no}</Text>
                    <Text className="font-ibm-bold text-sm text-[#5b8c4d]">฿{refund.requested_amount.toLocaleString()}</Text>
                  </View>
                  <Text className="font-ibm text-xs text-slate-500">ผู้ซื้อ: {refund.buyer.name}</Text>
                  <Text className="font-ibm text-xs text-slate-400 mt-0.5">{formatDateTime(refund.created_at)}</Text>
                  <Text className="font-ibm text-xs text-slate-600 mt-2" numberOfLines={3}>เหตุผล: {refund.reason}</Text>

                  <View className="flex-row flex-wrap mt-3" style={{ gap: 8 }}>
                    {refund.evidence_paths.length > 0 && (
                      <TouchableOpacity
                        onPress={() => openEvidence(refund)}
                        className="bg-blue-50 border border-blue-100 py-2.5 px-4 rounded-xl items-center justify-center flex-row"
                      >
                        <FontAwesome name="image" size={12} color="#2563eb" />
                        <Text className="font-ibm-bold text-xs text-blue-600 ml-2">หลักฐาน ({refund.evidence_paths.length})</Text>
                      </TouchableOpacity>
                    )}
                    {activeTab === 'pending' && (
                      <>
                        <TouchableOpacity
                          onPress={() => openDecisionModal(refund, 'reject')}
                          disabled={busy}
                          className="bg-red-50 border border-red-100 py-2.5 px-4 rounded-xl items-center justify-center"
                        >
                          <Text className="font-ibm-bold text-xs text-red-500">ปฏิเสธ</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => openDecisionModal(refund, 'approve')}
                          disabled={busy}
                          className="flex-1 bg-emerald-500 py-2.5 rounded-xl items-center justify-center"
                        >
                          {busy ? <ActivityIndicator size="small" color="#fff" /> : (
                            <Text className="font-ibm-bold text-xs text-white">อนุมัติคืนเงิน</Text>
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

      <Modal visible={evidenceModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10" style={{ maxHeight: '88%' }}>
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">หลักฐานการขอคืนเงิน</Text>
              <TouchableOpacity onPress={() => setEvidenceModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            {evidenceLoading ? (
              <ActivityIndicator size="large" color="#5b8c4d" />
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                {evidenceUrls.map((url, idx) => (
                  <Image key={idx} source={{ uri: url }} className="w-full rounded-xl bg-slate-100 mb-4" style={{ height: 320 }} resizeMode="contain" />
                ))}
                <Text className="font-ibm text-[10px] text-slate-400 text-center mb-2">ลิงก์หลักฐานนี้หมดอายุใน 5 นาที</Text>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <Modal visible={decisionModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <ScrollView showsVerticalScrollIndicator={false}>
              <View className="flex-row items-center justify-between mb-5">
                <Text className="font-ibm-bold text-base text-slate-800">
                  {decision === 'approve' ? 'อนุมัติคืนเงิน' : 'ปฏิเสธคำขอคืนเงิน'}
                </Text>
                <TouchableOpacity onPress={() => setDecisionModalVisible(false)}>
                  <FontAwesome name="times" size={18} color="#94a3b8" />
                </TouchableOpacity>
              </View>

              {decision === 'approve' && (
                <>
                  <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">วิธีคืนเงิน</Text>
                  {isFreeTarget ? (
                    // C8: free order (total 0): coupon is the only method.
                    <View className="mb-2 bg-emerald-50 border border-emerald-300 rounded-xl px-3 py-3">
                      <Text className="font-ibm-bold text-xs text-emerald-700">คูปองส่วนลด (ล็อกอัตโนมัติ)</Text>
                    </View>
                  ) : (
                    <View className="flex-row mb-2" style={{ gap: 8 }}>
                      <TouchableOpacity
                        onPress={() => setMethod('coupon')}
                        className={`flex-1 py-3 rounded-xl border items-center ${method === 'coupon' ? 'bg-emerald-50 border-emerald-400' : 'border-slate-200'}`}
                      >
                        <Text className={`font-ibm-bold text-xs ${method === 'coupon' ? 'text-emerald-600' : 'text-slate-500'}`}>คูปองส่วนลด</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setMethod('wallet')}
                        className={`flex-1 py-3 rounded-xl border items-center ${method === 'wallet' ? 'bg-emerald-50 border-emerald-400' : 'border-slate-200'}`}
                      >
                        <Text className={`font-ibm-bold text-xs ${method === 'wallet' ? 'text-emerald-600' : 'text-slate-500'}`}>เข้ากระเป๋าเงิน</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setMethod('manual_transfer')}
                        className={`flex-1 py-3 rounded-xl border items-center ${method === 'manual_transfer' ? 'bg-emerald-50 border-emerald-400' : 'border-slate-200'}`}
                      >
                        <Text className={`font-ibm-bold text-xs ${method === 'manual_transfer' ? 'text-emerald-600' : 'text-slate-500'}`}>โอนเงินเอง</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  <Text className="font-ibm text-[10px] text-slate-400 mb-4">
                    {isFreeTarget
                      ? 'คำสั่งซื้อนี้ชำระด้วยคูปองทั้งหมด (ยอดรวม 0) ระบบจะออกคูปองชดเชยให้ผู้ซื้อ มูลค่าไม่เกินยอดที่ขอคืน'
                      : method === 'coupon'
                        ? 'ตามนโยบาย: ชดเชยเป็นคูปองหรือเครดิตในแอป ระบบจะออกคูปองให้ผู้ซื้อหลังอนุมัติ'
                        : method === 'wallet'
                          ? 'เข้ากระเป๋าเงินของผู้ซื้อทันที'
                          : 'โอนเงินนอกระบบ (ใช้เป็นข้อยกเว้น) — กรุณากรอกเลขอ้างอิง'}
                  </Text>

                  <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">จำนวนเงินที่คืน (฿)</Text>
                  <TextInput
                    value={amount}
                    onChangeText={setAmount}
                    keyboardType="decimal-pad"
                    className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
                  />

                  {method === 'manual_transfer' && (
                    <>
                      <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เลขอ้างอิงการโอนเงินคืน</Text>
                      <TextInput
                        value={manualRef}
                        onChangeText={setManualRef}
                        placeholder="เช่น เลขอ้างอิงจากแอปธนาคาร"
                        placeholderTextColor="#94a3b8"
                        className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
                      />
                    </>
                  )}

                  {decisionTarget && decisionTarget.items.length > 0 && (
                    <View className="mb-4">
                      <Text className="font-ibm-bold text-xs text-slate-600 mb-2">จำนวนที่คืนเข้าสต็อก (0 = ไม่คืนสต็อกรายการนี้)</Text>
                      {decisionTarget.items.map((item) => {
                        const maxQty = Math.max(0, item.qty - item.refunded_qty);
                        return (
                          <View key={item.order_item_id} className="flex-row items-center justify-between mb-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                            <View className="flex-1 pr-3">
                              <Text className="font-ibm text-xs text-slate-700" numberOfLines={1}>{item.product_name}</Text>
                              <Text className="font-ibm text-[10px] text-slate-400">คืนสต็อกได้สูงสุด {maxQty} จาก {item.qty} ชิ้น</Text>
                            </View>
                            <TextInput
                              value={restockQtys[item.order_item_id] ?? '0'}
                              onChangeText={(v) => setRestockQtys((prev) => ({ ...prev, [item.order_item_id]: v }))}
                              keyboardType="number-pad"
                              className="bg-white border border-slate-200 rounded-lg px-3 py-2 font-ibm text-sm text-slate-800 w-16 text-center"
                            />
                          </View>
                        );
                      })}
                    </View>
                  )}
                </>
              )}

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หมายเหตุ{decision === 'reject' ? ' (บังคับ)' : ' (ไม่บังคับ)'}</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-6"
                style={{ minHeight: 80 }}
              />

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
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
