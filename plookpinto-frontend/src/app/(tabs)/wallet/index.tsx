import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { formatDateTime } from '../../../lib/format';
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

  useFocusEffect(
    useCallback(() => {
      const fetchWallet = async () => {
        try {
          const userId = await SecureStore.getItemAsync('userId');
          if (!userId) {
            setIsLoading(false);
            return;
          }
          const [{ data: user }, { data: txs }] = await Promise.all([
            supabase.from('users').select('wallet_balance').eq('id', userId).maybeSingle(),
            supabase
              .from('wallet_transactions')
              .select('id, amount, type, reason, created_at')
              .eq('user_id', userId)
              .order('created_at', { ascending: false })
              .limit(50),
          ]);
          if (user) {
            setBalance(Number(user.wallet_balance));
            setTransactions(
              (txs || []).map((t) => ({ ...t, created_at: formatDateTime(t.created_at) }))
            );
          }
        } catch (error) {
          console.error('ดึงข้อมูลกระเป๋าเงินล้มเหลว:', error);
        } finally {
          setIsLoading(false);
        }
      };

      setIsLoading(true);
      fetchWallet();
    }, [])
  );

  const showDirectPayInfo = () => {
    Alert.alert(
      'ระบบการชำระเงิน PlookPinto',
      'ปัจจุบันระบบรองรับการกดสั่งซื้อแล้วชำระเงินตรงทันทีผ่าน PromptPay QR หรือ Mobile Banking โดยไม่ต้องเติมเงินเข้ากระเป๋าอีกต่อไป\n\nส่วนการเพิ่มเงินเข้ากระเป๋า MyWallet นี้ จะได้รับการจัดการและเติมเงินจากระบบหลังบ้านของแอดมินเท่านั้น (เช่น สิทธิประโยชน์ เงินคืน หรือโปรโมชั่นพิเศษ)',
      [{ text: 'รับทราบ' }]
    );
  };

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
        <TouchableOpacity onPress={showDirectPayInfo} className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center">
          <FontAwesome name="info" size={14} color="#5b8c4d" />
        </TouchableOpacity>
      </View>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
          {/* Wallet Balance Card */}
          <View className="mx-4 mt-5 bg-[#5b8c4d] rounded-2xl p-5 shadow-sm">
            <View className="flex-row items-center justify-between">
              <Text className="text-xs font-ibm-bold text-[#e2edd9]">ยอดเงินคงเหลือในกระเป๋า</Text>
              <View className="bg-white/20 px-2 py-0.5 rounded-full">
                <Text className="text-[10px] font-ibm-bold text-white">จัดการโดยแอดมิน</Text>
              </View>
            </View>

            <Text className="text-3xl font-ibm-bold text-white mt-1.5">
              ฿ {balance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </Text>

            <View className="mt-4 pt-3 border-t border-white/20 flex-row items-center justify-between">
              <View className="flex-row items-center flex-1 mr-2">
                <FontAwesome name="shield" size={12} color="#e2edd9" />
                <Text className="text-[11px] font-ibm text-[#f0f9eb] ml-1.5">
                  เพิ่มเงินโดยระบบหลังบ้านของแอดมินเท่านั้น
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => router.push('/(tabs)/home')}
                className="bg-white/25 rounded-xl px-3 py-1.5 active:bg-white/40"
              >
                <Text className="text-xs font-ibm-bold text-white">สั่งซื้อสินค้า</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* New Direct Payment Notice */}
          <View className="mx-4 mt-4 bg-emerald-50 border border-emerald-200/80 rounded-2xl p-4 flex-row items-start">
            <View className="w-9 h-9 rounded-xl bg-emerald-500/15 items-center justify-center mr-3 mt-0.5">
              <FontAwesome name="bolt" size={16} color="#059669" />
            </View>
            <View className="flex-1">
              <Text className="font-ibm-bold text-emerald-900 text-xs">
                จ่ายเงินได้ทันที ไม่ต้องเติมเงินเข้ากระเป๋า
              </Text>
              <Text className="font-ibm text-emerald-800 text-[11px] mt-1 leading-4">
                เมื่อกดสั่งซื้อสินค้า คุณสามารถสแกน PromptPay QR หรือโอนผ่านธนาคารเพื่อชำระเงินได้ทันทีตามราคาสินค้าเป๊ะๆ ไม่ต้องกรอกจำนวนเงิน และไม่ต้องเติมเงินเข้าสู่ระบบอีกต่อไป
              </Text>
            </View>
          </View>

          {/* Transaction History Section */}
          <View className="mx-4 mt-6 mb-3 flex-row items-center justify-between">
            <Text className="text-sm font-ibm-bold text-slate-800">ประวัติการทำรายการ</Text>
            <Text className="text-[11px] font-ibm text-slate-400">ล่าสุด 50 รายการ</Text>
          </View>

          {transactions.length === 0 ? (
            <View className="mx-4 bg-white rounded-2xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="inbox" size={24} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2">ยังไม่มีประวัติการทำรายการ</Text>
              <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">เมื่อแอดมินเติมเงินหรือทำรายการ จะแสดงที่นี่</Text>
            </View>
          ) : (
            <View className="mx-4 bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
              {transactions.map((tx, index) => (
                <View
                  key={tx.id}
                  className={`flex-row items-center justify-between p-3.5 ${
                    index !== transactions.length - 1 ? 'border-b border-slate-100' : ''
                  }`}
                >
                  <View className="flex-row items-center flex-1 pr-2">
                    <View
                      className={`w-9 h-9 rounded-xl items-center justify-center ${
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
                    {Number(tx.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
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
