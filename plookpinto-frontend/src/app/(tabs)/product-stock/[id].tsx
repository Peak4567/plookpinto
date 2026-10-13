import { FontAwesome } from '@expo/vector-icons';
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { toThaiMessage } from '../../../lib/errors';
import { formatDateTime } from '../../../lib/format';
import { getStockMovements, sellerAdjustStock } from '../../../lib/api/seller';
import { supabase } from '../../../lib/supabase';
import { firstParam, parseIntStrict } from '../../../lib/validate';
import type { StockMovement, StockReason } from '../../../types/api';

interface ProductInfo {
  id: number;
  name: string;
  stock: number;
  image_url: string | null;
}

const REASON_LABEL_TH: Record<StockReason, string> = {
  initial: 'สต็อกเริ่มต้น',
  legacy_backfill: 'นำเข้าข้อมูลเดิม',
  seller_adjust: 'ผู้ขายปรับสต็อก',
  admin_adjust: 'แอดมินปรับสต็อก',
  direct_edit: 'แก้ไขโดยตรง',
  order_reserve: 'ตัดสต็อกจากคำสั่งซื้อ',
  order_release: 'คืนสต็อกจากคำสั่งซื้อที่ยกเลิก',
  refund_restock: 'คืนสต็อกจากการคืนเงิน',
  qc_reject: 'ตีกลับจากการตรวจรับ (QC)',
};

