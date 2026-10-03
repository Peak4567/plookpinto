import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { getSession } from '../../../lib/session';
import { supabase } from '../../../lib/supabase';

interface StockProduct {
  id: number;
  name: string;
  stock: number;
  price: string;
  image_url: string | null;
}

export default function ProductStockScreen() {
  const router = useRouter();
  const [isLoggedIn, setIsLoggedIn] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [products, setProducts] = useState<StockProduct[]>([]);

  const load = useCallback(async () => {
    setIsLoading(true);
    setHasError(false);
    try {
      const session = await getSession();
      if (!session) {
        setIsLoggedIn(false);
        setIsLoading(false);
        return;
      }
      setIsLoggedIn(true);

      const { data, error } = await supabase
        .from('products')
        .select('id, name, stock, price, image_url')
        .eq('added_by', session.username)
        .order('created_at', { ascending: false });

      if (error) {
        setHasError(true);
        return;
      }
      if (Array.isArray(data)) setProducts(data as unknown as StockProduct[]);
    } catch (error) {
      console.error('ดึงข้อมูลสินค้าคงเหลือล้มเหลว:', error);
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const totalProducts = products.length;
  const lowStockCount = products.filter((p) => p.stock > 0 && p.stock <= 5).length;
  const outOfStockCount = products.filter((p) => p.stock === 0).length;

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/account/open-shop/manage'))}
          className="flex-row items-center"
        >
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center -z-10">
          <Text className="text-xl font-ibm-bold text-[#5b8c4d]">สินค้าคงเหลือ</Text>
        </View>
        <View className="w-10" />
      </View>

      {!isLoggedIn ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-sm font-ibm-bold text-slate-600 text-center mb-4">
            กรุณาเข้าสู่ระบบเพื่อดูข้อมูลสินค้าคงเหลือ
          </Text>
          <TouchableOpacity
            onPress={() => router.replace('/login')}
            className="bg-[#5b8c4d] rounded-xl px-6 py-3 active:bg-[#4a733e]"
          >
            <Text className="text-sm font-ibm-bold text-white">เข้าสู่ระบบ</Text>
          </TouchableOpacity>
        </View>
      ) : isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : hasError ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-sm font-ibm-bold text-slate-600 text-center mb-4">
            ไม่สามารถดึงข้อมูลสินค้าคงเหลือได้
          </Text>
          <TouchableOpacity onPress={load} className="bg-[#5b8c4d] rounded-xl px-6 py-3 active:bg-[#4a733e]">
            <Text className="text-sm font-ibm-bold text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 120, paddingTop: 16 }} showsVerticalScrollIndicator={false}>
          <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-4">
            <Text className="text-xs font-ibm-bold text-slate-400 uppercase tracking-wider mb-2">สรุปคลังสินค้า</Text>
            <View className="flex-row justify-between pt-2">
              <View className="items-center flex-1 border-r border-slate-100">
                <Text className="text-xs font-ibm-bold text-slate-500">รายการทั้งหมด</Text>
                <Text className="text-xl font-ibm-bold text-slate-800 mt-1">{totalProducts}</Text>
              </View>
              <View className="items-center flex-1 border-r border-slate-100">
                <Text className="text-xs font-ibm-bold text-amber-500">สินค้าใกล้หมด</Text>
                <Text className="text-xl font-ibm-bold text-amber-500 mt-1">{lowStockCount}</Text>
              </View>
              <View className="items-center flex-1">
                <Text className="text-xs font-ibm-bold text-rose-500">สินค้าหมด</Text>
                <Text className="text-xl font-ibm-bold text-rose-500 mt-1">{outOfStockCount}</Text>
              </View>
            </View>
          </View>

          {products.length === 0 ? (
            <View className="mx-4 bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="cubes" size={26} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2 text-center">ยังไม่มีสินค้าในร้านค้าของคุณ</Text>
            </View>
          ) : (
            <View className="mx-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
              {products.map((item, index) => {
                const isLow = item.stock > 0 && item.stock <= 5;
                const isOut = item.stock === 0;
                return (
                  <View
                    key={item.id}
                    className={`flex-row items-center justify-between p-4 ${
                      index !== products.length - 1 ? 'border-b border-slate-100' : ''
                    }`}
                  >
                    <View className="flex-row items-center flex-1 pr-3">
                      <View className="w-10 h-10 bg-slate-50 rounded-xl items-center justify-center border border-slate-200/60 overflow-hidden">
                        {item.image_url ? (
                          <Image source={{ uri: item.image_url }} className="w-full h-full" resizeMode="cover" />
                        ) : (
                          <FontAwesome name="image" size={16} color="#b1c2a3" />
                        )}
                      </View>
                      <View className="ml-3 flex-1">
                        <Text className="text-xs font-ibm-bold text-slate-800" numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">
                          ราคาชิ้นละ: ฿{Number(item.price).toLocaleString()}
                        </Text>
                      </View>
                    </View>
                    <View className="items-end">
                      <Text
                        className={`text-sm font-ibm-bold ${
                          isOut ? 'text-rose-500' : isLow ? 'text-amber-500' : 'text-slate-800'
                        }`}
                      >
                        {item.stock}
                      </Text>
                      {isOut ? (
                        <Text className="text-[9px] font-ibm-bold text-rose-500 mt-0.5">สินค้าหมด</Text>
                      ) : isLow ? (
                        <Text className="text-[9px] font-ibm-bold text-amber-500 mt-0.5">ใกล้หมดแล้ว</Text>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}
