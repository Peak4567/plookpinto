import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { callRpc } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase } from '../../../../lib/supabase';

import { colors } from '../../../../theme/tokens';
import { ScreenHeader } from '../../../../components/ui';
/** Row of `get_my_shop_followers()` (names/avatars only; no email or phone). */
interface FollowerRow {
  user_id: number;
  display_name: string;
  avatar_url: string | null;
  followed_at: string;
}

interface MyShop {
  id: number;
  status: 'pending' | 'approved' | 'rejected';
}

export default function ShopFollowersScreen() {
  const router = useRouter();
  const { ready } = useRequireAuth();
  const [shopId, setShopId] = useState<number | null>(null);
  const [followers, setFollowers] = useState<FollowerRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      try {
        const shop = await callRpc<MyShop | null>('get_my_shop');
        if (cancelled) return;
        if (!shop) return;
        setShopId(shop.id);
        const rows = await callRpc<FollowerRow[]>('get_my_shop_followers');
        if (!cancelled && Array.isArray(rows)) {
          setFollowers(rows.map((r) => ({ ...r, followed_at: String(r.followed_at).slice(0, 10) })));
        }
      } catch (error) {
        console.error('ดึงข้อมูลผู้ติดตามล้มเหลว:', error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready]);

  const handleRemove = (follower: FollowerRow) => {
    if (shopId == null) return;
    Alert.alert('นำผู้ติดตามออก', `ต้องการนำ "${follower.display_name}" ออกจากรายชื่อผู้ติดตามใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'นำออก',
        style: 'destructive',
        onPress: async () => {
          try {
            // RLS: shop owner may delete followers of their own shop.
            const { error } = await supabase
              .from('shop_followers')
              .delete()
              .eq('shop_id', shopId)
              .eq('user_id', follower.user_id);
            if (error) throw new Error('นำผู้ติดตามออกไม่สำเร็จ');
            setFollowers((prev) => prev.filter((f) => f.user_id !== follower.user_id));
          } catch (error) {
            Alert.alert('ผิดพลาด', toThaiMessage(error));
          }
        },
      },
    ]);
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title={'ผู้ติดตามร้าน'}/>

      {!ready || isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <Text className="text-small font-kanit-medium text-ink-3 mb-3">ผู้ติดตามทั้งหมด {followers.length} คน</Text>

          {followers.length === 0 ? (
            <View className="bg-white rounded-card border border-dashed border-line p-8 items-center">
              <Ionicons name="heart-outline" size={26} color={colors.ink4} />
              <Text className="text-small font-kanit-medium text-ink-3 mt-2">ยังไม่มีผู้ติดตามร้านค้า</Text>
            </View>
          ) : (
            followers.map((follower) => (
              <View key={follower.user_id} className="bg-white rounded-card border border-line p-3.5 mb-3 flex-row items-center">
                <View className="w-11 h-11 rounded-full bg-page items-center justify-center overflow-hidden mr-3">
                  {follower.avatar_url ? (
                    <Image source={{ uri: follower.avatar_url }} className="w-full h-full" resizeMode="cover" />
                  ) : (
                    <Ionicons name="person-outline" size={16} color={colors.ink4} />
                  )}
                </View>
                <View className="flex-1">
                  <Text className="text-body font-kanit-medium text-ink">{follower.display_name || 'ผู้ใช้งาน'}</Text>
                  <Text className="text-small font-kanit text-ink-3 mt-0.5">ติดตามเมื่อ {follower.followed_at}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => handleRemove(follower)}
                  className="w-8 h-8 rounded-full bg-sale-soft border border-red-100 items-center justify-center"
                >
                  <Ionicons name="close" size={13} color={colors.sale} />
                </TouchableOpacity>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}
