import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { getSession } from '../../../../lib/session';
import { supabase } from '../../../../lib/supabase';

export default function OpenShopRouterScreen() {
  const router = useRouter();
  const [hasError, setHasError] = useState(false);
  const [isChecking, setIsChecking] = useState(true);

  const decide = useCallback(async () => {
    setIsChecking(true);
    setHasError(false);
    try {
      const session = await getSession();
      if (!session) {
        router.replace('/login');
        return;
      }

      const { data: shop, error } = await supabase
        .from('shops')
        .select('status')
        .eq('user_id', Number(session.userId))
        .maybeSingle();

      if (error) {
        setHasError(true);
        setIsChecking(false);
        return;
      }

      if (shop?.status === 'approved') {
        router.replace('/account/open-shop/manage');
      } else {
        router.replace('/account/open-shop/apply');
      }
    } catch (error) {
      console.error('ตรวจสอบสถานะร้านค้าล้มเหลว:', error);
      setHasError(true);
      setIsChecking(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        if (!cancelled) await decide();
      })();
      return () => {
        cancelled = true;
      };
    }, [decide])
  );

  if (hasError) {
    return (
      <View className="flex-1 bg-[#f8f9fa] items-center justify-center px-8">
        <Text className="text-sm font-ibm-bold text-slate-600 text-center mb-4">
          ไม่สามารถตรวจสอบสถานะร้านค้าได้ กรุณาลองใหม่อีกครั้ง
        </Text>
        <TouchableOpacity
          onPress={decide}
          className="bg-[#5b8c4d] rounded-xl px-6 py-3 active:bg-[#4a733e]"
        >
          <Text className="text-sm font-ibm-bold text-white">ลองใหม่</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#f8f9fa] items-center justify-center">
      {isChecking && <ActivityIndicator size="small" color="#5b8c4d" />}
    </View>
  );
}
