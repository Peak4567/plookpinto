import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Dimensions, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DoodleFill, EmptyState, HeaderBackdrop, Price, ProductCard, SearchPill, Section, Skeleton } from '../../../components/ui';
import { openProductDetail } from '../../../lib/navigation';
import { supabase } from '../../../lib/supabase';

import { colors } from '../../../theme/tokens';
// The grid sits inside a Section (12px side margin + SECTION_PAD inner padding on each side).
const SECTION_PAD = 10;
const CARD_WIDTH = (Dimensions.get('window').width - 12 * 2 - SECTION_PAD * 2 - 8) / 2;

interface Product {
  id: number;
  name: string;
  shop_name: string;
  price: number;
  image_url: string | null;
  sold?: number | null;
}

export default function SearchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const fetchProducts = async () => {
      try {
        const { data, error } = await supabase
          .from('v_products_with_shop')
          .select('id, name, price, image_url, sold, shop_name')
          .eq('status', 'อนุมัติ')
          .order('is_promoted', { ascending: false })
          .order('sold', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(20);
        if (error) {
          setLoadFailed(true);
        } else if (Array.isArray(data)) {
          setProducts(data as unknown as Product[]);
        }
      } catch (e) {
        setLoadFailed(true);
        console.error('fetch popular-products error:', e);
      } finally {
        setLoading(false);
      }
    };
    fetchProducts();
  }, []);

  // ยอดนิยม = ชื่อสินค้าจาก DB
  const popularKeywords = products.map((p) => p.name);

  // autocomplete = กรองชื่อสินค้าจาก DB ตาม query
  const suggestions = query.trim() === ''
    ? []
    : products.filter((p) =>
        p.name.toLowerCase().includes(query.toLowerCase())
      );

  const handleSearch = (text: string) => {
    if (text.trim()) {
      router.push({ pathname: '/search/results', params: { q: text } });
    }
  };

  return (
    <View className="flex-1 bg-page">
      <HeaderBackdrop>
      <View className="px-3 pb-3 flex-row items-center" style={{ paddingTop: insets.top + 8 }}>
        <TouchableOpacity
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="ย้อนกลับ"
          hitSlop={8}
          style={{ width: 36, height: 44, justifyContent: 'center' }}
        >
          <Ionicons name="chevron-back" size={22} color={colors.ink} />
        </TouchableOpacity>
        <SearchPill
          bordered
          autoFocus
          placeholder="ค้นหาสินค้า..."
          value={query}
          onChangeText={setQuery}
          onSubmit={() => handleSearch(query)}
        />
      </View>
      </HeaderBackdrop>

      <ScrollView className="flex-1" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
        {query.trim() === '' ? (
          <>
            <Section title="ค้นหายอดนิยม" style={{ marginBottom: 12 }}>
              {loading ? (
                <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                  {[72, 96, 64, 88, 80].map((w, i) => (
                    <Skeleton key={i} width={w} height={32} borderRadius={16} />
                  ))}
                </View>
              ) : (
                <View className="flex-row flex-wrap">
                  {popularKeywords.map((keyword, index) => (
                    <TouchableOpacity
                      key={index}
                      onPress={() => handleSearch(keyword)}
                      accessibilityRole="button"
                      className="bg-page rounded-full px-3.5 py-1.5 mr-2 mb-2"
                    >
                      <Text className="text-small text-ink-2" numberOfLines={1}>{keyword}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </Section>

            <Section title="สินค้าแนะนำ" padding={SECTION_PAD} style={{ marginBottom: 24 }}>
              {loading ? (
                <View className="flex-row flex-wrap justify-between">
                  {[0, 1, 2, 3].map((i) => (
                    <View key={i} style={{ width: CARD_WIDTH, marginBottom: 8 }}>
                      <Skeleton width={CARD_WIDTH} height={CARD_WIDTH + 70} borderRadius={8} />
                    </View>
                  ))}
                </View>
              ) : loadFailed ? (
                <EmptyState icon="cloud-offline-outline" title="โหลดสินค้าไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" />
              ) : products.length === 0 ? (
                <EmptyState icon="basket-outline" title="ยังไม่มีสินค้าในระบบ" />
              ) : (
                <View className="flex-row flex-wrap justify-between">
                  {products.map((item) => (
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
              )}
            </Section>
          </>
        ) : (
          <View className="bg-card rounded-section mx-3 overflow-hidden">
            {suggestions.length > 0 ? (
              suggestions.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => openProductDetail(router, item)}
                  accessibilityRole="button"
                  className="flex-row items-center px-4 py-3 border-b border-line"
                >
                  <Ionicons name="search-outline" size={16} color={colors.ink4} />
                  <View className="ml-3 flex-1">
                    <Text className="text-body text-ink" numberOfLines={1}>{item.name}</Text>
                    <Text className="text-caption text-ink-3 mt-0.5" numberOfLines={1}>{item.shop_name}</Text>
                  </View>
                  <Price price={Number(item.price)} size="sm" />
                </TouchableOpacity>
              ))
            ) : (
              <EmptyState icon="search-outline" title="ไม่พบสินค้าที่ค้นหา" />
            )}
          </View>
        )}
        <DoodleFill />
      </ScrollView>
    </View>
  );
}
