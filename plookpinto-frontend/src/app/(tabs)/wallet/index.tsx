import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { listMyCoupons } from '../../../lib/api/coupons';
import { formatDateTime } from '../../../lib/format';
import { supabase } from '../../../lib/supabase';

// ref_type labels per supabase/DESIGN-V2.md C.5 `wallet_transactions.ref_type`.
const REF_TYPE_FALLBACK_LABEL: Record<string, string> = {
  order: 'ชำระค่าสินค้า',
  refund: 'คืนเงิน',
  topup: 'เติมเงิน',
  admin: 'ปรับปรุงโดยผู้ดูแลระบบ',
  legacy: 'รายการเดิม',
};

interface Transaction {
  id: number;
  amount: string;
  type: 'credit' | 'debit';
  reason: string;
  ref_type: string | null;
  created_at: string;
}

export default function WalletScreen() {
  const router = useRouter();
  const { status, profile, refreshProfile, lastError } = useAuth();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // Number of usable (active) coupons; null while unknown. A failure here never blocks the wallet.
  const [activeCouponCount, setActiveCouponCount] = useState<number | null>(null);

  const isLoggedIn = status === 'signedIn';
  const balance = profile?.wallet_balance ?? 0;

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      const fetchWallet = async () => {
        // Auth still bootstrapping: keep the spinner. Do NOT fall through to the "signed out"
        // branch (the finally below would otherwise clear isLoading and flash the login prompt).
        if (status === 'loading') return;
        setIsLoading(true);
        setHasError(false);
        try {
          if (status !== 'signedIn' || !profile) return;
          await refreshProfile();
          const { data: txs, error: txError } = await supabase
            .from('wallet_transactions')
            .select('id, amount, type, reason, ref_type, created_at')
            .eq('user_id', profile.id)
            .order('created_at', { ascending: false })
            .limit(50);
          if (!isActive) return;
          if (txError) {
            setHasError(true);
            return;
          }
          setTransactions((txs || []).map((t) => ({ ...t, created_at: formatDateTime(t.created_at) })));
          try {
            const coupons = await listMyCoupons();
            if (isActive) setActiveCouponCount(coupons.filter((c) => c.status === 'active').length);
          } catch {
            if (isActive) setActiveCouponCount(null);
          }
        } catch (error) {
          console.error('ดึงข้อมูลกระเป๋าเงินล้มเหลว:', error);
          if (isActive) setHasError(true);
        } finally {
          if (isActive) setIsLoading(false);
        }
      };

      fetchWallet();
      return () => {
        isActive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reloadKey, status, profile?.id])
  );

  const notReady = () =>
    Alert.alert('ยังไม่เปิดให้บริการ', 'ระบบถอนเงินจริงยังไม่เปิดใช้งานในขณะนี้ครับ กรุณาติดต่อแอดมิน');

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <Link href="/account" asChild>
          <TouchableOpacity className="flex-row items-center">
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
            <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
          </TouchableOpacity>
        </Link>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">MyWallet</Text>
        </View>
        <View className="w-10" />
      </View>

      {status === 'loading' && lastError ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-circle" size={40} color="#cbd5e1" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">
            โหลดข้อมูลบัญชีไม่สำเร็จ กรุณาลองใหม่
          </Text>
          <TouchableOpacity
            onPress={() => void refreshProfile()}
            className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl"
          >
            <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : isLoading || status === 'loading' ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : !isLoggedIn ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="user-circle-o" size={40} color="#cbd5e1" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">
            กรุณาเข้าสู่ระบบเพื่อดูยอดเงินและประวัติการทำรายการ
          </Text>
          <TouchableOpacity
            onPress={() => router.push('/login' as any)}
            className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl"
          >
            <Text className="font-ibm-bold text-white text-sm">เข้าสู่ระบบ</Text>
          </TouchableOpacity>
        </View>
      ) : hasError ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-circle" size={40} color="#cbd5e1" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">
            ดึงข้อมูลกระเป๋าเงินไม่สำเร็จ กรุณาลองใหม่
          </Text>
          <TouchableOpacity
            onPress={() => setReloadKey((k) => k + 1)}
            className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl"
          >
            <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
          <View className="mx-4 mt-5 bg-[#5b8c4d] rounded-xl p-5">
            <Text className="text-xs font-ibm-bold text-[#e2edd9]">ยอดเงินคงเหลือ</Text>
            <Text className="text-3xl font-ibm-bold text-white mt-1">
              ฿ {balance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </Text>

            <View className="flex-row mt-5">
              <TouchableOpacity
                onPress={() => router.push('/wallet/topup')}
                className="flex-1 bg-white/15 border border-white/40 rounded-xl py-2.5 mr-2 items-center flex-row justify-center"
              >
                <FontAwesome name="plus-circle" size={13} color="white" />
                <Text className="text-xs font-ibm-bold text-white ml-1.5">เติมเงิน</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={notReady}
                className="flex-1 bg-white/15 border border-white/40 rounded-xl py-2.5 ml-2 items-center flex-row justify-center"
              >
                <FontAwesome name="arrow-circle-o-up" size={13} color="white" />
                <Text className="text-xs font-ibm-bold text-white ml-1.5">ถอนเงิน</Text>
              </TouchableOpacity>
            </View>
          </View>

          <TouchableOpacity
            onPress={() => router.push('/coupons' as any)}
            className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 p-3.5 flex-row items-center"
          >
            <View className="w-9 h-9 rounded-full bg-[#fdf3e1] items-center justify-center">
              <FontAwesome name="ticket" size={14} color="#d97706" />
            </View>
            <Text className="flex-1 text-sm font-ibm-bold text-slate-800 ml-3">
              คูปองของฉัน{activeCouponCount !== null ? ` (${activeCouponCount} ใบที่ใช้ได้)` : ''}
            </Text>
            <FontAwesome name="chevron-right" size={12} color="#94a3b8" />
          </TouchableOpacity>

          <View className="mx-4 mt-6 mb-3 flex-row items-center justify-between">
            <Text className="text-sm font-ibm-bold text-slate-800">ประวัติการทำรายการ</Text>
          </View>

          {transactions.length === 0 ? (
            <View className="mx-4 bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="inbox" size={22} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2">ยังไม่มีประวัติการทำรายการ</Text>
            </View>
          ) : (
            <View className="mx-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
              {transactions.map((tx, index) => (
                <View
                  key={tx.id}
                  className={`flex-row items-center justify-between p-3.5 ${
                    index !== transactions.length - 1 ? 'border-b border-slate-100' : ''
                  }`}
                >
                  <View className="flex-row items-center flex-1 pr-2">
                    <View
                      className={`w-9 h-9 rounded-full items-center justify-center ${
                        tx.type === 'credit' ? 'bg-[#e2edd9]' : 'bg-red-50'
                      }`}
                    >
                      <FontAwesome
                        name={tx.type === 'credit' ? 'arrow-down' : 'arrow-up'}
                        size={13}
                        color={tx.type === 'credit' ? '#5b8c4d' : '#ef4444'}
                      />
                    </View>
                    <View className="ml-3 flex-1">
                      <Text className="text-xs font-ibm-bold text-slate-800" numberOfLines={1}>
                        {tx.reason || (tx.ref_type ? REF_TYPE_FALLBACK_LABEL[tx.ref_type] : null) || 'รายการกระเป๋าเงิน'}
                      </Text>
                      <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">{tx.created_at}</Text>
                    </View>
                  </View>
                  <Text className={`text-xs font-ibm-bold ${tx.type === 'credit' ? 'text-[#5b8c4d]' : 'text-red-500'}`}>
                    {tx.type === 'credit' ? '+' : '-'}
                    {Number(tx.amount).toLocaleString()}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}
