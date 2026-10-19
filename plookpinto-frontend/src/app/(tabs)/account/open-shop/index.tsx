import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { supabase } from '../../../../lib/supabase';

interface MyShopRow {
  status: 'pending' | 'approved' | 'rejected';
}

/** Routes the user to the manage screen when their shop is approved, otherwise to the application form. */
export default function OpenShopRouterScreen() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();

  useEffect(() => {
    if (!ready || !profile) return;
    let cancelled = false;

    (async () => {
      try {
        const { data: shop } = await supabase
          .from('shops')
          .select('status')
          .eq('user_id', profile.id)
          .maybeSingle();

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
  }, [ready, profile, router]);

  return (
    <View className="flex-1 bg-[#f8f9fa] items-center justify-center">
      <ActivityIndicator size="small" color="#5b8c4d" />
    </View>
  );
}
