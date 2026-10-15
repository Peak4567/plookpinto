import { FontAwesome } from '@expo/vector-icons';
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
<<<<<<< HEAD
import PurchaseModal from '../../../components/PurchaseModal';
=======
import { supabase } from '../../../lib/supabase';
>>>>>>> 7fe44027ab5e241096e2af30143405539168b699

const CARD_WIDTH = (Dimensions.get('window').width - 16 * 2 - 10) / 2;

interface Product {
  id: number;
  name: string;
  shop_name: string;
  price: number;
  image_url: string;
}

export default function SearchScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [purchaseModalVisible, setPurchaseModalVisible] = useState(false);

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
        if (!error && Array.isArray(data)) {
          setProducts(data as unknown as Product[]);
        }
      } catch (e) {
        console.error('fetch popular-products error:', e);
      } finally {
        setLoading(false);
      }
    };
    fetchProducts();
  }, []);

  // Popular = product names from DB
  const popularKeywords = products.map((p) => p.name);

  // Autocomplete = filter product names from DB matching query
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
      <View className="pt-14 pb-4 px-4 bg-white border-b border-slate-100 flex-row items-center">
        <TouchableOpacity onPress={() => router.back()} className="mr-3">
          <FontAwesome name="arrow-left" size={20} color="#5b8c4d" />
        </TouchableOpacity>
        <View className="flex-1 flex-row items-center bg-slate-100 rounded-xl px-4 py-2 border border-slate-200">
          <FontAwesome name="search" size={16} color="#94a3b8" />
          <TextInput
            autoFocus
            className="flex-1 ml-3 font-ibm text-slate-800"
            placeholder="ค้นหาสินค้า..."
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => handleSearch(query)}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <FontAwesome name="times-circle" size={16} color="#cbd5e1" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView className="flex-1 bg-[#f8f9fa]" showsVerticalScrollIndicator={false}>
        {query.trim() === '' ? (
          <>
            {/* Popular items - fetched from product names in DB */}
            <View className="px-4 pt-4 pb-2">
              <Text className="text-sm font-ibm-bold text-slate-800 mb-3">ยอดนิยม</Text>

              {loading ? (
                <ActivityIndicator size="small" color="#5b8c4d" />
              ) : (
                <View className="flex-row flex-wrap">
                  {popularKeywords.map((keyword, index) => (
                    <TouchableOpacity
                      key={index}
                      onPress={() => handleSearch(keyword)}
                      className="bg-white border border-slate-200 rounded-full px-4 py-2 mr-2 mb-2"
                    >
                      <Text className="text-xs font-ibm text-slate-600">{keyword}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            {/* Divider */}
            <View className="h-1.5 bg-slate-100 my-2" />

            {/* Recommended products - 2-column grid */}
            <View className="px-4 pt-3 pb-8">
              <Text className="text-sm font-ibm-bold text-slate-800 mb-3">สินค้าแนะนำ</Text>

              {loading ? (
                <View className="items-center py-10">
                  <ActivityIndicator size="small" color="#5b8c4d" />
                </View>
              ) : products.length === 0 ? (
                <View className="items-center py-10">
                  <Text className="text-slate-400 font-ibm text-sm">ยังไม่มีสินค้าในระบบ</Text>
                </View>
              ) : (
                <View className="flex-row flex-wrap justify-between">
                  {products.map((item) => (
                    <TouchableOpacity
                      key={item.id}
                      activeOpacity={0.85}
                      onPress={() => {
                        setSelectedProduct(item);
                        setPurchaseModalVisible(true);
                      }}
                      style={{ width: CARD_WIDTH, marginBottom: 10 }}
                      className="bg-white rounded-xl border border-slate-200 overflow-hidden"
                    >
                      <Image
                        source={{ uri: item.image_url }}
                        style={{ width: CARD_WIDTH, height: CARD_WIDTH }}
                        resizeMode="cover"
                        className="bg-slate-100"
                      />
                      <View className="p-2">
                        <Text className="text-xs font-ibm-bold text-slate-800 leading-4" numberOfLines={2}>
                          {item.name}
                        </Text>
                        <Text className="text-[10px] font-ibm text-slate-400 mt-0.5" numberOfLines={1}>
                          {item.shop_name}
                        </Text>
                        <View className="flex-row items-center justify-between mt-1">
                          <Text className="text-sm font-ibm-bold text-[#5b8c4d]">
                            ฿{item.price.toLocaleString()}
                          </Text>
                          <View className="bg-[#5b8c4d] rounded-full px-2 py-0.5">
                            <Text className="font-ibm-bold text-white text-[9px]">ซื้อ</Text>
                          </View>
                        </View>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          </>
        ) : (
          /* Autocomplete from DB product names */
          <View className="bg-white">
            {suggestions.length > 0 ? (
              suggestions.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => handleSearch(item.name)}
                  className="flex-row items-center px-4 py-4 border-b border-slate-100"
                >
                  <FontAwesome name="search" size={14} color="#94a3b8" />
                  <View className="ml-3 flex-1">
                    <Text className="text-sm font-ibm text-slate-700">{item.name}</Text>
                    <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">{item.shop_name}</Text>
                  </View>
                  <Text className="text-xs font-ibm-bold text-[#5b8c4d]">฿{item.price.toLocaleString()}</Text>
                </TouchableOpacity>
              ))
            ) : (
              <View className="py-8 items-center">
                <FontAwesome name="search" size={32} color="#cbd5e1" />
                <Text className="text-slate-400 font-ibm text-sm mt-3">ไม่พบสินค้าที่ค้นหา</Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <PurchaseModal
        visible={purchaseModalVisible}
        product={selectedProduct}
        onClose={() => setPurchaseModalVisible(false)}
      />
    </View>
  );
}
