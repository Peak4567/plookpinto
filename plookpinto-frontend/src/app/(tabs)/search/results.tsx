import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
<<<<<<< HEAD
import PurchaseModal from '../../../components/PurchaseModal';
=======
import { supabase } from '../../../lib/supabase';
>>>>>>> 7fe44027ab5e241096e2af30143405539168b699

interface Product {
  id: number;
  name: string;
  price: number;
  image_url?: string;
  sold?: number;
}

export default function SearchResultsScreen() {
  const router = useRouter();
  const { q } = useLocalSearchParams();
  const [activeTab, setActiveTab] = useState('ที่เกี่ยวข้อง');
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [purchaseModalVisible, setPurchaseModalVisible] = useState(false);

  const tabs = ['ที่เกี่ยวข้อง', 'ล่าสุด', 'สินค้าขายดี', 'ราคา'];

  useEffect(() => {
    const fetchSearchResults = async () => {
      setIsLoading(true);
      try {
        const { data, error } = await supabase
          .from('v_products_with_shop')
          .select('id, name, price, sold, image_url, shop_name')
          .ilike('name', `%${q}%`)
          .eq('status', 'อนุมัติ')
          .order('id', { ascending: false });

        if (!error && data) {
          setProducts(data as unknown as Product[]);
        }
      } catch (error) {
        console.error("Error:", error);
      } finally {
        setIsLoading(false);
      }
    };

    if (q) {
      fetchSearchResults();
    }
  }, [q]);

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
        {tabs.map((tab) => (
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
        ) : products.length > 0 ? (
          <View className="flex-row flex-wrap justify-between">
            {products.map((item) => (
              <TouchableOpacity
                key={item.id}
                onPress={() => {
                  setSelectedProduct(item);
                  setPurchaseModalVisible(true);
                }}
                activeOpacity={0.85}
                className="w-[49%] bg-white rounded-xl mb-2 overflow-hidden border border-slate-200"
              >
                <Image 
                  source={{ uri: item.image_url || 'https://via.placeholder.com/150' }} 
                  className="w-full h-40 bg-slate-100" 
                  resizeMode="cover" 
                />
                <View className="p-2">
                  <Text className="font-ibm-bold text-xs text-slate-800 mb-2" numberOfLines={2}>
                    {item.name}
                  </Text>
                  <View className="flex-row items-center justify-between mt-1">
                    <Text className="font-ibm-bold text-sm text-[#5b8c4d]">฿{Number(item.price).toLocaleString()}</Text>
                    <View className="bg-[#5b8c4d] rounded-full px-2 py-0.5">
                      <Text className="font-ibm-bold text-white text-[9px]">ซื้อ</Text>
                    </View>
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <View className="py-10 items-center justify-center">
            <Text className="font-ibm-bold text-slate-400">ไม่พบสินค้าที่ค้นหา</Text>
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