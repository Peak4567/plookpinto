import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { supabase } from '../../../../lib/supabase';

export default function OpenShopRouterScreen() {
  const router = useRouter();

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;

      const decide = async () => {
        try {
          const storedId = await SecureStore.getItemAsync('userId');
          if (!storedId) {
            if (!cancelled) router.replace('/account/open-shop/apply');
            return;
          }

          const { data: shop } = await supabase
            .from('shops')
            .select('status')
            .eq('user_id', storedId)
            .maybeSingle();

          if (cancelled) return;

          if (shop?.status === 'approved') {
            router.replace('/account/open-shop/manage');
          } else {
            router.replace('/account/open-shop/apply');
          }
        } catch (error) {
          console.error('ตรวจสอบสถานะร้านค้าล้มเหลว:', error);
          if (!cancelled) router.replace('/account/open-shop/apply');
        }
      };

      decide();
      return () => {
        cancelled = true;
      };
    }, [])
  );

  return (
    <View className="flex-1 bg-[#f8f9fa] items-center justify-center">
      <ActivityIndicator size="small" color="#5b8c4d" />
    </View>
  );
}
