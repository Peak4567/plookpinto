import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';

interface Banner {
  id: string;
  url: string;
}

export default function AdvancedSystemSettingsScreen() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);

  const [isMaintenanceMode, setIsMaintenanceMode] = useState(false);
  const [allowNewRegistrations, setAllowNewRegistrations] = useState(true);
  const [systemVersion, setSystemVersion] = useState('1.0.4');
  const [apiTimeout, setApiTimeout] = useState('5000');
  const [maxUploadSize, setMaxUploadSize] = useState('5');

  const [appLogoUri, setAppLogoUri] = useState<string | null>(null);

  const [banners, setBanners] = useState<Banner[]>([
    { id: '1', url: 'https://via.placeholder.com/600x300?text=Banner+1' },
    { id: '2', url: 'https://via.placeholder.com/600x300?text=Banner+2' },
  ]);

  const [requireShopVerification, setRequireShopVerification] = useState(true);
  const [autoApproveProducts, setAutoApproveProducts] = useState(false);
  const [allowCustomerReviews, setAllowCustomerReviews] = useState(true);
  const [enableCod, setEnableCod] = useState(true);

  const [marketCommissionRate, setMarketCommissionRate] = useState('2.5');
  const [minWithdrawAmount, setMinWithdrawAmount] = useState('100');

  const pickLogo = async () => {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    if (!result.canceled) {
      setAppLogoUri(result.assets[0].uri);
    }
  };

  const addBanner = async () => {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [16, 9],
      quality: 0.6,
    });
    if (!result.canceled) {
      const newBanner: Banner = {
        id: Date.now().toString(),
        url: result.assets[0].uri,
      };
      setBanners([...banners, newBanner]);
    }
  };

  const removeBanner = (id: string) => {
    setBanners(banners.filter(banner => banner.id !== id));
  };

  const handleSaveSettings = () => {
    setIsLoading(true);
    setTimeout(() => {
      setIsLoading(false);
      Alert.alert("สำเร็จ!", "อัปเดตโครงสร้างระบบและสิทธิ์การใช้งานระดับสูงเรียบร้อยแล้ว");
    }, 1200);
  };

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      <View className="bg-slate-900 px-4 pt-14 pb-5 flex-row items-center justify-between shadow-lg z-10">
        <TouchableOpacity 
          onPress={() => router.back()}
          className="flex-row items-center p-1 bg-slate-800 rounded-lg px-2 py-1.5"
        >
          <FontAwesome name="chevron-left" size={14} color="#fbbf24" />
          <Text className="font-ibm-bold text-xs text-slate-300 ml-1.5">กลับ</Text>
        </TouchableOpacity>
        
        <View className="flex-row items-center">
          <FontAwesome name="sliders" size={18} color="#fbbf24" />
          <Text className="font-ibm-bold text-lg text-white ml-2 tracking-wider">ตั้งค่าระบบขั้นสูง</Text>
        </View>
        <View className="w-14" />
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 60, paddingTop: 16 }} showsVerticalScrollIndicator={false}>
        
        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">อัตลักษณ์แอป (App Identity)</Text>
        </View>
        <View className="mx-4 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm mb-6 items-center">
          <TouchableOpacity onPress={pickLogo} className="w-24 h-24 bg-slate-100 rounded-2xl border-2 border-dashed border-slate-300 items-center justify-center overflow-hidden mb-2">
            {appLogoUri ? (
              <Image source={{ uri: appLogoUri }} className="w-full h-full" />
            ) : (
              <View className="items-center">
                <FontAwesome name="image" size={24} color="#94a3b8" />
                <Text className="font-ibm text-[10px] text-slate-400 mt-1">โลโก้แอป</Text>
              </View>
            )}
          </TouchableOpacity>
          <Text className="font-ibm text-xs text-slate-400">แตะที่กล่องเพื่ออัปเดตโลโก้หลักของระบบ PlookPinto</Text>
        </View>

        <View className="px-4 mb-2 flex-row justify-between items-center">
          <Text className="font-ibm-bold text-sm text-slate-800">จัดการแบนเนอร์หน้าแรก ({banners.length})</Text>
          <TouchableOpacity onPress={addBanner} className="flex-row items-center bg-emerald-600 px-3 py-1 rounded-lg">
            <FontAwesome name="plus" size={10} color="white" />
            <Text className="font-ibm-bold text-xs text-white ml-1">เพิ่มแบนเนอร์</Text>
          </TouchableOpacity>
        </View>
        
        <View className="mx-4 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm mb-6">
          {banners.length === 0 ? (
            <Text className="font-ibm text-xs text-slate-400 text-center py-4">ไม่มีแบนเนอร์โปรโมชันเปิดใช้งานอยู่</Text>
          ) : (
            banners.map((banner, index) => (
              <View key={banner.id} className={`flex-row items-center justify-between ${index !== banners.length - 1 ? 'mb-3 pb-3 border-b border-slate-100' : ''}`}>
                <Image source={{ uri: banner.url }} className="w-32 h-18 bg-slate-100 rounded-lg" resizeMode="cover" />
                <View className="flex-1 ml-3">
                  <Text className="font-ibm-bold text-xs text-slate-700">แบนเนอร์ชุดที่ {index + 1}</Text>
                  <Text className="font-ibm text-[10px] text-slate-400" numberOfLines={1}>ID: {banner.id}</Text>
                </View>
                <TouchableOpacity onPress={() => removeBanner(banner.id)} className="p-2 bg-red-50 rounded-full">
                  <FontAwesome name="trash" size={14} color="#ef4444" />
                </TouchableOpacity>
              </View>
            ))
          )}
        </View>

        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">การควบคุมสิทธิ์และเงื่อนไขร้านค้า</Text>
        </View>
        <View className="mx-4 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm mb-6">
          <View className="flex-row items-center justify-between pb-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">ต้องยืนยันเอกสารร้านค้า</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ร้านค้าใหม่ต้องผ่านการตรวจสอบจากแอดมินก่อนขายได้</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={requireShopVerification ? '#10b981' : '#f1f5f9'} onValueChange={setRequireShopVerification} value={requireShopVerification} />
          </View>

          <View className="flex-row items-center justify-between py-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">อนุมัติสินค้าอัตโนมัติ (Auto-Approve)</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">เมื่อร้านค้าลงสินค้าใหม่ ให้สถานะเป็น "อนุมัติ" ทันทีโดยไม่ต้องตรวจ</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={autoApproveProducts ? '#10b981' : '#f1f5f9'} onValueChange={setAutoApproveProducts} value={autoApproveProducts} />
          </View>

          <View className="flex-row items-center justify-between py-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">เปิดระบบคอมเมนต์และรีวิว</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">อนุญาตให้ผู้ซื้อเขียนรีวิวและให้ดาวใต้รายการสินค้า</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={allowCustomerReviews ? '#10b981' : '#f1f5f9'} onValueChange={setAllowCustomerReviews} value={allowCustomerReviews} />
          </View>
          <View className="flex-row items-center justify-between pt-4">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">เปิดชำระเงินปลายทาง (COD)</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">อนุญาตให้ใช้งานระบบจ่ายเงินเมื่อสินค้าถึงมือ</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={enableCod ? '#10b981' : '#f1f5f9'} onValueChange={setEnableCod} value={enableCod} />
          </View>
        </View>
        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">ค่าธรรมเนียมและระบบการเงิน</Text>
        </View>
        <View className="mx-4 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm mb-6">
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">หักค่าคอมมิชชันตลาด หรือ GP (%)</Text>
            <TextInput value={marketCommissionRate} keyboardType="numeric" onChangeText={setMarketCommissionRate} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-2">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">จำนวนเงินถอนขั้นต่ำของร้านค้า (฿)</Text>
            <TextInput value={minWithdrawAmount} keyboardType="numeric" onChangeText={setMinWithdrawAmount} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
        </View>

        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">สถานะและโครงข่ายหลัก</Text>
        </View>
        <View className="mx-4 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm mb-8">
          <View className="flex-row items-center justify-between pb-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">โหมดปิดปรับปรุงระบบ</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#fca5a5' }} thumbColor={isMaintenanceMode ? '#ef4444' : '#f1f5f9'} onValueChange={setIsMaintenanceMode} value={isMaintenanceMode} />
          </View>
          <View className="mt-4 mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">เวอร์ชันแอป (System Version)</Text>
            <TextInput value={systemVersion} onChangeText={setSystemVersion} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-2">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">API Timeout (ms)</Text>
            <TextInput value={apiTimeout} keyboardType="numeric" onChangeText={setApiTimeout} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
        </View>

        <View className="px-4">
          <TouchableOpacity onPress={handleSaveSettings} disabled={isLoading} className={`p-4 rounded-xl items-center shadow-md ${isLoading ? 'bg-slate-400' : 'bg-slate-900'}`}>
            {isLoading ? <ActivityIndicator color="white" /> : <Text className="text-white font-ibm-bold text-base tracking-wider">บันทึกโครงสร้างและข้ออนุญาตระบบ</Text>}
          </TouchableOpacity>
        </View>

      </ScrollView>
    </View>
  );
}