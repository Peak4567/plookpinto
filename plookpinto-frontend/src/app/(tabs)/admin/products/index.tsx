import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { adminAdjustStock } from '../../../../lib/api/admin';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase } from '../../../../lib/supabase';

interface Product {
  id: string;
  name: string;
  price: string;
  stock: number;
  status: 'อนุมัติ' | 'รออนุมัติ' | 'ปฏิเสธ';
  image_url: string | null;
  sold: number;
  shop_name: string;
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

  const [stockModalVisible, setStockModalVisible] = useState(false);
  const [stockTarget, setStockTarget] = useState<Product | null>(null);
  const [stockDelta, setStockDelta] = useState('');
  const [stockNote, setStockNote] = useState('');
  const [isSavingStock, setIsSavingStock] = useState(false);
  const stockSubmitRef = useRef(false);

  const fetchProducts = async () => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, price, stock, status, image_url, sold, is_promoted, created_at, shops(shop_name)')
        .order('created_at', { ascending: false });
      if (error) throw error;
      setProducts(
        (data ?? []).map((row: any) => ({
          id: String(row.id),
          name: row.name,
          price: row.price,
          stock: row.stock,
          status: row.status,
          image_url: row.image_url,
          sold: row.sold,
          shop_name: row.shops?.shop_name || 'ไม่พบร้านค้า',
          is_promoted: row.is_promoted,
          created_at: row.created_at,
        }))
      );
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
      const { data, error } = await supabase.from('products').update({ status }).eq('id', product.id).select('id');
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('ไม่สำเร็จ — อาจไม่มีสิทธิ์หรือสินค้าถูกลบไปแล้ว');
      }
      setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, status: status as Product['status'] } : p)));
    } catch (err) {
      Alert.alert('ผิดพลาด', err instanceof Error ? err.message : 'ไม่สามารถอัปเดตสถานะได้');
    } finally {
      setBusyId(null);
    }
  };

  /** Reject (and un-approving back to pending) hide the product from buyers / stop sales, so
   * require an explicit confirm — unlike approving, which is low-risk. */
  const confirmAndSetStatus = (product: Product, status: string, confirmMessage: string) => {
    Alert.alert('ยืนยันการดำเนินการ', confirmMessage, [
      { text: 'ยกเลิก', style: 'cancel' },
      { text: 'ยืนยัน', style: 'destructive', onPress: () => setStatus(product, status) },
    ]);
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

  const openStockModal = (product: Product) => {
    setStockTarget(product);
    setStockDelta('');
    setStockNote('');
    setStockModalVisible(true);
  };

  const confirmStockAdjust = async () => {
    if (!stockTarget || stockSubmitRef.current) return;
    const delta = Number(stockDelta);
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกจำนวนที่ต้องการปรับเป็นจำนวนเต็ม (ไม่เป็น 0)');
      return;
    }
    if (!stockNote.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณาระบุหมายเหตุการปรับสต็อก');
      return;
    }
    stockSubmitRef.current = true;
    setIsSavingStock(true);
    try {
      const { stock } = await adminAdjustStock({
        p_product_id: Number(stockTarget.id),
        p_delta: delta,
        p_note: stockNote.trim(),
      });
      setProducts((prev) => prev.map((p) => (p.id === stockTarget.id ? { ...p, stock } : p)));
      setStockModalVisible(false);
      Alert.alert('สำเร็จ', `ปรับสต็อกเรียบร้อยแล้ว คงเหลือ ${stock} ชิ้น`);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      stockSubmitRef.current = false;
      setIsSavingStock(false);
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
                    <Text className="font-ibm text-xs text-slate-400 mt-0.5">ร้าน: {product.shop_name}</Text>
                    <View className="flex-row items-center mt-1">
                      <Text className="font-ibm-bold text-xs text-[#5b8c4d] mr-2">฿{Number(product.price).toLocaleString()}</Text>
                      <TouchableOpacity onPress={() => openStockModal(product)} className="flex-row items-center">
                        <Text className="font-ibm text-[10px] text-slate-400 underline">คงเหลือ {product.stock}</Text>
                      </TouchableOpacity>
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
                      onPress={() =>
                        confirmAndSetStatus(product, 'ปฏิเสธ', `ต้องการปฏิเสธสินค้า "${product.name}" ใช่หรือไม่? สินค้านี้จะไม่ถูกแสดงต่อผู้ซื้อ`)
                      }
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

      <Modal visible={stockModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">
                ปรับสต็อก{stockTarget ? `: ${stockTarget.name}` : ''}
              </Text>
              <TouchableOpacity onPress={() => setStockModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <Text className="font-ibm text-xs text-slate-400 mb-4">
              คงเหลือปัจจุบัน {stockTarget?.stock ?? 0} ชิ้น — กรอกจำนวนที่ต้องการเพิ่ม (บวก) หรือลด (ลบ)
            </Text>

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">จำนวนที่ปรับ</Text>
            <TextInput
              value={stockDelta}
              onChangeText={setStockDelta}
              placeholder="เช่น 10 หรือ -5"
              placeholderTextColor="#94a3b8"
              keyboardType="numbers-and-punctuation"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
            />

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">หมายเหตุ</Text>
            <TextInput
              value={stockNote}
              onChangeText={setStockNote}
              placeholder="เช่น นับสต็อกใหม่, สินค้าชำรุด..."
              placeholderTextColor="#94a3b8"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-6"
            />

            <TouchableOpacity
              onPress={confirmStockAdjust}
              disabled={isSavingStock}
              className={`py-4 rounded-xl items-center ${isSavingStock ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
            >
              {isSavingStock ? <ActivityIndicator color="white" /> : (
                <Text className="font-ibm-bold text-sm text-white">บันทึกการปรับสต็อก</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
