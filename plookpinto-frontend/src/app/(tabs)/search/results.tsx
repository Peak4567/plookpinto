import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { openProductDetail } from '../../../lib/navigation';
import { supabase } from '../../../lib/supabase';
import { escapeLike, firstParam } from '../../../lib/validate';

interface Product {
  id: number;
  name: string;
  price: number;
  image_url?: string | null;
  sold?: number;
  shop_name?: string | null;
}

const TABS = ['ที่เกี่ยวข้อง', 'ล่าสุด', 'สินค้าขายดี', 'ราคา'] as const;
type SortTab = (typeof TABS)[number];

export default function SearchResultsScreen() {
  const router = useRouter();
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
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="pt-14 pb-2 px-4 bg-white flex-row items-center border-b border-slate-100 z-10">
        <TouchableOpacity onPress={() => router.back()} className="mr-3">
          <FontAwesome name="arrow-left" size={20} color="#5b8c4d" />
        </TouchableOpacity>
        <View className="flex-1 flex-row items-center bg-slate-100 rounded-xl px-4 py-2 border border-slate-200">
          <FontAwesome name="search" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold ml-3 text-slate-800 flex-1">{q}</Text>
        </View>
      </View>

      <View className="bg-white flex-row border-b border-slate-200">
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab}
            onPress={() => setActiveTab(tab)}
            className={`flex-1 py-3 items-center border-b-2 ${activeTab === tab ? 'border-[#5b8c4d]' : 'border-transparent'}`}
          >
            <View className="flex-row items-center">
              <Text className={`font-ibm-bold text-xs ${activeTab === tab ? 'text-[#5b8c4d]' : 'text-slate-500'}`}>
                {tab}
              </Text>
            </View>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 8 }}>
        {isLoading ? (
          <View className="py-10 items-center justify-center">
            <ActivityIndicator size="large" color="#5b8c4d" />
          </View>
        ) : hasError ? (
          <View className="py-10 items-center justify-center px-6">
            <Text className="font-ibm-bold text-slate-500 text-center">โหลดผลการค้นหาไม่สำเร็จ</Text>
            <TouchableOpacity
              onPress={() => setRetryKey((k) => k + 1)}
              className="mt-4 bg-[#5b8c4d] px-6 py-2.5 rounded-xl"
            >
              <Text className="font-ibm-bold text-white text-sm">ลองอีกครั้ง</Text>
            </TouchableOpacity>
          </View>
        ) : sortedProducts.length > 0 ? (
          <View className="flex-row flex-wrap justify-between">
            {sortedProducts.map((item) => (
              <View key={item.id} className="w-[49%] bg-white rounded-xl mb-2 overflow-hidden border border-slate-200">
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => openProductDetail(router, item)}
                >
                  {item.image_url ? (
                    <Image
                      source={{ uri: item.image_url }}
                      className="w-full h-40 bg-slate-100"
                      resizeMode="cover"
                    />
                  ) : (
                    <View className="w-full h-40 bg-slate-100 items-center justify-center">
                      <FontAwesome name="image" size={24} color="#b1c2a3" />
                    </View>
                  )}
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
                  </View>
                </TouchableOpacity>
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
