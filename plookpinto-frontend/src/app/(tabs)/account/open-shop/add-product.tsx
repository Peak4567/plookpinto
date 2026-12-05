import { Ionicons } from '@expo/vector-icons';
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

import { colors } from '../../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../../components/ui';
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
    <View className="flex-1 bg-page">
      <ScreenHeader tone="work" title={isEditing ? 'แก้ไขสินค้า' : 'เพิ่มสินค้าใหม่'}/>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1 p-4" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }}>
          <View className="bg-white rounded-card border border-line p-4">
            <TouchableOpacity
              onPress={handlePickImage}
              className="bg-page rounded-card border border-dashed border-line overflow-hidden mb-4"
            >
              {displayImage ? (
                <Image source={{ uri: displayImage }} style={{ width: '100%', height: 180 }} resizeMode="cover" />
              ) : (
                <View className="items-center justify-center py-8">
                  <Ionicons name="camera-outline" size={24} color={colors.ink4} />
                  <Text className="text-small font-kanit-medium text-brand mt-2">แตะเพื่อถ่ายรูปหรือเลือกรูปสินค้า</Text>
                </View>
              )}
            </TouchableOpacity>

            <View className="mb-4">
              <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">ชื่อสินค้า <Text className="text-sale">*</Text></Text>
              <View className="bg-page rounded-card border border-line px-3">
                <TextInput
                  className="text-ink font-kanit-medium text-body h-11"
                  placeholder="เช่น ผักสลัดคอสออร์แกนิก"
                  placeholderTextColor={colors.ink4}
                  value={name}
                  onChangeText={setName}
                />
              </View>
            </View>

            <View className="flex-row">
              <View className="flex-1 mr-2">
                <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">ราคา (บาท) <Text className="text-sale">*</Text></Text>
                <View className="bg-page rounded-card border border-line px-3">
                  <TextInput
                    className="text-ink font-kanit-medium text-body h-11"
                    placeholder="0"
                    placeholderTextColor={colors.ink4}
                    value={price}
                    onChangeText={setPrice}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
              <View className="flex-1 ml-2">
                <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">จำนวนคงเหลือ <Text className="text-sale">*</Text></Text>
                <View className="bg-page rounded-card border border-line px-3">
                  <TextInput
                    className="text-ink font-kanit-medium text-body h-11"
                    placeholder="0"
                    placeholderTextColor={colors.ink4}
                    value={stock}
                    onChangeText={setStock}
                    keyboardType="number-pad"
                  />
                </View>
              </View>
            </View>

            <View className="mt-4">
              <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">ราคาส่วนลด (ไม่บังคับ)</Text>
              <View className="bg-page rounded-card border border-line px-3">
                <TextInput
                  className="text-ink font-kanit-medium text-body h-11"
                  placeholder="เว้นว่างไว้หากไม่มีส่วนลด"
                  placeholderTextColor={colors.ink4}
                  value={salePrice}
                  onChangeText={setSalePrice}
                  keyboardType="decimal-pad"
                />
              </View>
              <Text className="text-caption font-kanit-medium text-ink-3 mt-1.5">
                ถ้าใส่ไว้ ลูกค้าจะเห็นราคาปกติขีดฆ่าคู่กับราคาส่วนลดนี้
              </Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={isSaving}
            className="bg-brand rounded-card py-3.5 items-center justify-center active:bg-brand mt-4"
          >
            {isSaving ? (
              <ActivityIndicator size="small" color={colors.card} />
            ) : (
              <Text className="text-title font-kanit-medium text-white">{isEditing ? 'บันทึกการแก้ไข' : 'เพิ่มสินค้า'}</Text>
            )}
          </TouchableOpacity>
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
