import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
  adminIssueCoupon,
  adminListCoupons,
  adminVoidCoupon,
  type AdminCouponRow,
  type CouponStatus,
} from '../../../../lib/api/coupons';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { formatThaiDateShort } from '../../../../lib/labels';
import { supabase } from '../../../../lib/supabase';
import { escapeLike, parseMoney } from '../../../../lib/validate';

/** DESIGN-V3 B.9 / C.5 (FE-5): coupon list, manual issue, and void. Coupons are separate from
 * promo codes. Status is derived server-side: used > void > expired > active. */
const PAGE_SIZE = 50;
const NOTE_MAX = 200;
const VOID_REASON_MIN = 3;
const AMOUNT_MAX = 100000;

type FilterKey = 'all' | CouponStatus;
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'active', label: 'ใช้ได้' },
  { key: 'used', label: 'ใช้แล้ว' },
  { key: 'expired', label: 'หมดอายุ' },
  { key: 'void', label: 'ยกเลิก' },
];

const STATUS_STYLE: Record<CouponStatus, { label: string; color: string; bg: string }> = {
  active: { label: 'ใช้ได้', color: '#059669', bg: '#ecfdf5' },
  used: { label: 'ใช้แล้ว', color: '#2563eb', bg: '#eff6ff' },
  expired: { label: 'หมดอายุ', color: '#64748b', bg: '#f1f5f9' },
  void: { label: 'ยกเลิก', color: '#dc2626', bg: '#fef2f2' },
};

interface UserHit {
  id: number;
  username: string;
}

