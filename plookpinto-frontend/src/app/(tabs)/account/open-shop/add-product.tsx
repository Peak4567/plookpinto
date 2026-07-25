import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';

const API_BASE_URL = 'http://10.0.2.2:8001/api';

export default function AddEditProductScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEditing = !!id;

  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(isEditing);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const storedName = await SecureStore.getItemAsync('username');
      if (storedName) setUsername(storedName);

      if (isEditing && storedName) {
        try {
          const res = await fetch(`${API_BASE_URL}/products/mine/${encodeURIComponent(storedName)}`);
          const list = await res.json();
          const product = Array.isArray(list) ? list.find((p: any) => String(p.id) === id) : null;
          if (product) {
            setName(product.name || '');
            setPrice(String(product.price ?? ''));
            setStock(String(product.stock ?? ''));
            setExistingImageUrl(product.image_url || null);
          }
        } catch (error) {
          console.error('ดึงข้อมูลสินค้าล้มเหลว:', error);
        } finally {
          setIsLoading(false);
        }
      }
    })();
  }, [id]);

  const pickImage = async () => {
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

  const handleSubmit = async () => {
    if (!name.trim() || !price.trim() || !stock.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อสินค้า ราคา และจำนวนคงเหลือให้ครบถ้วน');
      return;
    }
    if (!isEditing && !username) {
      Alert.alert('ผิดพลาด', 'ไม่พบข้อมูลบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }

    setIsSaving(true);
    try {
      const formData = new FormData();
      formData.append('name', name.trim());
      formData.append('price', price.trim());
      formData.append('stock', stock.trim());
      if (!isEditing) formData.append('added_by', username);
      if (imageUri) {
        formData.append('image', { uri: imageUri, name: 'product.jpg', type: 'image/jpeg' } as any);
      }

      const response = await fetch(`${API_BASE_URL}/products${isEditing ? `/${id}` : ''}`, {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'multipart/form-data' },
        body: formData,
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'บันทึกสินค้าไม่สำเร็จ');
      }

      Alert.alert('สำเร็จ', isEditing ? 'แก้ไขสินค้าเรียบร้อยแล้ว รอการอนุมัติอีกครั้ง' : 'เพิ่มสินค้าเรียบร้อยแล้ว รอการอนุมัติจากแอดมิน', [
        { text: 'ตกลง', onPress: () => router.back() },
      ]);
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถบันทึกสินค้าได้');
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
              onPress={pickImage}
              className="bg-[#f5f6f4] rounded-xl border border-dashed border-slate-300 overflow-hidden mb-4"
            >
              {displayImage ? (
                <Image source={{ uri: displayImage }} style={{ width: '100%', height: 180 }} resizeMode="cover" />
              ) : (
                <View className="items-center justify-center py-8">
                  <FontAwesome name="camera" size={24} color="#b1c2a3" />
                  <Text className="text-xs font-ibm-bold text-[#5b8c4d] mt-2">แตะเพื่อเพิ่มรูปสินค้า</Text>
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
