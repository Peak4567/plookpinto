import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '../../../../lib/supabase';

interface Product {
  id: string;
  name: string;
  price: string;
  stock: number;
  status: 'อนุมัติ' | 'รออนุมัติ' | 'ปฏิเสธ';
  image_url: string | null;
  sold: number;
  added_by: string;
  is_promoted: boolean;
  created_at: string;
}

type TabKey = 'all' | 'รออนุมัติ' | 'อนุมัติ' | 'ปฏิเสธ';
const TABS: { key: TabKey; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'รออนุมัติ', label: 'รออนุมัติ' },
  { key: 'อนุมัติ', label: 'อนุมัติแล้ว' },
  { key: 'ปฏิเสธ', label: 'ปฏิเสธ' },
];

export default function AdminProductsScreen() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>('รออนุมัติ');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);

  const fetchProducts = async () => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, price, stock, status, image_url, sold, added_by, is_promoted, created_at')
        .order('created_at', { ascending: false });
      if (error) throw error;
      setProducts((data as unknown as Product[]) ?? []);
    } catch {
      setProducts([]);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  const filtered = activeTab === 'all' ? products : products.filter((p) => p.status === activeTab);

  const setStatus = async (product: Product, status: string) => {
    setBusyId(product.id);
    try {
      const { error } = await supabase.from('products').update({ status }).eq('id', product.id);
      if (error) throw error;
      setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, status: status as Product['status'] } : p)));
    } catch {
      Alert.alert('ผิดพลาด', 'ไม่สามารถอัปเดตสถานะได้');
    } finally {
      setBusyId(null);
    }
  };

  const togglePromoted = async (product: Product) => {
    if (!product.is_promoted && product.status !== 'อนุมัติ') {
      Alert.alert('ไม่สามารถดำเนินการได้', 'โปรโมทได้เฉพาะสินค้าที่อนุมัติแล้วเท่านั้น');
      return;
    }
    setBusyId(product.id);
    try {
      const { data, error } = await supabase
        .from('products')
        .update({ is_promoted: !product.is_promoted })
        .eq('id', product.id)
        .select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('บันทึกไม่สำเร็จ — อาจไม่มีสิทธิ์หรือข้อมูลถูกลบไปแล้ว');
      setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, is_promoted: !p.is_promoted } : p)));
    } catch {
      Alert.alert('ผิดพลาด', 'ไม่สามารถอัปเดตสินค้าโปรโมชั่นได้');
    } finally {
      setBusyId(null);
    }
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center">
        <ActivityIndicator size="large" color="#5b8c4d" />
      </View>
    );
  }

  if (loadError) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center px-8">
        <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
        <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดสินค้าไม่สำเร็จ</Text>
        <TouchableOpacity onPress={fetchProducts} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
          <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="cube" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">จัดการสินค้า</Text>
        </View>
        <View className="w-14" />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="bg-white border-b border-slate-100" contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 10 }}>
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            onPress={() => setActiveTab(tab.key)}
            style={{ marginRight: 8 }}
            className={`px-4 py-2 rounded-xl border ${activeTab === tab.key ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
          >
            <Text className={`font-ibm-bold text-xs ${activeTab === tab.key ? 'text-white' : 'text-slate-500'}`}>{tab.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {filtered.length === 0 ? (
          <View className="items-center justify-center py-24">
            <FontAwesome name="cube" size={28} color="#94a3b8" />
            <Text className="font-ibm-bold text-base text-slate-600 mt-4">ไม่มีสินค้าในหมวดนี้</Text>
          </View>
        ) : (
          filtered.map((product) => {
            const busy = busyId === product.id;
            return (
              <View key={product.id} className="bg-white rounded-xl border border-slate-200 mb-3 overflow-hidden">
                <View className="p-3.5 flex-row items-center">
                  <View className="w-14 h-14 rounded-xl bg-slate-100 overflow-hidden items-center justify-center mr-3">
                    {product.image_url ? (
                      <Image source={{ uri: product.image_url }} className="w-full h-full" resizeMode="cover" />
                    ) : (
                      <FontAwesome name="image" size={18} color="#b1c2a3" />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text className="font-ibm-bold text-sm text-slate-800" numberOfLines={1}>{product.name}</Text>
                    <Text className="font-ibm text-xs text-slate-400 mt-0.5">โดย: {product.added_by}</Text>
                    <View className="flex-row items-center mt-1">
                      <Text className="font-ibm-bold text-xs text-[#5b8c4d] mr-2">฿{Number(product.price).toLocaleString()}</Text>
                      <Text className="font-ibm text-[10px] text-slate-400">คงเหลือ {product.stock}</Text>
                    </View>
                  </View>
                  <TouchableOpacity onPress={() => togglePromoted(product)} disabled={busy} className="items-center px-2">
                    <FontAwesome name={product.is_promoted ? 'star' : 'star-o'} size={20} color={product.is_promoted ? '#f59e0b' : '#cbd5e1'} />
                    <Text className="font-ibm text-[9px] text-slate-400 mt-1">โปรโมท</Text>
                  </TouchableOpacity>
                </View>

                {product.status === 'รออนุมัติ' && (
                  <View className="flex-row px-3.5 pb-3.5" style={{ gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => setStatus(product, 'ปฏิเสธ')}
                      disabled={busy}
                      className="flex-1 bg-red-50 border border-red-100 py-2.5 rounded-xl items-center"
                    >
                      <Text className="font-ibm-bold text-xs text-red-500">ปฏิเสธ</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setStatus(product, 'อนุมัติ')}
                      disabled={busy}
                      className="flex-1 bg-emerald-500 py-2.5 rounded-xl items-center"
                    >
                      {busy ? <ActivityIndicator size="small" color="#fff" /> : (
                        <Text className="font-ibm-bold text-xs text-white">อนุมัติสินค้า</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                )}
                {product.status === 'อนุมัติ' && (
                  <View className="px-3.5 pb-3">
                    <View className="bg-emerald-50 rounded-xl py-1.5 items-center">
                      <Text className="font-ibm-bold text-[10px] text-emerald-600">อนุมัติแล้ว</Text>
                    </View>
                  </View>
                )}
                {product.status === 'ปฏิเสธ' && (
                  <View className="px-3.5 pb-3">
                    <TouchableOpacity onPress={() => setStatus(product, 'รออนุมัติ')} className="bg-slate-50 rounded-xl py-1.5 items-center">
                      <Text className="font-ibm-bold text-[10px] text-slate-500">ดึงกลับมาพิจารณาใหม่</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}
