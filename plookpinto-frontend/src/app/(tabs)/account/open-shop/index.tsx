import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { callRpc } from '../../../../lib/api/core';

import { colors } from '../../../../theme/tokens';
interface MyShopRow {
  status: 'pending' | 'approved' | 'rejected';
}

/** Routes the user to the manage screen when their shop is approved, otherwise to the application form. */
export default function OpenShopRouterScreen() {
  const router = useRouter();
  const { ready } = useRequireAuth();

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;

    (async () => {
      try {
        const shop = await callRpc<MyShopRow | null>('get_my_shop');
        if (cancelled) return;
        router.replace(shop?.status === 'approved' ? '/account/open-shop/manage' : '/account/open-shop/apply');
      } catch (error) {
        console.error('ตรวจสอบสถานะร้านค้าล้มเหลว:', error);
        if (!cancelled) router.replace('/account/open-shop/apply');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ready, router]);

  return (
    <View className="flex-1 bg-page items-center justify-center">
      <ActivityIndicator size="small" color={colors.brand} />
    </View>
  );
}
