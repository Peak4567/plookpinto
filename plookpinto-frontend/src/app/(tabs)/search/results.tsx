import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useCart } from '../../../context/CartContext';
import { escapeLike, firstParam } from '../../../lib/validate';
import { supabase } from '../../../lib/supabase';

interface Product {
  id: number;
  name: string;
  price: number;
  image_url?: string | null;
  sold?: number;
  shop_name?: string;
  stock?: number;
}

type TabKey = 'relevance' | 'latest' | 'bestseller' | 'price';

const TABS: { key: TabKey; title: string }[] = [
  { key: 'relevance', title: 'ที่เกี่ยวข้อง' },
  { key: 'latest', title: 'ล่าสุด' },
  { key: 'bestseller', title: 'สินค้าขายดี' },
  { key: 'price', title: 'ราคา' },
];

export default function SearchResultsScreen() {
  const router = useRouter();
  const { q } = useLocalSearchParams<{ q?: string | string[] }>();
  const { addItem } = useCart();
  const query = firstParam(q).trim();
  const [activeTab, setActiveTab] = useState<TabKey>('relevance');
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let isActive = true;

    if (!query) {
      setProducts([]);
      setHasError(false);
      setIsLoading(false);
      return () => {
        isActive = false;
      };
    }

    const fetchSearchResults = async () => {
      setIsLoading(true);
      setHasError(false);
      try {
        let builder = supabase
          .from('v_products_with_shop')
          .select('id, name, price, sold, image_url, shop_name, stock')
          .ilike('name', `%${escapeLike(query)}%`)
          .eq('status', 'อนุมัติ');

        if (activeTab === 'relevance') {
          builder = builder.order('is_promoted', { ascending: false }).order('sold', { ascending: false });
        } else if (activeTab === 'latest') {
          builder = builder.order('id', { ascending: false });
        } else if (activeTab === 'bestseller') {
          builder = builder.order('sold', { ascending: false });
        } else if (activeTab === 'price') {
          builder = builder.order('price', { ascending: true });
        }

        const { data, error } = await builder;

        if (!isActive) return;
        if (error) {
          console.error('Error:', error);
          setProducts([]);
          setHasError(true);
        } else if (Array.isArray(data)) {
          setProducts(data as unknown as Product[]);
        }
      } catch (error) {
        if (isActive) {
          console.error('Error:', error);
          setProducts([]);
          setHasError(true);
        }
      } finally {
        if (isActive) setIsLoading(false);
      }
    };

    fetchSearchResults();
    return () => {
      isActive = false;
    };
  }, [query, activeTab, reloadKey]);

  const handleAddToCart = (item: Product) => {
    const stock = typeof item.stock === 'number' ? item.stock : undefined;
    if (typeof stock === 'number' && stock <= 0) {
      Alert.alert('สินค้าหมด', 'ขออภัย สินค้านี้หมดสต็อกแล้ว');
      return;
    }
    const ok = addItem({
      product_id: item.id,
      name: item.name,
      price: Number(item.price),
      image_url: item.image_url ?? null,
      maxQty: stock,
    });
    if (!ok) {
      Alert.alert('สินค้าในสต็อกไม่พอ', 'คุณเพิ่มสินค้านี้ในตะกร้าครบจำนวนสต็อกที่มีแล้ว');
      return;
    }
    Alert.alert('เพิ่มลงตะกร้าแล้ว', item.name);
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="pt-14 pb-2 px-4 bg-white flex-row items-center border-b border-slate-100 z-10">
        <TouchableOpacity onPress={() => router.back()} className="mr-3">
          <FontAwesome name="arrow-left" size={20} color="#5b8c4d" />
        </TouchableOpacity>
        <View className="flex-1 flex-row items-center bg-slate-100 rounded-xl px-4 py-2 border border-slate-200">
          <FontAwesome name="search" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold ml-3 text-slate-800 flex-1">{query}</Text>
        </View>
      </View>

      <View className="bg-white flex-row border-b border-slate-200">
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            onPress={() => setActiveTab(tab.key)}
            className={`flex-1 py-3 items-center border-b-2 ${activeTab === tab.key ? 'border-[#5b8c4d]' : 'border-transparent'}`}
          >
            <View className="flex-row items-center">
              <Text className={`font-ibm-bold text-xs ${activeTab === tab.key ? 'text-[#5b8c4d]' : 'text-slate-500'}`}>
                {tab.title}
              </Text>
            </View>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 8 }}>
        {!query ? (
          <View className="py-10 items-center justify-center">
            <FontAwesome name="search" size={32} color="#cbd5e1" />
            <Text className="font-ibm-bold text-slate-400 mt-3">กรุณากรอกคำค้นหา</Text>
          </View>
        ) : isLoading ? (
          <View className="py-10 items-center justify-center">
            <ActivityIndicator size="large" color="#5b8c4d" />
          </View>
        ) : hasError ? (
          <View className="py-10 items-center justify-center px-8">
            <FontAwesome name="exclamation-circle" size={32} color="#cbd5e1" />
            <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">
              เกิดข้อผิดพลาดในการโหลดข้อมูล
            </Text>
            <TouchableOpacity
              onPress={() => setReloadKey((k) => k + 1)}
              className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl"
            >
              <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
            </TouchableOpacity>
          </View>
        ) : products.length > 0 ? (
          <View className="flex-row flex-wrap justify-between">
            {products.map((item) => (
              <View key={item.id} className="w-[49%] bg-white rounded-xl mb-2 overflow-hidden border border-slate-200">
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() =>
                    router.push({
                      pathname: '/(tabs)/manage-shop/product',
                      params: {
                        id: String(item.id),
                        name: item.name,
                        price: String(item.price),
                        image_url: item.image_url ?? '',
                        shop_name: item.shop_name ?? '',
                      },
                    })
                  }
                >
                  <View className="w-full h-40 bg-slate-100 items-center justify-center overflow-hidden">
                    {item.image_url ? (
                      <Image source={{ uri: item.image_url }} className="w-full h-full" resizeMode="cover" />
                    ) : (
                      <FontAwesome name="image" size={24} color="#b1c2a3" />
                    )}
                  </View>
                </TouchableOpacity>
                <View className="p-2">
                  <Text className="font-ibm-bold text-xs text-slate-800 mb-2" numberOfLines={2}>
                    {item.name}
                  </Text>
                  <View className="flex-row items-center justify-between mt-1">
                    <Text className="font-ibm-bold text-sm text-[#5b8c4d]">
                      ฿{Number(item.price).toLocaleString()}
                    </Text>
                    <Text className="font-ibm text-[9px] text-slate-400">
                      ขายแล้ว {item.sold || 0}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleAddToCart(item)}
                    className="mt-2 bg-[#5b8c4d] rounded-lg py-1.5 items-center flex-row justify-center"
                  >
                    <FontAwesome name="plus" size={10} color="#fff" />
                    <Text className="font-ibm-bold text-white text-[10px] ml-1">เพิ่มลงตะกร้า</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View className="py-10 items-center justify-center">
            <Text className="font-ibm-bold text-slate-400">ไม่พบสินค้าที่ค้นหา</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}
