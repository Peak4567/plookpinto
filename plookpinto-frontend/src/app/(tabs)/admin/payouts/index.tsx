import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useState } from 'react';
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
import { PAYMENT_API_URL } from '../../../../lib/payments';
import { formatDate, formatDateTime } from '../../../../lib/format';
import { BANKS, PAYOUT_STATUS_LABEL, type PayoutStatus } from '../../../../lib/shipping';
import { supabase } from '../../../../lib/supabase';

type PayoutKind = 'seller_payout' | 'buyer_refund';

interface Payout {
  id: number;
  order_no: string;
  kind: PayoutKind;
  recipient_name: string;
  amount: number;
  status: PayoutStatus;
  bank_code: string | null;
  account_no: string | null;
  account_name: string | null;
  attempts: number;
  last_error: string | null;
  created_at: string | null;
}

interface Reconciliation {
  money_in: number;
  money_out: number;
  held_balance: number;
}

type TabKey = 'pending' | 'awaiting' | 'failed' | 'done';

const TABS: { key: TabKey; label: string; statuses: PayoutStatus[] }[] = [
  { key: 'pending', label: 'รอโอน', statuses: ['pending', 'processing'] },
  { key: 'awaiting', label: 'รอบัญชี', statuses: ['awaiting_account'] },
  { key: 'failed', label: 'ล้มเหลว', statuses: ['failed'] },
  { key: 'done', label: 'สำเร็จ', statuses: ['succeeded', 'manual_paid'] },
];

const KIND_LABEL: Record<PayoutKind, string> = {
  seller_payout: 'จ่ายร้านค้า',
  buyer_refund: 'คืนเงินผู้ซื้อ',
};

const PAYOUT_STATUS_COLOR: Record<PayoutStatus, { color: string; bg: string }> = {
  awaiting_account: { color: '#64748b', bg: '#f1f5f9' },
  pending: { color: '#d97706', bg: '#fffbeb' },
  processing: { color: '#2563eb', bg: '#eff6ff' },
  succeeded: { color: '#059669', bg: '#ecfdf5' },
  failed: { color: '#dc2626', bg: '#fef2f2' },
  manual_paid: { color: '#059669', bg: '#ecfdf5' },
};

const formatBaht = (value: number | string) => `฿${Number(value).toLocaleString()}`;

