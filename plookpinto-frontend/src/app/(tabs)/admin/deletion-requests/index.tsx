import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import {
  adminAccountCleanup,
  adminListDeletionRequests,
  adminProcessDeletion,
  type AdminDeletionRequestRow,
  type DeletionRequestStatus,
} from '../../../../lib/api/legal';
import { toThaiMessage } from '../../../../lib/errors';
import { formatThaiDateShort } from '../../../../lib/labels';

type TabKey = Extract<DeletionRequestStatus, 'pending' | 'approved' | 'rejected'>;

const TABS: { key: TabKey; label: string }[] = [
  { key: 'pending', label: 'รอดำเนินการ' },
  { key: 'approved', label: 'อนุมัติแล้ว' },
  { key: 'rejected', label: 'ไม่อนุมัติ' },
];

function displayName(row: AdminDeletionRequestRow): string {
  const full = [row.user.first_name, row.user.last_name].filter(Boolean).join(' ');
  return full || row.user.username;
}

export default function AdminDeletionRequestsScreen() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>('pending');
  const [rows, setRows] = useState<AdminDeletionRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);

  const [rejectTarget, setRejectTarget] = useState<AdminDeletionRequestRow | null>(null);
  const [rejectNote, setRejectNote] = useState('');

  const load = useCallback(async (status: TabKey) => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await adminListDeletionRequests({ p_status: status, p_limit: 100, p_offset: 0 });
      setRows(data);
    } catch (err) {
      setRows([]);
      setLoadError(toThaiMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(activeTab);
  }, [activeTab, load]);

  /** Edge `admin-account-cleanup`: idempotent, safe to retry. */
  const runCleanup = async (requestId: string): Promise<boolean> => {
    try {
      const out = await adminAccountCleanup(requestId);
      Alert.alert('ลบข้อมูลสำเร็จ', `ลบไฟล์ที่เกี่ยวข้องแล้ว ${out.removed_files} ไฟล์`);
      return true;
    } catch (err) {
      Alert.alert('ลบไฟล์ไม่สำเร็จ', `${toThaiMessage(err)}\n\nกรุณากด "ลองลบไฟล์อีกครั้ง"`);
      return false;
    }
  };

  const handleApprove = (row: AdminDeletionRequestRow) => {
    if (busyRef.current) return;
    Alert.alert(
      'อนุมัติการลบบัญชี',
      `ลบข้อมูลส่วนบุคคลของ "${displayName(row)}" (@${row.user.username}) อย่างถาวร ย้อนกลับไม่ได้\n\nต้องการดำเนินการใช่หรือไม่?`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'อนุมัติและลบข้อมูลส่วนบุคคล',
          style: 'destructive',
          onPress: async () => {
            busyRef.current = true;
            setBusyId(row.id);
            try {
              await adminProcessDeletion({ p_request_id: row.id, p_decision: 'approve' });
              await runCleanup(row.id);
            } catch (err) {
              Alert.alert('ไม่สามารถอนุมัติได้', toThaiMessage(err));
            } finally {
              busyRef.current = false;
              setBusyId(null);
              await load(activeTab);
            }
          },
        },
      ]
    );
  };

  const handleRetryCleanup = async (row: AdminDeletionRequestRow) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(row.id);
    try {
      await runCleanup(row.id);
    } finally {
      busyRef.current = false;
      setBusyId(null);
      await load(activeTab);
    }
  };

  const submitReject = async () => {
    if (!rejectTarget || busyRef.current) return;
    const note = rejectNote.trim();
    if (!note) {
      Alert.alert('แจ้งเตือน', 'กรุณาระบุเหตุผลการปฏิเสธ');
      return;
    }
    busyRef.current = true;
    setBusyId(rejectTarget.id);
    try {
      await adminProcessDeletion({ p_request_id: rejectTarget.id, p_decision: 'reject', p_note: note });
      setRejectTarget(null);
      setRejectNote('');
      await load(activeTab);
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  };

  const renderRow = (row: AdminDeletionRequestRow) => {
    const loadingRow = busyId === row.id;
    const isPending = row.status === 'pending';
    const needsCleanup = row.status === 'approved' && row.cleanup_done_at === null;
    return (
      <View key={row.id} className="bg-white rounded-xl border border-slate-200 mb-4 overflow-hidden">
        <View className="p-4">
          <View className="flex-row items-start justify-between">
            <View className="flex-1 pr-2">
              <Text className="font-ibm-bold text-base text-slate-800" numberOfLines={1}>
                {displayName(row)}
              </Text>
              <Text className="font-ibm text-xs text-slate-500 mt-0.5">
                @{row.user.username}
                {row.user.email ? ` · ${row.user.email}` : ''}
              </Text>
            </View>
            <View className="bg-slate-100 rounded-full px-2.5 py-1">
              <Text className="font-ibm-bold text-[10px] text-slate-600">ยอดกระเป๋า ฿{Number(row.user.wallet_balance).toFixed(2)}</Text>
            </View>
          </View>

          <Text className="font-ibm text-[11px] text-slate-500 mt-2">
            ส่งคำขอเมื่อ {formatThaiDateShort(row.requested_at)}
            {row.decided_at ? ` · ตัดสินเมื่อ ${formatThaiDateShort(row.decided_at)}` : ''}
          </Text>

          <View className="bg-[#f5f6f4] rounded-lg p-3 mt-3">
            <Text className="font-ibm-bold text-[10px] text-slate-500">เหตุผลที่ขอลบ</Text>
            <Text className="font-ibm text-xs text-slate-700 mt-1">{row.reason?.trim() ? row.reason : '— ไม่ได้ระบุ —'}</Text>
          </View>

          {row.blockers.length > 0 && (
            <View className="bg-red-50 border border-red-100 rounded-lg p-3 mt-3">
              <Text className="font-ibm-bold text-[10px] text-red-600">รายการที่ยังลบไม่ได้</Text>
              {row.blockers.map((b) => (
                <Text key={b.code} className="font-ibm text-xs text-red-500 mt-1">
                  • {b.text}
                </Text>
              ))}
            </View>
          )}

          {row.status === 'rejected' && row.admin_note && (
            <View className="bg-red-50 border border-red-100 rounded-lg p-3 mt-3">
              <Text className="font-ibm-bold text-[10px] text-red-600">เหตุผลที่ปฏิเสธ</Text>
              <Text className="font-ibm text-xs text-red-500 mt-1">{row.admin_note}</Text>
            </View>
          )}

          {row.status === 'approved' && (
            <Text className="font-ibm text-[11px] text-slate-500 mt-3">
              {row.cleanup_done_at
                ? `ลบไฟล์และบัญชี Auth แล้ว เมื่อ ${formatThaiDateShort(row.cleanup_done_at)}`
                : 'ลบข้อมูลในฐานข้อมูลแล้ว แต่ยังไม่ได้ลบไฟล์และบัญชี Auth'}
            </Text>
          )}
        </View>

        {(isPending || needsCleanup) && (
          <View className="flex-row border-t border-slate-100">
            {isPending && (
              <>
                <TouchableOpacity
                  onPress={() => {
                    setRejectTarget(row);
                    setRejectNote('');
                  }}
                  disabled={loadingRow}
                  className="flex-1 py-3 items-center border-r border-slate-100 active:bg-slate-50"
                >
                  <Text className="font-ibm-bold text-xs text-slate-600">ปฏิเสธ</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleApprove(row)}
                  disabled={loadingRow}
                  className="flex-1 py-3 items-center active:bg-red-50"
                >
                  {loadingRow ? (
                    <ActivityIndicator size="small" color="#dc2626" />
                  ) : (
                    <Text className="font-ibm-bold text-xs text-red-600">อนุมัติและลบข้อมูลส่วนบุคคล</Text>
                  )}
                </TouchableOpacity>
              </>
            )}
            {needsCleanup && (
              <TouchableOpacity
                onPress={() => handleRetryCleanup(row)}
                disabled={loadingRow}
                className="flex-1 py-3 items-center active:bg-slate-50"
              >
                {loadingRow ? (
                  <ActivityIndicator size="small" color="#5b8c4d" />
                ) : (
                  <Text className="font-ibm-bold text-xs text-[#5b8c4d]">ลองลบไฟล์อีกครั้ง</Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <View className="flex-1 bg-[#f8fafc]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="user-times" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-lg text-slate-800 ml-2">คำขอลบบัญชี</Text>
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
                className={`px-5 py-2 rounded-full border ${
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

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#fbbf24" />
        </View>
      ) : loadError ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-sm text-slate-700 mt-4 text-center">{loadError}</Text>
          <TouchableOpacity onPress={() => load(activeTab)} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
          showsVerticalScrollIndicator={false}
        >
          {rows.length === 0 ? (
            <View className="items-center justify-center py-24">
              <FontAwesome name="inbox" size={28} color="#94a3b8" />
              <Text className="font-ibm-bold text-base text-slate-600 mt-4">ไม่มีคำขอในหมวดหมู่นี้</Text>
            </View>
          ) : (
            rows.map(renderRow)
          )}
        </ScrollView>
      )}

      {/* Reject: note required */}
      <Modal visible={rejectTarget !== null} transparent animationType="slide" onRequestClose={() => setRejectTarget(null)}>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <Text className="font-ibm-bold text-base text-slate-800">ปฏิเสธคำขอลบบัญชี</Text>
            <Text className="font-ibm text-xs text-slate-500 mt-1">
              {rejectTarget ? `${displayName(rejectTarget)} (@${rejectTarget.user.username})` : ''}
            </Text>
            <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2.5 mt-4">
              <TextInput
                className="font-ibm-bold text-sm text-slate-800 p-0"
                placeholder="ระบุเหตุผล (จำเป็น) — ผู้ใช้จะเห็นข้อความนี้"
                placeholderTextColor="#a0aec0"
                value={rejectNote}
                onChangeText={setRejectNote}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                maxLength={500}
              />
            </View>
            <View className="flex-row mt-4" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => setRejectTarget(null)}
                className="flex-1 border border-slate-300 rounded-xl py-3 items-center justify-center"
              >
                <Text className="font-ibm-bold text-sm text-slate-700">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={submitReject}
                disabled={busyId !== null}
                className="flex-1 bg-slate-700 rounded-xl py-3 items-center justify-center"
              >
                {busyId !== null ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text className="font-ibm-bold text-sm text-white">ปฏิเสธคำขอ</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
