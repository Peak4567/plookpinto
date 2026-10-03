import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { formatDateTime } from '../../../lib/format';
import { getSession } from '../../../lib/session';
import { supabase } from '../../../lib/supabase';

interface Transaction {
  id: number;
  amount: string;
  type: 'credit' | 'debit';
  reason: string;
  created_at: string;
}

export default function WalletScreen() {
  const router = useRouter();
  const [balance, setBalance] = useState(0);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      const fetchWallet = async () => {
        setIsLoading(true);
        setHasError(false);
        try {
          const session = await getSession();
          if (!isActive) return;
          if (!session) {
            setIsLoggedIn(false);
            setIsLoading(false);
            return;
          }
          setIsLoggedIn(true);
          const [{ data: user, error: userError }, { data: txs, error: txError }] = await Promise.all([
            supabase.from('users').select('wallet_balance').eq('id', session.userId).maybeSingle(),
            supabase
              .from('wallet_transactions')
              .select('id, amount, type, reason, created_at')
              .eq('user_id', session.userId)
              .order('created_at', { ascending: false })
              .limit(50),
          ]);
          if (!isActive) return;
          if (userError || txError || !user) {
            setHasError(true);
            return;
          }
          setBalance(Number(user.wallet_balance));
          setTransactions(
            (txs || []).map((t) => ({ ...t, created_at: formatDateTime(t.created_at) }))
          );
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
    }, [reloadKey])
  );

  const notReady = () =>
    Alert.alert('ยังไม่เปิดให้บริการ', 'ระบบธนาคาร/ช่องทางเติม-ถอนเงินจริงยังไม่เปิดใช้งานในขณะนี้ครับ กรุณาติดต่อแอดมินเพื่อเติมเงินเข้ากระเป๋า');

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

      {isLoading ? (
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
                        {tx.reason}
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