export default function ProductStockLedgerScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const productId = Number(firstParam(params.id));

  const [product, setProduct] = useState<ProductInfo | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  const [deltaText, setDeltaText] = useState('');
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    if (!productId || Number.isNaN(productId)) {
      setHasError(true);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setHasError(false);
    try {
      const [{ data: productData, error: productError }, movementRows] = await Promise.all([
        supabase.from('products').select('id, name, stock, image_url').eq('id', productId).maybeSingle(),
        getStockMovements({ p_product_id: productId, p_limit: 100 }),
      ]);
      if (productError || !productData) {
        setHasError(true);
        return;
      }
      setProduct(productData as unknown as ProductInfo);
      setMovements(movementRows);
    } catch (error) {
      console.error('ดึงข้อมูลสต็อกล้มเหลว:', error);
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  }, [productId]);

  useFocusEffect(
    useCallback(() => {
      if (status === 'signedIn') load();
    }, [load, status])
  );

  if (status === 'loading') {
    return (
      <View className="flex-1 bg-[#f8f9fa] items-center justify-center">
        <ActivityIndicator size="small" color="#5b8c4d" />
      </View>
    );
  }
  if (status === 'signedOut') {
    return <Redirect href="/login" />;
  }

  const handleAdjust = async (sign: 1 | -1) => {
    if (!product) return;
    const magnitude = parseIntStrict(deltaText, { min: 1, max: 100000 });
    if (magnitude === null) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกจำนวนที่ต้องการปรับ (ตัวเลขมากกว่า 0)');
      return;
    }
    if (!note.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณาระบุหมายเหตุการปรับสต็อก');
      return;
    }
    setIsSaving(true);
    try {
      const result = await sellerAdjustStock({ p_product_id: product.id, p_delta: magnitude * sign, p_note: note.trim() });
      setProduct((prev) => (prev ? { ...prev, stock: result.stock } : prev));
      setDeltaText('');
      setNote('');
      await load();
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">บันทึกการตัดสต็อก</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : hasError || !product ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-sm font-ibm-bold text-slate-600 text-center mb-4">ไม่สามารถดึงข้อมูลสินค้าได้</Text>
          <TouchableOpacity onPress={load} className="bg-[#5b8c4d] rounded-xl px-6 py-3 active:bg-[#4a733e]">
            <Text className="text-sm font-ibm-bold text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <View className="bg-white rounded-xl border border-slate-200 p-4 flex-row items-center mb-4">
            <View className="w-14 h-14 rounded-xl bg-slate-100 items-center justify-center overflow-hidden mr-3">
              {product.image_url ? (
                <Image source={{ uri: product.image_url }} className="w-full h-full" resizeMode="cover" />
              ) : (
                <FontAwesome name="image" size={18} color="#b1c2a3" />
              )}
            </View>
            <View className="flex-1">
              <Text className="text-sm font-ibm-bold text-slate-800" numberOfLines={1}>{product.name}</Text>
              <Text className="text-xs font-ibm-bold text-[#5b8c4d] mt-1">คงเหลือ {product.stock} ชิ้น</Text>
            </View>
          </View>

          <View className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
            <Text className="text-sm font-ibm-bold text-slate-800 mb-3">ปรับสต็อก</Text>
            <View className="flex-row" style={{ gap: 10 }}>
              <View className="flex-1">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">จำนวน</Text>
                <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                  <TextInput
                    className="text-slate-800 font-ibm-bold text-sm h-11"
                    value={deltaText}
                    onChangeText={setDeltaText}
                    keyboardType="number-pad"
                    placeholder="เช่น 10"
                    placeholderTextColor="#a0aec0"
                    editable={!isSaving}
                  />
                </View>
              </View>
              <View className="flex-1">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">หมายเหตุ</Text>
                <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                  <TextInput
                    className="text-slate-800 font-ibm-bold text-sm h-11"
                    value={note}
                    onChangeText={setNote}
                    placeholder="สาเหตุที่ปรับ"
                    placeholderTextColor="#a0aec0"
                    editable={!isSaving}
                  />
                </View>
              </View>
            </View>
            <View className="flex-row mt-3" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => handleAdjust(-1)}
                disabled={isSaving}
                className="flex-1 bg-rose-50 border border-rose-200 rounded-xl py-3 items-center"
              >
                <Text className="text-sm font-ibm-bold text-rose-600">- ลดสต็อก</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleAdjust(1)}
                disabled={isSaving}
                className="flex-1 bg-[#eef4ea] border border-[#c7dcb9] rounded-xl py-3 items-center"
              >
                {isSaving ? <ActivityIndicator size="small" color="#5b8c4d" /> : <Text className="text-sm font-ibm-bold text-[#5b8c4d]">+ เพิ่มสต็อก</Text>}
              </TouchableOpacity>
            </View>
          </View>

          <View className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <View className="border-b border-slate-100 p-3.5 bg-slate-50/50">
              <Text className="text-xs font-ibm-bold text-slate-700">ประวัติการเปลี่ยนแปลงสต็อก (ล่าสุด {movements.length} รายการ)</Text>
            </View>
            {movements.length === 0 ? (
              <View className="p-6 items-center">
                <Text className="text-xs font-ibm-bold text-slate-400">ยังไม่มีประวัติการเปลี่ยนแปลงสต็อก</Text>
              </View>
            ) : (
              movements.map((m, index) => (
                <View
                  key={m.id}
                  className={`flex-row items-center justify-between p-3.5 ${
                    index !== movements.length - 1 ? 'border-b border-slate-100' : ''
                  }`}
                >
                  <View className="flex-1 pr-3">
                    <Text className="text-xs font-ibm-bold text-slate-700">{REASON_LABEL_TH[m.reason] ?? m.reason}</Text>
                    <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">
                      {formatDateTime(m.created_at)}
                      {m.order_no ? ` · #${m.order_no}` : ''}
                      {m.note ? ` · ${m.note}` : ''}
                    </Text>
                  </View>
                  <View className="items-end">
                    <Text className={`text-sm font-ibm-bold ${m.change_qty >= 0 ? 'text-[#5b8c4d]' : 'text-rose-500'}`}>
                      {m.change_qty >= 0 ? `+${m.change_qty}` : m.change_qty}
                    </Text>
                    <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">คงเหลือ {m.balance_after}</Text>
                  </View>
                </View>
              ))
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}
