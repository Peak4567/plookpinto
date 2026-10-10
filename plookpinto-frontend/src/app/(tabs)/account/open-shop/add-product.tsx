import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../../context/AuthContext';
import { toThaiMessage } from '../../../../lib/errors';
import { prepareImage } from '../../../../lib/image';
import { getMyShop } from '../../../../lib/api/seller';
import { getPublicSettings } from '../../../../lib/settings';
import { supabase, uploadPublicFile } from '../../../../lib/supabase';
import { firstParam, parseIntStrict, parseMoney } from '../../../../lib/validate';

type PickedAsset = { uri: string; mimeType?: string | null };

export default function AddEditProductScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = firstParam(params.id);
  const isEditing = !!id;

  const [shopId, setShopId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [priceText, setPriceText] = useState('');
  const [salePriceText, setSalePriceText] = useState('');
  const [stockText, setStockText] = useState('');
  const [currentStock, setCurrentStock] = useState<number | null>(null);
  const [description, setDescription] = useState('');
  const [imageAsset, setImageAsset] = useState<PickedAsset | null>(null);
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null);
  const [imageHint, setImageHint] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  // Synchronous guard: state updates are async, so a fast double tap could otherwise submit twice.
  const submitRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (status !== 'signedIn') return;
      let isActive = true;

      const load = async () => {
        setIsLoading(true);
        try {
          const settings = await getPublicSettings();
          if (isActive && settings?.image_limit?.enabled) {
            setImageHint(
              `รูปสินค้าจะถูกบีบอัดอัตโนมัติ ไม่เกิน ${settings.image_limit.max_kb} KB (ด้านยาวไม่เกิน ${settings.image_limit.max_dimension}px)`
            );
          }

          const shopInfo = await getMyShop();
          if (!isActive) return;
          if (!shopInfo || shopInfo.shop.status !== 'approved') {
            Alert.alert('แจ้งเตือน', 'คุณยังไม่มีร้านค้าที่ได้รับการอนุมัติ');
            router.replace('/account/open-shop');
            return;
          }
          setShopId(shopInfo.shop.id);

          if (isEditing) {
            const { data: product, error: productError } = await supabase
              .from('products')
              .select('id, name, price, sale_price, stock, image_url, description, shop_id')
              .eq('id', id)
              .eq('shop_id', shopInfo.shop.id)
              .maybeSingle();

            if (!isActive) return;
            if (productError || !product) {
              Alert.alert('ไม่พบสินค้า', 'ไม่พบสินค้านี้ในระบบ หรือคุณไม่มีสิทธิ์แก้ไข', [
                { text: 'ตกลง', onPress: () => router.back() },
              ]);
              return;
            }
            setName(product.name || '');
            setPriceText(String(product.price ?? ''));
            setSalePriceText(product.sale_price ? String(product.sale_price) : '');
            setCurrentStock(product.stock ?? 0);
            setDescription(product.description || '');
            setExistingImageUrl(product.image_url || null);
          }
        } catch (error) {
          console.error('ดึงข้อมูลสินค้าล้มเหลว:', error);
          if (isActive) {
            Alert.alert('ผิดพลาด', toThaiMessage(error));
            router.back();
          }
        } finally {
          if (isActive) setIsLoading(false);
        }
      };

      load();
      return () => {
        isActive = false;
      };
    }, [id, isEditing, router, status])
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

  const pickFromLibrary = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.9,
    });
    if (!result.canceled) {
      const asset = result.assets[0];
      setImageAsset({ uri: asset.uri, mimeType: asset.mimeType });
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
      quality: 0.9,
    });
    if (!result.canceled) {
      const asset = result.assets[0];
      setImageAsset({ uri: asset.uri, mimeType: asset.mimeType });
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
    if (submitRef.current) return;
    if (!shopId) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลร้านค้า กรุณาลองใหม่อีกครั้ง');
      return;
    }
    if (!name.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อสินค้า');
      return;
    }
    const priceValue = parseMoney(priceText, { max: 1_000_000 });
    if (priceValue === null) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกราคาสินค้าให้ถูกต้อง');
      return;
    }
    let salePriceValue: number | null = null;
    if (salePriceText.trim()) {
      salePriceValue = parseMoney(salePriceText, { max: 1_000_000 });
      if (salePriceValue === null || salePriceValue >= priceValue) {
        Alert.alert('แจ้งเตือน', 'ราคาส่วนลดต้องน้อยกว่าราคาปกติ');
        return;
      }
    }
    let stockValue = 0;
    if (!isEditing) {
      const parsedStock = parseIntStrict(stockText, { min: 0, max: 100000 });
      if (parsedStock === null) {
        Alert.alert('แจ้งเตือน', 'กรุณากรอกจำนวนคงเหลือให้ถูกต้อง (0-100000)');
        return;
      }
      stockValue = parsedStock;
    }
    if (!isEditing && !imageAsset) {
      Alert.alert('แจ้งเตือน', 'กรุณาแนบรูปภาพสินค้า');
      return;
    }

    submitRef.current = true;
    setIsSaving(true);
    try {
      let imageUrl: string | undefined;
      let imagePath: string | undefined;
      if (imageAsset) {
        const prepared = await prepareImage(imageAsset.uri, 'product');
        const uploaded = await uploadPublicFile(prepared.uri, 'product-images', 'products', prepared.mimeType);
        imageUrl = uploaded.publicUrl;
        imagePath = uploaded.path;
      }

      if (isEditing) {
        // Note (D.4/C.4): sellers do NOT have an UPDATE grant on `stock` or `status` — stock only
        // changes via `seller_adjust_stock`, and `status` is reset to "รออนุมัติ" automatically by
        // the server trigger when any of these columns change, so it must not be sent here.
        const updates: Record<string, unknown> = {
          name: name.trim(),
          price: priceValue,
          sale_price: salePriceValue,
          description: description.trim() || null,
        };
        if (imageUrl) {
          updates.image_url = imageUrl;
          updates.image_path = imagePath;
        }

        const { data, error } = await supabase
          .from('products')
          .update(updates)
          .eq('id', id)
          .eq('shop_id', shopId)
          .select('id');
        if (error || !data || data.length === 0) throw new Error('บันทึกสินค้าไม่สำเร็จ');
      } else {
        // Insert without `added_by`/`status`/`shop_id` — the `app.products_before_write` trigger
        // sets all three from the caller's own approved shop (C.4).
        const { error } = await supabase.from('products').insert({
          name: name.trim(),
          price: priceValue,
          sale_price: salePriceValue,
          stock: stockValue,
          image_url: imageUrl || null,
          image_path: imagePath || null,
          description: description.trim() || null,
        });
        if (error) throw new Error('บันทึกสินค้าไม่สำเร็จ');
      }

      Alert.alert('สำเร็จ', isEditing ? 'แก้ไขสินค้าเรียบร้อยแล้ว รอการอนุมัติอีกครั้ง' : 'เพิ่มสินค้าเรียบร้อยแล้ว รอการอนุมัติจากแอดมิน', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      submitRef.current = false;
      setIsSaving(false);
    }
  };

  const displayImage = imageAsset?.uri || existingImageUrl;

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
              className="bg-[#f5f6f4] rounded-xl border border-dashed border-slate-300 overflow-hidden mb-2"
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
            {imageHint && (
              <Text className="text-[10px] font-ibm-bold text-slate-400 mb-4">{imageHint}</Text>
            )}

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
                    value={priceText}
                    onChangeText={setPriceText}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
              <View className="flex-1 ml-2">
                <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">
                  จำนวนคงเหลือ {!isEditing && <Text className="text-red-500">*</Text>}
                </Text>
                {isEditing ? (
                  <TouchableOpacity
                    onPress={() => router.push({ pathname: '/product-stock/[id]', params: { id: String(id) } })}
                    className="bg-slate-100 rounded-xl border border-slate-200 px-3 h-11 flex-row items-center justify-between"
                  >
                    <Text className="text-slate-700 font-ibm-bold text-sm">{currentStock ?? 0}</Text>
                    <Text className="text-[10px] font-ibm-bold text-[#5b8c4d]">ปรับสต็อก</Text>
                  </TouchableOpacity>
                ) : (
                  <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                    <TextInput
                      className="text-slate-800 font-ibm-bold text-sm h-11"
                      placeholder="0"
                      placeholderTextColor="#a0aec0"
                      value={stockText}
                      onChangeText={setStockText}
                      keyboardType="number-pad"
                    />
                  </View>
                )}
              </View>
            </View>
            {isEditing && (
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-1.5">
                การปรับจำนวนสต็อกต้องทำที่หน้า "สินค้าคงเหลือ" เพื่อบันทึกลงบันทึกการตัดสต็อก
              </Text>
            )}

            <View className="mt-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ราคาส่วนลด (ไม่บังคับ)</Text>
              <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3">
                <TextInput
                  className="text-slate-800 font-ibm-bold text-sm h-11"
                  placeholder="เว้นว่างไว้หากไม่มีส่วนลด"
                  placeholderTextColor="#a0aec0"
                  value={salePriceText}
                  onChangeText={setSalePriceText}
                  keyboardType="decimal-pad"
                />
              </View>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-1.5">
                ถ้าใส่ไว้ ลูกค้าจะเห็นราคาปกติขีดฆ่าคู่กับราคาส่วนลดนี้
              </Text>
            </View>

            <View className="mt-4">
              <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">รายละเอียดสินค้า (ไม่บังคับ)</Text>
              <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2.5">
                <TextInput
                  className="text-slate-800 font-ibm-bold text-sm p-0"
                  placeholder="อธิบายสินค้าของคุณ เช่น แหล่งที่มา วิธีปลูก"
                  placeholderTextColor="#a0aec0"
                  value={description}
                  onChangeText={setDescription}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                />
              </View>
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