export default function AdminCouponsScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState<FilterKey>('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  const [coupons, setCoupons] = useState<AdminCouponRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isFetching, setIsFetching] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);

  // Issue form
  const [formOpen, setFormOpen] = useState(false);
  const [userQuery, setUserQuery] = useState('');
  const [userHits, setUserHits] = useState<UserHit[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserHit | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [issuing, setIssuing] = useState(false);

  // Void modal
  const [voidTarget, setVoidTarget] = useState<AdminCouponRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);

  // Debounce search input (300 ms).
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchCoupons = useCallback(async () => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const rows = await adminListCoupons({
        p_status: filter === 'all' ? null : filter,
        p_search: search === '' ? null : search,
        p_limit: PAGE_SIZE,
        p_offset: 0,
      });
      setCoupons(rows);
      setHasMore(rows.length === PAGE_SIZE);
    } catch {
      setCoupons([]);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, [filter, search]);

  useEffect(() => {
    fetchCoupons();
  }, [fetchCoupons]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const rows = await adminListCoupons({
        p_status: filter === 'all' ? null : filter,
        p_search: search === '' ? null : search,
        p_limit: PAGE_SIZE,
        p_offset: coupons.length,
      });
      setCoupons((prev) => [...prev, ...rows]);
      setHasMore(rows.length === PAGE_SIZE);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setLoadingMore(false);
    }
  };

  const searchUsers = async () => {
    const q = userQuery.trim();
    if (q.length < 2) {
      Alert.alert('ข้อผิดพลาด', 'กรุณาพิมพ์ชื่อผู้ใช้อย่างน้อย 2 ตัวอักษร');
      return;
    }
    setSearchingUsers(true);
    try {
      const { data, error } = await supabase
        .from('users')
        .select('id, username')
        .ilike('username', `%${escapeLike(q)}%`)
        .limit(10);
      if (error) throw error;
      setUserHits((data ?? []) as UserHit[]);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setSearchingUsers(false);
    }
  };

  const handleIssue = async () => {
    if (issuing) return;
    if (!selectedUser) {
      Alert.alert('ข้อผิดพลาด', 'กรุณาเลือกผู้ใช้ที่จะรับคูปอง');
      return;
    }
    const amount = parseMoney(amountInput, { max: AMOUNT_MAX });
    if (amount === null) {
      Alert.alert('ข้อผิดพลาด', `กรุณากรอกมูลค่าคูปองให้ถูกต้อง (1 - ${AMOUNT_MAX.toLocaleString()} บาท)`);
      return;
    }
    const note = noteInput.trim();
    if (note.length > NOTE_MAX) {
      Alert.alert('ข้อผิดพลาด', `หมายเหตุต้องไม่เกิน ${NOTE_MAX} ตัวอักษร`);
      return;
    }
    setIssuing(true);
    try {
      const result = await adminIssueCoupon({ p_user_id: selectedUser.id, p_amount: amount, p_note: note });
      Alert.alert(
        'ออกคูปองสำเร็จ',
        `รหัส ${result.code}\nมูลค่า ฿${result.amount.toLocaleString()} · หมดอายุ ${formatDateTime(result.expires_at)}`
      );
      setAmountInput('');
      setNoteInput('');
      setSelectedUser(null);
      setUserHits([]);
      setUserQuery('');
      setFormOpen(false);
      await fetchCoupons();
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setIssuing(false);
    }
  };

  const confirmVoid = async () => {
    if (!voidTarget || voiding) return;
    const reason = voidReason.trim();
    if (reason.length < VOID_REASON_MIN) {
      Alert.alert('ข้อผิดพลาด', `กรุณาระบุเหตุผลอย่างน้อย ${VOID_REASON_MIN} ตัวอักษร`);
      return;
    }
    setVoiding(true);
    try {
      await adminVoidCoupon({ p_coupon_id: voidTarget.id, p_reason: reason });
      setCoupons((prev) => prev.map((c) => (c.id === voidTarget.id ? { ...c, status: 'void' } : c)));
      setVoidTarget(null);
      Alert.alert('สำเร็จ', 'ยกเลิกคูปองแล้ว');
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setVoiding(false);
    }
  };

  const header = (
    <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
      <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
        <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
      </TouchableOpacity>
      <View className="flex-row items-center">
        <FontAwesome name="ticket" size={18} color="#5b8c4d" />
        <Text className="font-ibm-bold text-base text-slate-800 ml-2">คูปอง</Text>
      </View>
      <View className="w-14" />
    </View>
  );

  const issueCard = (
    <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
      <TouchableOpacity onPress={() => setFormOpen((v) => !v)} className="flex-row items-center justify-between">
        <Text className="font-ibm-bold text-sm text-slate-800">ออกคูปองให้ผู้ใช้</Text>
        <FontAwesome name={formOpen ? 'chevron-up' : 'chevron-down'} size={12} color="#64748b" />
      </TouchableOpacity>

      {formOpen && (
        <View className="mt-4">
          <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ค้นหาผู้ใช้ (ชื่อผู้ใช้)</Text>
          <View className="flex-row" style={{ gap: 8 }}>
            <TextInput
              value={userQuery}
              onChangeText={setUserQuery}
              autoCapitalize="none"
              placeholder="พิมพ์ชื่อผู้ใช้"
              placeholderTextColor="#94a3b8"
              onSubmitEditing={searchUsers}
              className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800"
            />
            <TouchableOpacity onPress={searchUsers} disabled={searchingUsers} className="bg-slate-700 rounded-xl px-4 items-center justify-center">
              {searchingUsers ? <ActivityIndicator color="white" /> : <Text className="font-ibm-bold text-xs text-white">ค้นหา</Text>}
            </TouchableOpacity>
          </View>

          {userHits.length > 0 && (
            <View className="mt-2 border border-slate-200 rounded-xl overflow-hidden">
              {userHits.map((u) => (
                <TouchableOpacity
                  key={u.id}
                  onPress={() => setSelectedUser(u)}
                  className={`px-4 py-3 ${selectedUser?.id === u.id ? 'bg-emerald-50' : 'bg-white'} border-b border-slate-100`}
                >
                  <Text className="font-ibm-bold text-xs text-slate-700">{u.username}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          {selectedUser && (
            <Text className="font-ibm text-xs text-emerald-700 mt-2">เลือกแล้ว: {selectedUser.username}</Text>
          )}

          <Text className="font-ibm-bold text-xs text-slate-600 mt-4 mb-1.5">มูลค่า (฿, 1 - {AMOUNT_MAX.toLocaleString()})</Text>
          <TextInput
            value={amountInput}
            onChangeText={setAmountInput}
            keyboardType="decimal-pad"
            placeholder="เช่น 50"
            placeholderTextColor="#94a3b8"
            className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-3"
          />

          <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หมายเหตุ (ไม่บังคับ)</Text>
          <TextInput
            value={noteInput}
            onChangeText={setNoteInput}
            maxLength={NOTE_MAX}
            placeholder="เช่น ชดเชยสินค้าไม่ครบ"
            placeholderTextColor="#94a3b8"
            className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-4"
          />

          <TouchableOpacity
            onPress={handleIssue}
            disabled={issuing}
            className={`py-3.5 rounded-xl items-center ${issuing ? 'bg-slate-400' : 'bg-[#6b9649]'}`}
          >
            {issuing ? <ActivityIndicator color="white" /> : <Text className="font-ibm-bold text-sm text-white">ออกคูปอง</Text>}
          </TouchableOpacity>
          <Text className="font-ibm text-[10px] text-slate-400 mt-2">
            อายุคูปองใช้ค่าตั้งต้นจากการตั้งค่าระบบ · ผู้ซื้อจะได้รับการแจ้งเตือน
          </Text>
        </View>
      )}
    </View>
  );

  const body = (() => {
    if (isFetching && coupons.length === 0) {
      return (
        <View className="py-16 items-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      );
    }
    if (loadError) {
      return (
        <View className="py-16 items-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดคูปองไม่สำเร็จ</Text>
          <TouchableOpacity onPress={fetchCoupons} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (coupons.length === 0) {
      return (
        <View className="py-16 items-center">
          <FontAwesome name="ticket" size={28} color="#94a3b8" />
          <Text className="font-ibm-bold text-base text-slate-600 mt-4">ไม่พบคูปอง</Text>
        </View>
      );
    }
    return (
      <>
        {coupons.map((c) => {
          const style = STATUS_STYLE[c.status];
          const canVoid = c.status === 'active' || c.status === 'expired';
          return (
            <View key={c.id} className="bg-white rounded-xl border border-slate-200 p-3.5 mb-3">
              <View className="flex-row items-center justify-between mb-1">
                <Text className="font-ibm-bold text-sm text-slate-800" selectable>{c.code}</Text>
                <View style={{ backgroundColor: style.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                  <Text className="font-ibm-bold" style={{ color: style.color, fontSize: 10 }}>{style.label}</Text>
                </View>
              </View>
              <Text className="font-ibm-bold text-base text-[#5b8c4d]">฿{Number(c.amount).toLocaleString()}</Text>
              <Text className="font-ibm text-xs text-slate-500 mt-1">
                ผู้ถือ: {c.owner.username} · หมดอายุ {formatThaiDateShort(c.expires_at)}
              </Text>
              {c.used_order_id !== null && (
                <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">
                  ใช้กับออเดอร์ #{c.used_order_id}{c.used_at ? ` เมื่อ ${formatDateTime(c.used_at)}` : ''}
                </Text>
              )}
              {c.refund_request_id && (
                <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ออกจากการอนุมัติคืนเงิน</Text>
              )}
              {c.issued_by_username && (
                <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ออกโดย {c.issued_by_username}</Text>
              )}
              {c.note ? <Text className="font-ibm text-[10px] text-slate-500 mt-0.5">หมายเหตุ: {c.note}</Text> : null}

              {canVoid && (
                <TouchableOpacity
                  onPress={() => {
                    setVoidTarget(c);
                    setVoidReason('');
                  }}
                  className="mt-3 bg-red-50 border border-red-100 py-2 rounded-xl items-center"
                >
                  <Text className="font-ibm-bold text-xs text-red-500">ยกเลิกคูปอง</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}
        {hasMore && (
          <TouchableOpacity onPress={loadMore} disabled={loadingMore} className="bg-white border border-slate-200 rounded-xl py-3 items-center">
            {loadingMore ? <ActivityIndicator color="#5b8c4d" /> : <Text className="font-ibm-bold text-xs text-slate-600">โหลดเพิ่ม</Text>}
          </TouchableOpacity>
        )}
      </>
    );
  })();

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {header}
      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {issueCard}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 12 }}>
          {FILTERS.map((f) => (
            <TouchableOpacity
              key={f.key}
              onPress={() => setFilter(f.key)}
              style={{ marginRight: 8 }}
              className={`px-4 py-2 rounded-xl border ${filter === f.key ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
            >
              <Text className={`font-ibm-bold text-xs ${filter === f.key ? 'text-white' : 'text-slate-500'}`}>{f.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <TextInput
          value={searchInput}
          onChangeText={setSearchInput}
          autoCapitalize="characters"
          placeholder="ค้นหารหัสคูปอง หรือชื่อผู้ใช้"
          placeholderTextColor="#94a3b8"
          className="bg-white border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-4"
        />

        {body}
      </ScrollView>

      <Modal visible={voidTarget !== null} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-4">
              <Text className="font-ibm-bold text-base text-slate-800">ยกเลิกคูปอง</Text>
              <TouchableOpacity onPress={() => setVoidTarget(null)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            {voidTarget && (
              <Text className="font-ibm text-xs text-slate-500 mb-4">
                {voidTarget.code} · ฿{Number(voidTarget.amount).toLocaleString()} · ผู้ถือ {voidTarget.owner.username}
              </Text>
            )}
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เหตุผล (อย่างน้อย {VOID_REASON_MIN} ตัวอักษร)</Text>
            <TextInput
              value={voidReason}
              onChangeText={setVoidReason}
              multiline
              textAlignVertical="top"
              placeholder="เช่น ออกคูปองผิดผู้ใช้"
              placeholderTextColor="#94a3b8"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-6"
              style={{ minHeight: 80 }}
            />
            <TouchableOpacity
              onPress={confirmVoid}
              disabled={voiding}
              className={`py-4 rounded-xl items-center ${voiding ? 'bg-slate-400' : 'bg-red-500'}`}
            >
              {voiding ? <ActivityIndicator color="white" /> : <Text className="font-ibm-bold text-sm text-white">ยืนยันยกเลิกคูปอง</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
