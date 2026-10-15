import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '../../../lib/supabase';

interface Promo {
  id: number;
  code: string;
  title: string;
  discount_type: 'percent' | 'fixed';
  discount_value: string;
  min_order_amount: string;
  expires_at: string | null;
}

export default function PromotionsScreen() {
  const [promos, setPromos] = useState<Promo[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      const fetchPromos = async () => {
        try {
          const { data, error } = await supabase
            .from('promo_codes')
            .select('*')
            .eq('is_active', true)
            .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
            .order('created_at', { ascending: false });
          if (!error && Array.isArray(data)) setPromos(data as unknown as Promo[]);
        } catch (error) {
          console.error('ดึงข้อมูลโปรโมชั่นล้มเหลว:', error);
        } finally {
          setIsLoading(false);
        }
      };
      setIsLoading(true);
      fetchPromos();
    }, [])
  );

  const describeDiscount = (p: Promo) =>
    p.discount_type === 'percent' ? `ลด ${Number(p.discount_value)}%` : `ลด ฿${Number(p.discount_value).toLocaleString()}`;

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
          <Text className="text-lg font-ibm-bold text-slate-800">โปรโมชั่น &amp; แคมเปญ</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1 p-4" contentContainerStyle={{ paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
          {promos.length === 0 ? (
            <View className="bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="gift" size={26} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2">ยังไม่มีโปรโมชั่นในขณะนี้</Text>
            </View>
          ) : (
            promos.map((p) => (
              <View key={p.id} className="bg-white rounded-xl border border-slate-200 p-4 mb-3 flex-row">
                <View className="mr-3">
                  <FontAwesome name="gift" size={24} color="#d97706" />
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-ibm-bold text-slate-800">{p.title}</Text>
                  <Text className="text-[11px] font-ibm-bold text-slate-500 mt-1">
                    {describeDiscount(p)}
                    {Number(p.min_order_amount) > 0 ? ` เมื่อซื้อขั้นต่ำ ฿${Number(p.min_order_amount).toLocaleString()}` : ''}
                  </Text>
                  <View className="flex-row items-center justify-between mt-2.5">
                    <View className="border border-dashed rounded-xl px-2 py-1 border-amber-500">
                      <Text className="text-[10px] font-ibm-bold text-amber-600">{p.code}</Text>
                    </View>
                    <Text className="text-[10px] font-ibm-bold text-slate-400">
                      {p.expires_at ? `หมดเขต ${new Date(p.expires_at).toLocaleDateString('th-TH')}` : 'ใช้ได้ต่อเนื่อง'}
                    </Text>
                  </View>
                </View>
              </View>
            ))
          )}

          <Text className="text-[11px] font-ibm-bold text-slate-400 text-center mt-2">
            กรอกโค้ดนี้ในหน้าตะกร้าสินค้าตอนชำระเงินเพื่อรับส่วนลด
          </Text>
        </ScrollView>
      )}
    </View>
  );
}
