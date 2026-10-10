import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../../context/AuthContext';
import { getMyShop } from '../../../../lib/api/seller';

export default function OpenShopRouterScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const [hasError, setHasError] = useState(false);
  const [isChecking, setIsChecking] = useState(true);

  const decide = useCallback(async () => {
    setIsChecking(true);
    setHasError(false);
    try {
      const shopInfo = await getMyShop();
      if (shopInfo?.shop.status === 'approved') {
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
      if (status !== 'signedIn') return;
      let cancelled = false;
      (async () => {
        if (!cancelled) await decide();
      })();
      return () => {
        cancelled = true;
      };
    }, [decide, status])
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
