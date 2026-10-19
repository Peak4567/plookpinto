import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { callRpc } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase } from '../../../../lib/supabase';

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
  const { ready, profile } = useRequireAuth();
  const [shopId, setShopId] = useState<number | null>(null);
  const [followers, setFollowers] = useState<FollowerRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!ready || !profile) return;
    let cancelled = false;
    (async () => {
      try {
        const { data: shop } = await supabase
          .from('shops')
          .select('id')
          .eq('user_id', profile.id)
          .maybeSingle();
        if (cancelled || !shop) return;
        setShopId(shop.id);

        const { data: rows } = await supabase
          .from('shop_followers')
          .select('id, user_id, created_at')
          .eq('shop_id', shop.id);

        if (!cancelled && Array.isArray(rows)) {
          // Resolve usernames if available
          const userIds = rows.map((r) => r.user_id).filter(Boolean);
          let userMap: Record<number, string> = {};
          if (userIds.length > 0) {
            try {
              const { data: usersData } = await supabase
                .from('users')
                .select('id, username')
                .in('id', userIds);
              if (usersData) {
                for (const u of usersData) userMap[u.id] = u.username;
              }
            } catch {}
          }

          setFollowers(
            rows.map((r) => ({
              user_id: r.user_id,
              username: userMap[r.user_id] ?? `user_${r.user_id}`,
              display_name: userMap[r.user_id] ?? `ผู้ใช้ #${r.user_id}`,
              avatar_url: null,
              followed_at: String(r.created_at).slice(0, 10),
            }))
          );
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
  }, [ready, profile]);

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
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">ผู้ติดตามร้าน</Text>
        </View>
        <View className="w-10" />
      </View>

      {!ready || isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <Text className="text-xs font-ibm-bold text-slate-400 mb-3">ผู้ติดตามทั้งหมด {followers.length} คน</Text>

          {followers.length === 0 ? (
            <View className="bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="heart-o" size={26} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2">ยังไม่มีผู้ติดตามร้านค้า</Text>
            </View>
          ) : (
            followers.map((follower) => (
              <View key={follower.user_id} className="bg-white rounded-xl border border-slate-200 p-3.5 mb-3 flex-row items-center">
                <View className="w-11 h-11 rounded-full bg-slate-100 items-center justify-center overflow-hidden mr-3">
                  {follower.avatar_url ? (
                    <Image source={{ uri: follower.avatar_url }} className="w-full h-full" resizeMode="cover" />
                  ) : (
                    <FontAwesome name="user" size={16} color="#94a3b8" />
                  )}
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-ibm-bold text-slate-800">{follower.display_name || 'ผู้ใช้งาน'}</Text>
                  <Text className="text-xs font-ibm text-slate-400 mt-0.5">ติดตามเมื่อ {follower.followed_at}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => handleRemove(follower)}
                  className="w-8 h-8 rounded-full bg-red-50 border border-red-100 items-center justify-center"
                >
                  <FontAwesome name="times" size={13} color="#ef4444" />
                </TouchableOpacity>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}
