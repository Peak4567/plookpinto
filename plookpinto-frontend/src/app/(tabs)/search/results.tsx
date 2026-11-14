import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Dimensions, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState, ProductCard, SearchPill, Skeleton, TabBar } from '../../../components/ui';
import { openProductDetail } from '../../../lib/navigation';
import { supabase } from '../../../lib/supabase';
import { escapeLike, firstParam } from '../../../lib/validate';

import { colors } from '../../../theme/tokens';
interface Product {
  id: number;
  name: string;
  price: number;
  image_url?: string | null;
  sold?: number;
  shop_name?: string | null;
}

const CARD_WIDTH = (Dimensions.get('window').width - 12 * 2 - 8) / 2;
const TABS = ['ที่เกี่ยวข้อง', 'ล่าสุด', 'สินค้าขายดี', 'ราคา'] as const;
type SortTab = (typeof TABS)[number];

export default function SearchResultsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { q: rawQ } = useLocalSearchParams();
  const q = firstParam(rawQ as string | string[] | undefined).trim();
  const [activeTab, setActiveTab] = useState<SortTab>('ที่เกี่ยวข้อง');
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!q) {
      setProducts([]);
      setIsLoading(false);
      return;
    }

    let isActive = true;
    const fetchSearchResults = async () => {
      setIsLoading(true);
      setHasError(false);
      try {
        const { data, error } = await supabase
          .from('v_products_with_shop')
          .select('id, name, price, sold, image_url, shop_name')
          // escape LIKE wildcards so "%" or "_" typed by the user match literally
          .ilike('name', `%${escapeLike(q)}%`)
          .eq('status', 'อนุมัติ')
          .order('id', { ascending: false });

        if (!isActive) return;
        if (error) {
          setHasError(true);
          setProducts([]);
        } else {
          setProducts(Array.isArray(data) ? (data as unknown as Product[]) : []);
        }
      } catch (e) {
        if (!isActive) return;
        console.error('search error:', e);
        setHasError(true);
        setProducts([]);
      } finally {
        if (isActive) setIsLoading(false);
      }
    };

    fetchSearchResults();
    return () => {
      isActive = false;
    };
  }, [q, retryKey]);

  // Sorting is applied on the client so each tab reorders the already-fetched list.
  const sortedProducts = useMemo(() => {
    const list = [...products];
    switch (activeTab) {
      case 'ล่าสุด':
        return list.sort((a, b) => b.id - a.id);
      case 'สินค้าขายดี':
        return list.sort((a, b) => (b.sold ?? 0) - (a.sold ?? 0));
      case 'ราคา':
        return list.sort((a, b) => Number(a.price) - Number(b.price));
      default:
        return list;
    }
  }, [products, activeTab]);

  return (
    <View className="flex-1 bg-page">
      <View className="bg-card px-3 pb-3 flex-row items-center" style={{ paddingTop: insets.top + 8 }}>
        <TouchableOpacity
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="ย้อนกลับ"
          hitSlop={8}
          style={{ width: 36, height: 44, justifyContent: 'center' }}
        >
          <Ionicons name="chevron-back" size={22} color={colors.ink} />
        </TouchableOpacity>
        <SearchPill bordered placeholder={q || 'ค้นหาสินค้า...'} onPress={() => router.back()} />
      </View>

      <TabBar
        items={TABS.map((tab) => ({ key: tab, label: tab }))}
        selectedKey={activeTab}
        onSelect={(key) => setActiveTab(key as SortTab)}
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 12, paddingBottom: 32 }}>
        {!!q && !isLoading && !hasError && (
          <Text className="text-small text-ink-3 mb-2">
            ผลการค้นหา "{q}" {sortedProducts.length.toLocaleString('th-TH')} รายการ
          </Text>
        )}
        {isLoading ? (
          <View className="flex-row flex-wrap justify-between">
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={{ width: CARD_WIDTH, marginBottom: 8 }}>
                <Skeleton width={CARD_WIDTH} height={CARD_WIDTH + 70} borderRadius={8} />
              </View>
            ))}
          </View>
        ) : hasError ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="โหลดผลการค้นหาไม่สำเร็จ"
            actionLabel="ลองอีกครั้ง"
            onAction={() => setRetryKey((k) => k + 1)}
          />
        ) : sortedProducts.length > 0 ? (
          <View className="flex-row flex-wrap justify-between">
            {sortedProducts.map((item) => (
              <View key={item.id} style={{ width: CARD_WIDTH, marginBottom: 8 }}>
                <ProductCard
                  variant="grid"
                  width={CARD_WIDTH}
                  name={item.name}
                  imageUrl={item.image_url}
                  price={Number(item.price)}
                  shopName={item.shop_name}
                  sold={item.sold}
                  onPress={() => openProductDetail(router, item)}
                />
              </View>
            ))}
          </View>
        ) : (
          <EmptyState icon="search-outline" title="ไม่พบสินค้าที่ค้นหา" description="ลองใช้คำค้นที่สั้นลงหรือสะกดแบบอื่น" />
        )}
      </ScrollView>
    </View>
  );
}
