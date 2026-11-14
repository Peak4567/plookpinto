import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { openProductDetail } from '../../../lib/navigation';
import { supabase } from '../../../lib/supabase';

import { colors } from '../../../theme/tokens';
const CARD_WIDTH = (Dimensions.get('window').width - 16 * 2 - 10) / 2;

interface Product {
  id: number;
  name: string;
  shop_name: string;
  price: number;
  image_url: string | null;
}

export default function SearchScreen() {
  const router = useRouter();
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
    <View className="flex-1 bg-white">
      {/* Header */}
      <View className="pt-14 pb-4 px-4 bg-white border-b border-line flex-row items-center">
        <TouchableOpacity onPress={() => router.back()} className="mr-3">
          <Ionicons name="arrow-back" size={20} color={colors.brand} />
        </TouchableOpacity>
        <View className="flex-1 flex-row items-center bg-page rounded-card px-4 py-2 border border-line">
          <Ionicons name="search-outline" size={16} color={colors.ink4} />
          <TextInput
            autoFocus
            className="flex-1 ml-3 font-kanit text-ink"
            placeholder="ค้นหาสินค้า..."
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => handleSearch(query)}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle-outline" size={16} color={colors.ink4} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView className="flex-1 bg-page" showsVerticalScrollIndicator={false}>
        {query.trim() === '' ? (
          <>
            {/* ยอดนิยม — ดึงชื่อสินค้าจาก DB */}
            <View className="px-4 pt-4 pb-2">
              <Text className="text-body font-kanit-medium text-ink mb-3">ยอดนิยม</Text>

              {loading ? (
                <ActivityIndicator size="small" color={colors.brand} />
              ) : (
                <View className="flex-row flex-wrap">
                  {popularKeywords.map((keyword, index) => (
                    <TouchableOpacity
                      key={index}
                      onPress={() => handleSearch(keyword)}
                      className="bg-white border border-line rounded-full px-4 py-2 mr-2 mb-2"
                    >
                      <Text className="text-small font-kanit text-ink-2">{keyword}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            {/* Divider */}
            <View className="h-1.5 bg-page my-2" />

            {/* สินค้าแนะนำ — grid 2 คอลัมน์ */}
            <View className="px-4 pt-3 pb-8">
              <Text className="text-body font-kanit-medium text-ink mb-3">สินค้าแนะนำ</Text>

              {loading ? (
                <View className="items-center py-10">
                  <ActivityIndicator size="small" color={colors.brand} />
                </View>
              ) : loadFailed ? (
                <View className="items-center py-10">
                  <Text className="text-ink-3 font-kanit text-body">โหลดสินค้าไม่สำเร็จ กรุณาลองใหม่อีกครั้ง</Text>
                </View>
              ) : products.length === 0 ? (
                <View className="items-center py-10">
                  <Text className="text-ink-3 font-kanit text-body">ยังไม่มีสินค้าในระบบ</Text>
                </View>
              ) : (
                <View className="flex-row flex-wrap justify-between">
                  {products.map((item) => (
                    <TouchableOpacity
                      key={item.id}
                      activeOpacity={0.85}
                      style={{ width: CARD_WIDTH, marginBottom: 10 }}
                      className="bg-white rounded-card border border-line overflow-hidden"
                      onPress={() => openProductDetail(router, item)}
                    >
                      {item.image_url ? (
                        <Image
                          source={{ uri: item.image_url }}
                          style={{ width: CARD_WIDTH, height: CARD_WIDTH }}
                          resizeMode="cover"
                          className="bg-page"
                        />
                      ) : (
                        <View
                          style={{ width: CARD_WIDTH, height: CARD_WIDTH }}
                          className="bg-page items-center justify-center"
                        >
                          <Ionicons name="image-outline" size={24} color={colors.ink4} />
                        </View>
                      )}
                      <View className="p-2">
                        <Text className="text-small font-kanit-medium text-ink leading-4" numberOfLines={2}>
                          {item.name}
                        </Text>
                        <Text className="text-caption font-kanit text-ink-3 mt-0.5" numberOfLines={1}>
                          {item.shop_name}
                        </Text>
                        <Text className="text-body font-kanit-medium text-brand mt-1">
                          ฿{Number(item.price).toLocaleString()}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          </>
        ) : (
          /* Autocomplete จากชื่อสินค้าใน DB */
          <View className="bg-white">
            {suggestions.length > 0 ? (
              suggestions.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => openProductDetail(router, item)}
                  className="flex-row items-center px-4 py-4 border-b border-line"
                >
                  <Ionicons name="search-outline" size={14} color={colors.ink4} />
                  <View className="ml-3 flex-1">
                    <Text className="text-body font-kanit text-ink-2">{item.name}</Text>
                    <Text className="text-caption font-kanit text-ink-3 mt-0.5">{item.shop_name}</Text>
                  </View>
                  <Text className="text-small font-kanit-medium text-brand">฿{Number(item.price).toLocaleString()}</Text>
                </TouchableOpacity>
              ))
            ) : (
              <View className="py-8 items-center">
                <Ionicons name="search-outline" size={32} color={colors.ink4} />
                <Text className="text-ink-3 font-kanit text-body mt-3">ไม่พบสินค้าที่ค้นหา</Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