export default function AdminPayoutsScreen() {
  const router = useRouter();
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [reconciliation, setReconciliation] = useState<Reconciliation | null>(null);
  const [today, setToday] = useState('');
  const [activeTab, setActiveTab] = useState<TabKey>('pending');
  const [isFetching, setIsFetching] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [markTarget, setMarkTarget] = useState<Payout | null>(null);
  const [markReference, setMarkReference] = useState('');
  const [isMarking, setIsMarking] = useState(false);

  const loadAll = async () => {
    try {
      const adminId = Number(await SecureStore.getItemAsync('userId'));
      const reconDate = formatDate(new Date().toISOString());
      setToday(reconDate);
      const [listResult, reconResult] = await Promise.all([
        supabase.rpc('admin_list_payouts', { p_admin_user_id: adminId, p_status: null }),
        supabase.rpc('admin_reconciliation', { p_admin_user_id: adminId, p_date: reconDate }),
      ]);

      if (listResult.error) throw new Error(listResult.error.message);
      setPayouts(Array.isArray(listResult.data) ? (listResult.data as Payout[]) : []);

      const recon = Array.isArray(reconResult.data) ? reconResult.data[0] : reconResult.data;
      setReconciliation(reconResult.error || !recon ? null : (recon as Reconciliation));
    } catch (error) {
      setPayouts([]);
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถโหลดข้อมูลการโอนเงินได้');
    } finally {
      setIsFetching(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [])
  );

  const currentStatuses = TABS.find((t) => t.key === activeTab)?.statuses ?? [];
  const visiblePayouts = payouts.filter((p) => currentStatuses.includes(p.status));

  const retryPayout = (payout: Payout) => {
    Alert.alert('ลองโอนใหม่', `ยืนยันให้ระบบลองโอนเงิน ${formatBaht(payout.amount)} ของคำสั่งซื้อ ${payout.order_no} อีกครั้ง?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ยืนยัน',
        onPress: async () => {
          setBusyId(payout.id);
          try {
            const adminId = Number(await SecureStore.getItemAsync('userId'));
            const { error } = await supabase.rpc('admin_retry_payout', {
              p_payout_id: payout.id,
              p_admin_user_id: adminId,
            });
            if (error) throw new Error(error.message);
            await loadAll();
          } catch (error) {
            Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถลองโอนใหม่ได้');
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const openMarkPaid = (payout: Payout) => {
    setMarkTarget(payout);
    setMarkReference('');
  };

  const submitMarkPaid = async () => {
    if (!markTarget) return;
    const reference = markReference.trim();
    if (!reference) {
      Alert.alert('กรุณาระบุเลขอ้างอิง', 'ต้องระบุเลขอ้างอิงการโอนจากระบบธนาคาร');
      return;
    }
    setIsMarking(true);
    try {
      const adminId = Number(await SecureStore.getItemAsync('userId'));
      const { error } = await supabase.rpc('admin_mark_payout_paid', {
        p_payout_id: markTarget.id,
        p_admin_user_id: adminId,
        p_reference: reference,
      });
      if (error) throw new Error(error.message);
      setMarkTarget(null);
      await loadAll();
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถบันทึกการโอนได้');
    } finally {
      setIsMarking(false);
    }
  };

  const exportCsv = async () => {
    try {
      const adminId = await SecureStore.getItemAsync('userId');
      await Linking.openURL(
        `${PAYMENT_API_URL}/payments/admin/payouts/export.csv?admin_user_id=${encodeURIComponent(adminId ?? '')}&status=pending`
      );
    } catch {
      Alert.alert('ผิดพลาด', 'ไม่สามารถเปิดไฟล์ CSV ได้');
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
          <FontAwesome name="exchange" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">การโอนเงิน</Text>
        </View>
        <View className="w-14" />
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
          <Text className="font-ibm-bold text-xs text-slate-600 mb-3">สรุปยอดวันนี้ ({today})</Text>
          {reconciliation ? (
            <>
              <View className="flex-row justify-between mb-2">
                <Text className="font-ibm text-xs text-slate-500">เงินเข้า</Text>
                <Text className="font-ibm-bold text-xs text-emerald-600">{formatBaht(reconciliation.money_in)}</Text>
              </View>
              <View className="flex-row justify-between mb-2">
                <Text className="font-ibm text-xs text-slate-500">เงินออก</Text>
                <Text className="font-ibm-bold text-xs text-red-500">{formatBaht(reconciliation.money_out)}</Text>
              </View>
              <View className="flex-row justify-between pt-2 border-t border-slate-100">
                <Text className="font-ibm text-xs text-slate-500">ยอดพักในบัญชี</Text>
                <Text className="font-ibm-bold text-xs text-slate-800">{formatBaht(reconciliation.held_balance)}</Text>
              </View>
            </>
          ) : (
            <Text className="font-ibm text-xs text-slate-400">ไม่สามารถโหลดสรุปยอดได้</Text>
          )}
        </View>

        <TouchableOpacity onPress={exportCsv} className="flex-row items-center justify-center bg-white border border-slate-200 py-3 rounded-xl mb-4">
          <FontAwesome name="download" size={14} color="#5b8c4d" />
          <Text className="font-ibm-bold text-xs text-[#5b8c4d] ml-2">ส่งออกไฟล์โอนเงิน (CSV)</Text>
        </TouchableOpacity>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 12 }}>
          {TABS.map((tab) => {
            const count = payouts.filter((p) => tab.statuses.includes(p.status)).length;
            return (
              <TouchableOpacity
                key={tab.key}
                onPress={() => setActiveTab(tab.key)}
                style={{ marginRight: 10 }}
                className={`px-4 py-2 rounded-full border ${activeTab === tab.key ? 'bg-amber-400 border-amber-400' : 'bg-white border-slate-200'}`}
              >
                <Text className={`font-ibm-bold text-xs ${activeTab === tab.key ? 'text-slate-900' : 'text-slate-500'}`}>
                  {tab.label} ({count})
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {visiblePayouts.length === 0 ? (
          <View className="items-center justify-center py-24">
            <FontAwesome name="exchange" size={28} color="#94a3b8" />
            <Text className="font-ibm-bold text-base text-slate-600 mt-4">ไม่มีรายการในหมวดนี้</Text>
          </View>
        ) : (
          visiblePayouts.map((payout) => {
            const style = PAYOUT_STATUS_COLOR[payout.status] || { color: '#64748b', bg: '#f1f5f9' };
            const bankName = BANKS.find((b) => b.code === payout.bank_code)?.name ?? payout.bank_code ?? '-';
            const isBusy = busyId === payout.id;
            const canMarkPaid = ['pending', 'failed', 'processing'].includes(payout.status);
            return (
              <View key={payout.id} className="bg-white rounded-xl border border-slate-200 mb-3 p-3.5">
                <View className="flex-row items-center justify-between mb-1.5">
                  <Text className="font-ibm-bold text-sm text-slate-800">{payout.order_no}</Text>
                  <View style={{ backgroundColor: style.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                    <Text className="font-ibm-bold" style={{ color: style.color, fontSize: 10 }}>
                      {PAYOUT_STATUS_LABEL[payout.status] || payout.status}
                    </Text>
                  </View>
                </View>
                <Text className="font-ibm text-xs text-slate-500">
                  {KIND_LABEL[payout.kind] || payout.kind} · ผู้รับ: {payout.recipient_name}
                </Text>
                <Text className="font-ibm text-xs text-slate-500 mt-0.5">
                  ธนาคาร: {bankName} · เลขบัญชี: {payout.account_no ?? '-'}
                </Text>
                {payout.account_name && (
                  <Text className="font-ibm text-xs text-slate-500 mt-0.5">ชื่อบัญชี: {payout.account_name}</Text>
                )}
                <Text className="font-ibm-bold text-sm text-[#5b8c4d] mt-1.5">{formatBaht(payout.amount)}</Text>
                <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">
                  ลองโอนแล้ว {payout.attempts} ครั้ง{payout.created_at ? ` · ${formatDateTime(payout.created_at)}` : ''}
                </Text>
                {payout.last_error && (
                  <Text className="font-ibm text-[11px] text-red-500 mt-1.5">ข้อผิดพลาดล่าสุด: {payout.last_error}</Text>
                )}

                {canMarkPaid && (
                  <View className="flex-row mt-3" style={{ gap: 8 }}>
                    {payout.status === 'failed' && (
                      <TouchableOpacity
                        onPress={() => retryPayout(payout)}
                        disabled={isBusy}
                        className="flex-1 flex-row items-center justify-center bg-emerald-50 border border-emerald-100 py-2.5 rounded-xl"
                      >
                        {isBusy ? <ActivityIndicator size="small" color="#059669" /> : (
                          <>
                            <FontAwesome name="refresh" size={11} color="#059669" />
                            <Text className="font-ibm-bold text-xs text-emerald-600 ml-1.5">ลองโอนใหม่</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      onPress={() => openMarkPaid(payout)}
                      disabled={isBusy}
                      className="flex-1 flex-row items-center justify-center bg-slate-50 border border-slate-200 py-2.5 rounded-xl"
                    >
                      <FontAwesome name="check" size={11} color="#475569" />
                      <Text className="font-ibm-bold text-xs text-slate-600 ml-1.5">บันทึกว่าโอนเองแล้ว</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={!!markTarget} animationType="slide" transparent onRequestClose={() => setMarkTarget(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-base text-slate-800">บันทึกการโอน {markTarget?.order_no}</Text>
              <TouchableOpacity onPress={() => setMarkTarget(null)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <Text className="font-ibm text-xs text-slate-500 mb-3">
              ใช้เมื่อโอนเงินด้วยตนเองผ่าน KBiz แล้ว ระบบจะไม่โอนซ้ำ
            </Text>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เลขอ้างอิงการโอน (จำเป็น)</Text>
            <TextInput
              value={markReference}
              onChangeText={setMarkReference}
              placeholder="เช่น เลขอ้างอิงจาก KBiz"
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-5"
            />
            <TouchableOpacity
              onPress={submitMarkPaid}
              disabled={isMarking}
              className={`py-4 rounded-xl items-center ${isMarking ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
            >
              {isMarking ? <ActivityIndicator color="white" /> : (
                <Text className="font-ibm-bold text-sm text-white">ยืนยันว่าโอนแล้ว</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
