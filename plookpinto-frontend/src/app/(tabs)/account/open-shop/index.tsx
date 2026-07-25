import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback } from 'react';
import { ActivityIndicator, View } from 'react-native';

const API_BASE_URL = 'http://10.0.2.2:8001/api';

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

          const response = await fetch(`${API_BASE_URL}/shops/mine/${storedId}`);
          const data = await response.json();

          if (cancelled) return;

          if (data.success && data.shop?.status === 'approved') {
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
