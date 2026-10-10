import { FontAwesome } from '@expo/vector-icons';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../../context/AuthContext';
import { toThaiMessage } from '../../../../lib/errors';
import { getMyShop, sellerListFollowers, sellerRemoveFollower } from '../../../../lib/api/seller';

interface Follower {
  user_id: number;
  name: string;
  avatar_url: string | null;
  followed_at: string;
}

export default function ShopFollowersScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const [followers, setFollowers] = useState<Follower[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [removingUserId, setRemovingUserId] = useState<number | null>(null);
  const removeRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (status !== 'signedIn') return;
      const fetchAll = async () => {
        try {
          const shopInfo = await getMyShop();
          if (!shopInfo || shopInfo.shop.status !== 'approved') {
            setIsLoading(false);
            Alert.alert('แจ้งเตือน', 'คุณยังไม่มีร้านค้าที่ได้รับการอนุมัติ');
            router.replace('/account/open-shop');
            return;
          }
          const rows = await sellerListFollowers();
          setFollowers(
            rows.map((r) => ({
              user_id: r.user_id,
              followed_at: String(r.followed_at).slice(0, 10),
              avatar_url: r.avatar_url || null,
              name: r.display_name?.trim() || 'ผู้ใช้งาน',
            }))
          );
        } catch (error) {
          console.error('ดึงข้อมูลผู้ติดตามล้มเหลว:', error);
          Alert.alert('ผิดพลาด', toThaiMessage(error));
        } finally {
          setIsLoading(false);
        }
      };
      setIsLoading(true);
      fetchAll();
    }, [router, status])
  );

  if (status === 'loading') {
    return (
      <View className="flex-1 bg-[#f8f9fa] items-center justify-center">
        <ActivityIndicator size="small" color="#5b8c4d" />
      </View>
    );
  }
  if (status === 'signedOut') {
    return <Redirect href="/login" />;
  }

  const handleRemove = (follower: Follower) => {
    if (removeRef.current) return;
    Alert.alert('นำผู้ติดตามออก', `ต้องการนำ "${follower.name}" ออกจากรายชื่อผู้ติดตามใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'นำออก',
        style: 'destructive',
        onPress: async () => {
          if (removeRef.current) return;
          removeRef.current = true;
          setRemovingUserId(follower.user_id);
          try {
            await sellerRemoveFollower({ p_user_id: follower.user_id });
            setFollowers((prev) => prev.filter((f) => f.user_id !== follower.user_id));
          } catch (error) {
            Alert.alert('ผิดพลาด', toThaiMessage(error));
          } finally {
            removeRef.current = false;
            setRemovingUserId(null);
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

      {isLoading ? (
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
                  <Text className="text-sm font-ibm-bold text-slate-800">{follower.name}</Text>
                  <Text className="text-xs font-ibm text-slate-400 mt-0.5">ติดตามเมื่อ {follower.followed_at}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => handleRemove(follower)}
                  disabled={removingUserId !== null}
                  accessibilityLabel={`นำ ${follower.name} ออกจากผู้ติดตาม`}
                  className="w-8 h-8 rounded-full bg-red-50 border border-red-100 items-center justify-center"
                >
                  {removingUserId === follower.user_id ? (
                    <ActivityIndicator size="small" color="#ef4444" />
                  ) : (
                    <FontAwesome name="times" size={13} color="#ef4444" />
                  )}
                </TouchableOpacity>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}
