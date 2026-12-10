import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { supabase } from '../../../lib/supabase';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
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
    <View className="flex-1 bg-page">
      <ScreenHeader title={'โปรโมชั่นและแคมเปญ'}/>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1 p-4" contentContainerStyle={{ flexGrow: 1, paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
          {promos.length === 0 ? (
            <View className="bg-white rounded-card border border-dashed border-line p-8 items-center">
              <Ionicons name="gift-outline" size={26} color={colors.ink4} />
              <Text className="text-small font-kanit-medium text-ink-3 mt-2">ยังไม่มีโปรโมชั่นในขณะนี้</Text>
            </View>
          ) : (
            promos.map((p) => (
              <View key={p.id} className="bg-white rounded-card border border-line p-4 mb-3 flex-row">
                <View className="mr-3">
                  <Ionicons name="gift-outline" size={24} color={colors.warn} />
                </View>
                <View className="flex-1">
                  <Text className="text-body font-kanit-medium text-ink">{p.title}</Text>
                  <Text className="text-caption font-kanit-medium text-ink-3 mt-1">
                    {describeDiscount(p)}
                    {Number(p.min_order_amount) > 0 ? ` เมื่อซื้อขั้นต่ำ ฿${Number(p.min_order_amount).toLocaleString()}` : ''}
                  </Text>
                  <View className="flex-row items-center justify-between mt-2.5">
                    <View className="border border-dashed rounded-card px-2 py-1 border-amber-500">
                      <Text className="text-caption font-kanit-medium text-warn">{p.code}</Text>
                    </View>
                    <Text className="text-caption font-kanit-medium text-ink-3">
                      {p.expires_at ? `หมดเขต ${new Date(p.expires_at).toLocaleDateString('th-TH')}` : 'ใช้ได้ต่อเนื่อง'}
                    </Text>
                  </View>
                </View>
              </View>
            ))
          )}

          <Text className="text-caption font-kanit-medium text-ink-3 text-center mt-2">
            กรอกโค้ดนี้ในหน้าตะกร้าสินค้าตอนชำระเงินเพื่อรับส่วนลด
          </Text>
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
