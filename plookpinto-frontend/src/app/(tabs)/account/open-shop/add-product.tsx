import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { callRpc } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase, uploadPublicFile } from '../../../../lib/supabase';
import { prepareProductImage } from '../../../../lib/image';
import { parseIntStrict, parseMoney } from '../../../../lib/validate';

export default function AddEditProductScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEditing = !!id;
  const { ready, profile } = useRequireAuth();

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [stock, setStock] = useState('');
  const [originalStock, setOriginalStock] = useState<number | null>(null);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(isEditing);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!ready || !isEditing) return;
    (async () => {
      try {
        // RLS: only the owner's (or an admin's) product is readable here.
        const { data: product } = await supabase
          .from('products')
          .select('id, name, price, sale_price, stock, image_url')
          .eq('id', id)
          .maybeSingle();
        if (product) {
          setName(product.name || '');
          setPrice(String(product.price ?? ''));
          setSalePrice(product.sale_price ? String(product.sale_price) : '');
          setStock(String(product.stock ?? ''));
          setOriginalStock(Number(product.stock ?? 0));
          setExistingImageUrl(product.image_url || null);
        }
      } catch (error) {
        console.error('ดึงข้อมูลสินค้าล้มเหลว:', error);
      } finally {
        setIsLoading(false);
      }
    })();
  }, [id, ready, isEditing]);

  const pickFromLibrary = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    if (!result.canceled) {
      setImageUri(result.assets[0].uri);
    }
  };

  const takePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('ต้องการสิทธิ์เข้าถึงกล้อง', 'กรุณาอนุญาตให้แอปใช้กล้องเพื่อถ่ายรูปสินค้า');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    if (!result.canceled) {
      setImageUri(result.assets[0].uri);
    }
  };

  const handlePickImage = () => {
    Alert.alert('เพิ่มรูปสินค้า', 'เลือกวิธีเพิ่มรูปภาพ', [
      { text: 'ถ่ายรูป', onPress: takePhoto },
      { text: 'เลือกจากคลังภาพ', onPress: pickFromLibrary },
      { text: 'ยกเลิก', style: 'cancel' },
    ]);
  };

  const handleSubmit = async () => {
    if (!name.trim() || !price.trim() || !stock.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อสินค้า ราคา และจำนวนคงเหลือให้ครบถ้วน');
      return;
    }
    const priceValue = parseMoney(price, { max: 1_000_000 });
    if (priceValue === null) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกราคาให้ถูกต้อง (ตัวเลข ไม่เกิน 2 ตำแหน่งทศนิยม)');
      return;
    }
    const stockValue = parseIntStrict(stock, { min: 0, max: 100000 });
    if (stockValue === null) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกจำนวนคงเหลือให้ถูกต้อง (จำนวนเต็ม 0-100000)');
      return;
    }
    let salePriceValue: number | null = null;
    if (salePrice.trim()) {
      salePriceValue = parseMoney(salePrice, { max: 1_000_000 });
      if (salePriceValue === null) {
        Alert.alert('แจ้งเตือน', 'กรุณากรอกราคาส่วนลดให้ถูกต้อง');
        return;
      }
      if (salePriceValue >= priceValue) {
        Alert.alert('แจ้งเตือน', 'ราคาส่วนลดต้องน้อยกว่าราคาปกติ');
        return;
      }
    }
    if (!profile) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }

    setIsSaving(true);
    try {
      let imageUrl: string | undefined;
      if (imageUri) {
        // resize/compress to the admin's limits first (throws a Thai error if it cannot fit)
        const prepared = await prepareProductImage(imageUri);
        const uploaded = await uploadPublicFile(prepared.uri, 'product-images', 'products', prepared.mimeType);
        imageUrl = uploaded.publicUrl;
      }

      if (isEditing) {
        // Stock is not writable through the table (design D products): changes go through seller_adjust_stock.
        const updates: Record<string, unknown> = {
          name: name.trim(),
          price: priceValue,
          sale_price: salePriceValue,
        };
        if (imageUrl) updates.image_url = imageUrl;

        // RLS: only the owner's product can be updated; 0 affected rows means it was not theirs or is gone
        const { data: updated, error } = await supabase
          .from('products')
          .update(updates)
          .eq('id', id)
          .select('id')
          .maybeSingle();
        if (error || !updated) throw new Error('บันทึกสินค้าไม่สำเร็จ');

        const delta = originalStock === null ? 0 : stockValue - originalStock;
        if (delta !== 0) {
          await callRpc('seller_adjust_stock', {
            p_product_id: Number(id),
            p_delta: delta,
            p_reason: 'seller_adjust',
            p_note: 'แก้ไขสินค้าจากหน้าจัดการสินค้า',
          });
        }
      } else {
        // added_by is set by the server trigger from the JWT (never from the client).
        const { error } = await supabase.from('products').insert({
          name: name.trim(),
          price: priceValue,
          sale_price: salePriceValue,
          stock: stockValue,
          image_url: imageUrl || null,
        });
        if (error) throw new Error('บันทึกสินค้าไม่สำเร็จ');
      }

      Alert.alert('สำเร็จ', isEditing ? 'แก้ไขสินค้าเรียบร้อยแล้ว รอการอนุมัติอีกครั้ง' : 'เพิ่มสินค้าเรียบร้อยแล้ว รอการอนุมัติจากแอดมิน', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const displayImage = imageUri || existingImageUrl;

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">ยกเลิก</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">{isEditing ? 'แก้ไขสินค้า' : 'เพิ่มสินค้าใหม่'}</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1 p-4" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
          <View className="bg-white rounded-xl border border-slate-200 p-4">
            <TouchableOpacity
              onPress={handlePickImage}
              className="bg-[#f5f6f4] rounded-xl border border-dashed border-slate-300 overflow-hidden mb-4"
            >
              {displayImage ? (
                <Image source={{ uri: displayImage }} style={{ width: '100%', height: 180 }} resizeMode="cover" />
              ) : (
                <View className="items-center justify-center py-8">
                  <FontAwesome name="camera" size={24} color="#b1c2a3" />
                  <Text className="text-xs font-ibm-bold text-[#5b8c4d] mt-2">แตะเพื่อถ่ายรูปหรือเลือกรูปสินค้า</Text>
                </View>
              )}
            </TouchableOpacity>

            <View className="mb-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ชื่อสินค้า <Text className="text-red-500">*</Text></Text>
              <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                <TextInput
                  className="text-slate-800 font-ibm-bold text-sm h-11"
                  placeholder="เช่น ผักสลัดคอสออร์แกนิก"
                  placeholderTextColor="#a0aec0"
                  value={name}
                  onChangeText={setName}
                />
              </View>
            </View>

            <View className="flex-row">
              <View className="flex-1 mr-2">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ราคา (บาท) <Text className="text-red-500">*</Text></Text>
                <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                  <TextInput
                    className="text-slate-800 font-ibm-bold text-sm h-11"
                    placeholder="0"
                    placeholderTextColor="#a0aec0"
                    value={price}
                    onChangeText={setPrice}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
              <View className="flex-1 ml-2">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">จำนวนคงเหลือ <Text className="text-red-500">*</Text></Text>
                <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                  <TextInput
                    className="text-slate-800 font-ibm-bold text-sm h-11"
                    placeholder="0"
                    placeholderTextColor="#a0aec0"
                    value={stock}
                    onChangeText={setStock}
                    keyboardType="number-pad"
                  />
                </View>
              </View>
            </View>

            <View className="mt-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ราคาส่วนลด (ไม่บังคับ)</Text>
              <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                <TextInput
                  className="text-slate-800 font-ibm-bold text-sm h-11"
                  placeholder="เว้นว่างไว้หากไม่มีส่วนลด"
                  placeholderTextColor="#a0aec0"
                  value={salePrice}
                  onChangeText={setSalePrice}
                  keyboardType="decimal-pad"
                />
              </View>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-1.5">
                ถ้าใส่ไว้ ลูกค้าจะเห็นราคาปกติขีดฆ่าคู่กับราคาส่วนลดนี้
              </Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={isSaving}
            className="bg-[#6b9649] rounded-xl py-3.5 items-center justify-center active:bg-[#587d3c] mt-4"
          >
            {isSaving ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text className="text-base font-ibm-bold text-white">{isEditing ? 'บันทึกการแก้ไข' : 'เพิ่มสินค้า'}</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}
