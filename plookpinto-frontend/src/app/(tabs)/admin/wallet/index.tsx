import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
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
import { API_BASE_URL } from '../../../../lib/api';
import { supabase } from '../../../../lib/supabase';

interface UserWalletItem {
  id: number;
  username: string;
  name: string;
  email: string;
  phone: string;
  wallet_balance: number;
  level: string;
}

interface AdminWalletLog {
  id: number;
  user_id: number;
  amount: string;
  type: string;
  reason: string;
  created_by: string;
  created_at: string;
}

const QUICK_AMOUNTS = [100, 300, 500, 1000, 2000];

export default function AdminWalletManagementScreen() {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<'users' | 'history'>('users');
  const [users, setUsers] = useState<UserWalletItem[]>([]);
  const [logs, setLogs] = useState<AdminWalletLog[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  // Modal State
  const [targetUser, setTargetUser] = useState<UserWalletItem | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [adjustType, setAdjustType] = useState<'credit' | 'debit'>('credit');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('แอดมินเติมเงินส่งเสริมการขาย');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    fetchUsers();
    fetchLogs();
  }, []);

  const fetchUsers = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('users')
        .select('id, username, first_name, last_name, email, phone, wallet_balance, level')
        .order('id', { ascending: true });

      if (error) throw error;
      setUsers(
        (data || []).map((u) => ({
          id: u.id,
          username: u.username || `user_${u.id}`,
          name: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || `User #${u.id}`,
          email: u.email || '-',
          phone: u.phone || '-',
          wallet_balance: Number(u.wallet_balance || 0),
          level: u.level || 'buyer',
        }))
      );
    } catch (err: any) {
      console.warn('Fetch users error:', err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchLogs = async () => {
    try {
      const { data, error } = await supabase
        .from('wallet_transactions')
        .select('id, user_id, amount, type, reason, created_by, created_at')
        .order('created_at', { ascending: false })
        .limit(40);

      if (!error && data) {
        setLogs(data as AdminWalletLog[]);
      }
    } catch (err: any) {
      console.warn('Fetch logs error:', err.message);
    }
  };

  const openAdjustModal = (u: UserWalletItem) => {
    setTargetUser(u);
    setAdjustType('credit');
    setAmount('');
    setReason('แอดมินเติมเงินเข้ากระเป๋า');
    setModalVisible(true);
  };

  const handleConfirmAdjust = async () => {
    if (!targetUser) return;
    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      Alert.alert('จำนวนเงินไม่ถูกต้อง', 'กรุณาระบุจำนวนเงินมากกว่า 0 บาท');
      return;
    }

    setIsSubmitting(true);
    try {
      const finalReason = reason.trim() || (adjustType === 'credit' ? 'แอดมินเติมเงิน' : 'แอดมินหักเงิน');

      // 1. Adjust wallet balance
      const { data: newBalance, error } = await supabase.rpc('adjust_wallet_balance', {
        p_user_id: targetUser.id,
        p_amount: numAmount,
        p_type: adjustType,
        p_reason: finalReason,
        p_created_by: 'admin-backoffice',
      });

      if (error) throw error;

      // 2. Insert direct user notification
      try {
        await supabase.from('notifications').insert([
          {
            user_id: targetUser.id,
            category: 'กระเป๋าเงิน',
            title: adjustType === 'credit' ? 'เงินเข้า MyWallet สำเร็จ 💰' : 'หักเงินจาก MyWallet',
            detail:
              adjustType === 'credit'
                ? `แอดมินได้เติมเงินเข้ากระเป๋าของคุณจำนวน ฿${numAmount.toLocaleString()} (${finalReason})`
                : `แอดมินได้ปรับลดยอดเงินในกระเป๋าของคุณจำนวน ฿${numAmount.toLocaleString()} (${finalReason})`,
            icon: 'credit-card',
            icon_color: adjustType === 'credit' ? '#5b8c4d' : '#ef4444',
            link_url: '/wallet',
            is_read: false,
          },
        ]);
      } catch (notifErr) {
        console.warn('Failed to insert user notification:', notifErr);
      }

      setModalVisible(false);
      Alert.alert(
        'ทำรายการสำเร็จ 🎉',
        `${adjustType === 'credit' ? 'เติมเงินให้' : 'หักเงินจาก'} คุณ "${targetUser.name}" เรียบร้อยแล้ว\nยอดคงเหลือล่าสุด: ฿${Number(newBalance).toLocaleString(undefined, { minimumFractionDigits: 2 })}`
      );

      // Refresh data
      fetchUsers();
      fetchLogs();
    } catch (err: any) {
      Alert.alert('เกิดข้อผิดพลาด', err.message || 'ไม่สามารถปรับยอดเงินได้');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      String(u.id).includes(q)
    );
  });

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      {/* Header */}
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1.5">กลับ</Text>
        </TouchableOpacity>
        <View className="items-center">
          <Text className="text-base font-ibm-bold text-slate-800">ระบบเติมเงินแอดมิน</Text>
          <Text className="text-[10px] font-ibm text-slate-400">Admin Wallet Management</Text>
        </View>
        <View className="w-12" />
      </View>

      {/* Tabs */}
      <View className="flex-row bg-white border-b border-slate-200/80 px-4 pt-2">
        <TouchableOpacity
          onPress={() => setActiveTab('users')}
          className={`flex-1 py-3 items-center border-b-2 ${
            activeTab === 'users' ? 'border-[#5b8c4d]' : 'border-transparent'
          }`}
        >
          <Text
            className={`text-xs ${
              activeTab === 'users' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-500'
            }`}
          >
            รายชื่อผู้ใช้และยอดเงิน ({users.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setActiveTab('history')}
          className={`flex-1 py-3 items-center border-b-2 ${
            activeTab === 'history' ? 'border-[#5b8c4d]' : 'border-transparent'
          }`}
        >
          <Text
            className={`text-xs ${
              activeTab === 'history' ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-500'
            }`}
          >
            ประวัติการทำรายการล่าสุด ({logs.length})
          </Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'users' ? (
        <View className="flex-1">
          {/* Info Banner */}
          <View className="bg-emerald-50 border-b border-emerald-200/80 px-4 py-2.5 flex-row items-center">
            <FontAwesome name="shield" size={14} color="#059669" />
            <Text className="font-ibm text-emerald-800 text-[11px] ml-2 flex-1">
              การเพิ่มเงินใน MyWallet ทำได้จากระบบหลังบ้านแอดมินเท่านั้น ลูกค้าไม่สามารถเติมเงินเองได้
            </Text>
          </View>

          {/* Search Box */}
          <View className="p-4 pb-2">
            <View className="bg-white border border-slate-200 rounded-xl px-3 py-2.5 flex-row items-center">
              <FontAwesome name="search" size={14} color="#94a3b8" />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="ค้นหาด้วยชื่อ, ชื่อผู้ใช้, อีเมล หรือ User ID..."
                placeholderTextColor="#94a3b8"
                className="flex-1 ml-2 font-ibm text-xs text-slate-800"
              />
              {search ? (
                <TouchableOpacity onPress={() => setSearch('')}>
                  <FontAwesome name="times-circle" size={14} color="#94a3b8" />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {isLoading ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator size="small" color="#5b8c4d" />
            </View>
          ) : (
            <ScrollView
              className="flex-1"
              contentContainerStyle={{ padding: 16, paddingTop: 6, paddingBottom: 40 }}
              showsVerticalScrollIndicator={false}
            >
              {filteredUsers.length === 0 ? (
                <View className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 items-center mt-4">
                  <FontAwesome name="user-times" size={24} color="#cbd5e1" />
                  <Text className="font-ibm-bold text-slate-400 text-xs mt-2">ไม่พบผู้ใช้งานที่ค้นหา</Text>
                </View>
              ) : (
                filteredUsers.map((u) => (
                  <View
                    key={u.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 mb-3 shadow-sm"
                  >
                    <View className="flex-row items-center justify-between mb-2 pb-2 border-b border-slate-100">
                      <View className="flex-row items-center flex-1 mr-2">
                        <View className="w-10 h-10 rounded-full bg-[#eaf4e2] items-center justify-center mr-2.5">
                          <FontAwesome name="user" size={16} color="#5b8c4d" />
                        </View>
                        <View className="flex-1">
                          <View className="flex-row items-center">
                            <Text className="font-ibm-bold text-slate-800 text-sm" numberOfLines={1}>
                              {u.name}
                            </Text>
                            <View
                              className={`ml-1.5 px-1.5 py-0.5 rounded ${
                                u.level === 'admin' ? 'bg-amber-100' : 'bg-blue-100'
                              }`}
                            >
                              <Text
                                className={`text-[9px] font-ibm-bold ${
                                  u.level === 'admin' ? 'text-amber-700' : 'text-blue-700'
                                }`}
                              >
                                {u.level === 'admin' ? 'แอดมิน' : 'ผู้ใช้'}
                              </Text>
                            </View>
                          </View>
                          <Text className="font-ibm text-slate-400 text-[10px]">
                            @{u.username} · ID: #{u.id}
                          </Text>
                        </View>
                      </View>

                      {/* Current Balance */}
                      <View className="items-end">
                        <Text className="text-[10px] font-ibm text-slate-400">ยอดคงเหลือ</Text>
                        <Text className="font-ibm-bold text-[#5b8c4d] text-base">
                          ฿{u.wallet_balance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </Text>
                      </View>
                    </View>

                    {/* Action Bar */}
                    <View className="flex-row items-center justify-between pt-1">
                      <Text className="font-ibm text-slate-400 text-[10px]">
                        อีเมล: {u.email}
                      </Text>
                      <TouchableOpacity
                        onPress={() => openAdjustModal(u)}
                        className="bg-[#5b8c4d] px-3.5 py-1.5 rounded-xl flex-row items-center active:bg-[#4a733e]"
                      >
                        <FontAwesome name="plus" size={10} color="#fff" />
                        <Text className="font-ibm-bold text-white text-xs ml-1.5">เติม/ปรับเงิน</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          )}
        </View>
      ) : (
        /* History Logs Tab */
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          showsVerticalScrollIndicator={false}
        >
          {logs.length === 0 ? (
            <View className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 items-center mt-4">
              <FontAwesome name="inbox" size={24} color="#cbd5e1" />
              <Text className="font-ibm-bold text-slate-400 text-xs mt-2">ยังไม่มีประวัติการทำรายการ</Text>
            </View>
          ) : (
            <View className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
              {logs.map((log, index) => (
                <View
                  key={log.id}
                  className={`flex-row items-center justify-between p-3.5 ${
                    index !== logs.length - 1 ? 'border-b border-slate-100' : ''
                  }`}
                >
                  <View className="flex-row items-center flex-1 pr-2">
                    <View
                      className={`w-9 h-9 rounded-xl items-center justify-center ${
                        log.type === 'credit' ? 'bg-[#e2edd9]' : 'bg-red-50'
                      }`}
                    >
                      <FontAwesome
                        name={log.type === 'credit' ? 'arrow-down' : 'arrow-up'}
                        size={13}
                        color={log.type === 'credit' ? '#5b8c4d' : '#ef4444'}
                      />
                    </View>
                    <View className="ml-3 flex-1">
                      <Text className="font-ibm-bold text-slate-800 text-xs" numberOfLines={1}>
                        {log.reason}
                      </Text>
                      <Text className="font-ibm text-slate-400 text-[10px] mt-0.5">
                        ผู้ใช้ #{log.user_id} · โดย {log.created_by} · {String(log.created_at).slice(0, 16)}
                      </Text>
                    </View>
                  </View>
                  <Text
                    className={`font-ibm-bold text-xs ${
                      log.type === 'credit' ? 'text-[#5b8c4d]' : 'text-rose-500'
                    }`}
                  >
                    {log.type === 'credit' ? '+' : '-'}฿{Number(log.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}

      {/* ─── ADJUST MODAL ─── */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-white rounded-t-3xl p-5 pb-8 shadow-2xl">
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <View className="flex-row items-center">
                <View className="w-8 h-8 rounded-full bg-[#eaf4e2] items-center justify-center mr-2.5">
                  <FontAwesome name="money" size={14} color="#5b8c4d" />
                </View>
                <View>
                  <Text className="font-ibm-bold text-slate-800 text-sm">
                    เติมเงินให้: {targetUser?.name}
                  </Text>
                  <Text className="font-ibm text-slate-400 text-[10px]">
                    ยอดคงเหลือปัจจุบัน: ฿{targetUser?.wallet_balance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center"
              >
                <FontAwesome name="times" size={14} color="#64748b" />
              </TouchableOpacity>
            </View>

            {/* Type Switcher */}
            <View className="flex-row mb-4" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => setAdjustType('credit')}
                className={`flex-1 flex-row items-center justify-center py-2.5 rounded-xl border ${
                  adjustType === 'credit' ? 'bg-emerald-50 border-emerald-500' : 'border-slate-200'
                }`}
              >
                <FontAwesome name="plus-circle" size={14} color={adjustType === 'credit' ? '#059669' : '#94a3b8'} />
                <Text
                  className={`font-ibm-bold text-xs ml-1.5 ${
                    adjustType === 'credit' ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  + เติมเงินเข้ากระเป๋า
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setAdjustType('debit')}
                className={`flex-1 flex-row items-center justify-center py-2.5 rounded-xl border ${
                  adjustType === 'debit' ? 'bg-rose-50 border-rose-500' : 'border-slate-200'
                }`}
              >
                <FontAwesome name="minus-circle" size={14} color={adjustType === 'debit' ? '#e11d48' : '#94a3b8'} />
                <Text
                  className={`font-ibm-bold text-xs ml-1.5 ${
                    adjustType === 'debit' ? 'text-rose-700' : 'text-slate-500'
                  }`}
                >
                  - หักเงินออกจากกระเป๋า
                </Text>
              </TouchableOpacity>
            </View>

            {/* Quick Chips */}
            <Text className="font-ibm-bold text-slate-700 text-xs mb-1.5">จำนวนเงินด่วน:</Text>
            <View className="flex-row flex-wrap mb-3" style={{ gap: 8 }}>
              {QUICK_AMOUNTS.map((a) => (
                <TouchableOpacity
                  key={a}
                  onPress={() => setAmount(String(a))}
                  className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-1.5"
                >
                  <Text className="font-ibm-bold text-xs text-slate-700">+{a.toLocaleString()}฿</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Amount Input */}
            <Text className="font-ibm-bold text-slate-700 text-xs mb-1">ระบุจำนวนเงิน (บาท):</Text>
            <View className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 flex-row items-center mb-3">
              <Text className="font-ibm-bold text-slate-400 text-lg mr-2">฿</Text>
              <TextInput
                value={amount}
                onChangeText={setAmount}
                placeholder="0.00"
                placeholderTextColor="#94a3b8"
                keyboardType="decimal-pad"
                className="flex-1 font-ibm-bold text-slate-800 text-lg"
              />
            </View>

            {/* Reason Input */}
            <Text className="font-ibm-bold text-slate-700 text-xs mb-1">เหตุผล / บันทึกรายการ:</Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="เช่น เติมเงินโปรโมชั่น, คืนเงินค่าสินค้า..."
              placeholderTextColor="#94a3b8"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 font-ibm text-xs text-slate-800 mb-5"
            />

            {/* Submit Button */}
            <TouchableOpacity
              onPress={handleConfirmAdjust}
              disabled={isSubmitting || !amount || Number(amount) <= 0}
              className={`py-3.5 rounded-2xl items-center flex-row justify-center shadow-md ${
                !amount || Number(amount) <= 0
                  ? 'bg-slate-300'
                  : adjustType === 'credit'
                  ? 'bg-[#5b8c4d] active:bg-[#4a733e]'
                  : 'bg-rose-600 active:bg-rose-700'
              }`}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <FontAwesome name="check-circle" size={16} color="white" />
                  <Text className="font-ibm-bold text-white text-sm ml-2">
                    {adjustType === 'credit'
                      ? `ยืนยันการเติมเงิน ฿${Number(amount || 0).toLocaleString()}`
                      : `ยืนยันการหักเงิน ฿${Number(amount || 0).toLocaleString()}`}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
