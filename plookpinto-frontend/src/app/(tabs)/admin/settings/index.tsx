import { FontAwesome } from '@expo/vector-icons';
import { FileSystemUploadType, uploadAsync } from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';

interface Banner {
  id: string;
  url: string;
  isActive: boolean;
}

const API_BASE_URL = 'http://10.0.2.2:8001/api'; 

export default function AdvancedSystemSettingsScreen() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(true);

  const [isMaintenanceMode, setIsMaintenanceMode] = useState(false);
  const [allowNewRegistrations, setAllowNewRegistrations] = useState(true);
  const [systemVersion, setSystemVersion] = useState('1.0.4');
  const [apiTimeout, setApiTimeout] = useState('5000');

  const [appLogoUri, setAppLogoUri] = useState<string | null>(null);
  const [banners, setBanners] = useState<Banner[]>([]);

  const [requireShopVerification, setRequireShopVerification] = useState(true);
  const [autoApproveProducts, setAutoApproveProducts] = useState(false);
  const [allowCustomerReviews, setAllowCustomerReviews] = useState(true);
  const [enableCod, setEnableCod] = useState(true);

  const [marketCommissionRate, setMarketCommissionRate] = useState('2.5');
  const [minWithdrawAmount, setMinWithdrawAmount] = useState('100');

  const fetchSystemSettings = async () => {
    try {
      setIsFetching(true);
      
      const settingsRes = await fetch(`${API_BASE_URL}/system-settings`);
      const bannersRes = await fetch(`${API_BASE_URL}/home-banners`);

      if (settingsRes.ok) {
        const data = await settingsRes.json();
        setIsMaintenanceMode(data.is_maintenance_mode);
        setAllowNewRegistrations(data.allow_new_registrations);
        setSystemVersion(data.system_version);
        setApiTimeout(String(data.api_timeout));
        setRequireShopVerification(data.require_shop_verification);
        setAutoApproveProducts(data.auto_approve_products);
        setAllowCustomerReviews(data.allow_customer_reviews);
        setEnableCod(data.enable_cod);
        setMarketCommissionRate(String(data.market_commission_rate));
        setMinWithdrawAmount(String(data.min_withdraw_amount));
        setAppLogoUri(data.app_logo_url);
      }

      if (bannersRes.ok) {
        const bannersData = await bannersRes.json();
        const formattedBanners = bannersData.map((b: any) => ({
          id: String(b.id),
          url: b.image_url,
          isActive: b.is_active,
        }));
        setBanners(formattedBanners);
      }
    } catch (error) {
      console.error('Error fetching settings:', error);
      Alert.alert('ข้อผิดพลาด', 'ไม่สามารถโหลดข้อมูลระบบจากเซิร์ฟเวอร์ได้');
    } finally {
      setIsFetching(false);
    }
  };

  useEffect(() => {
    fetchSystemSettings();
  }, []);

  const pickLogo = async () => {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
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
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [16, 9],
      quality: 0.6,
    });

    if (!result.canceled) {
      try {
        setIsLoading(true);
        const localUri = result.assets[0].uri;

        const uploadResult = await uploadAsync(
          `${API_BASE_URL}/home-banners`,
          localUri,
          {
            fieldName: 'image',
            httpMethod: 'POST',
            uploadType: FileSystemUploadType.MULTIPART,
          }
        );

        if (uploadResult.status === 200 || uploadResult.status === 201) {
          Alert.alert('สำเร็จ', 'เพิ่มแบนเนอร์ใหม่ลงระบบเรียบร้อยแล้ว');
          fetchSystemSettings();
        } else {
          Alert.alert('ล้มเหลว', 'เซิร์ฟเวอร์ปฏิเสธการบันทึกรูปภาพ');
        }
      } catch (error) {
        console.error('Add banner error:', error);
        Alert.alert('ล้มเหลว', 'ไม่สามารถส่งรูปภาพไปยังหลังบ้านได้');
      } finally {
        setIsLoading(false);
      }
    }
  };

  const removeBanner = (id: string) => {
    Alert.alert('ยืนยันการลบ', 'คุณต้องการลบแบนเนอร์รายการนี้ใช่หรือไม่?', [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบออก',
        style: 'destructive',
        onPress: async () => {
          try {
            setIsLoading(true);
            const response = await fetch(`${API_BASE_URL}/home-banners/${id}`, {
              method: 'DELETE',
            });
            if (response.ok) {
              Alert.alert('สำเร็จ', 'ลบแบนเนอร์เรียบร้อยแล้ว');
              setBanners(banners.filter((banner) => banner.id !== id));
            }
          } catch (error) {
            Alert.alert('ล้มเหลว', 'ไม่สามารถสั่งลบแบนเนอร์ในระบบได้');
          } finally {
            setIsLoading(false);
          }
        },
      },
    ]);
  };

  const toggleBanner = async (id: string) => {
    try {
      await fetch(`${API_BASE_URL}/home-banners/${id}/toggle`, { method: 'PATCH' });
      setBanners((prev) => prev.map((b) => (b.id === id ? { ...b, isActive: !b.isActive } : b)));
    } catch (error) {
      Alert.alert('ล้มเหลว', 'ไม่สามารถอัปเดตสถานะแบนเนอร์ได้');
    }
  };

  const handleSaveSettings = async () => {
    setIsLoading(true);
    try {
      const payload = {
        is_maintenance_mode: isMaintenanceMode,
        allow_new_registrations: allowNewRegistrations,
        system_version: systemVersion,
        api_timeout: parseInt(apiTimeout, 10) || 5000,
        require_shop_verification: requireShopVerification,
        auto_approve_products: autoApproveProducts,
        allow_customer_reviews: allowCustomerReviews,
        enable_cod: enableCod,
        marketCommissionRate: parseFloat(marketCommissionRate) || 0.00,
        minWithdrawAmount: parseFloat(minWithdrawAmount) || 0.00,
        app_logo_url: appLogoUri
      };

      const response = await fetch(`${API_BASE_URL}/system-settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        Alert.alert("สำเร็จ!", "อัปเดตโครงสร้างระบบและสิทธิ์การใช้งานลงฐานข้อมูลเรียบร้อยแล้ว");
      }
    } catch (error) {
      console.error('Save system settings error:', error);
      Alert.alert('ข้อผิดพลาด', 'ไม่สามารถเก็บันทึกการปรับเปลี่ยนไปยังฐานข้อมูลได้');
    } finally {
      setIsLoading(false);
    }
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f1f5f9] items-center justify-center">
        <ActivityIndicator size="large" color="#fbbf24" />
        <Text className="font-ibm text-xs text-slate-500 mt-3">กำลังเรียกข้อมูลระบบหลัก...</Text>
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
          <FontAwesome name="sliders" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-lg text-slate-800 ml-2 tracking-wider">ตั้งค่าระบบขั้นสูง</Text>
        </View>
        <View className="w-14" />
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 60, paddingTop: 16 }} showsVerticalScrollIndicator={false}>
        
        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">อัตลักษณ์แอป (App Identity)</Text>
        </View>
        <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-6 items-center">
          <TouchableOpacity onPress={pickLogo} className="w-24 h-24 bg-slate-100 rounded-xl border-2 border-dashed border-slate-300 items-center justify-center overflow-hidden mb-2">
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
          <TouchableOpacity onPress={addBanner} className="flex-row items-center bg-emerald-600 px-3 py-1 rounded-xl">
            <FontAwesome name="plus" size={10} color="white" />
            <Text className="font-ibm-bold text-xs text-white ml-1">เพิ่มแบนเนอร์</Text>
          </TouchableOpacity>
        </View>
        
        <View className="mb-6">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16 }}>
            {banners.length === 0 ? (
              <View className="bg-white rounded-xl border border-slate-200 p-4 w-[90vw] items-center justify-center">
                <Text className="font-ibm text-xs text-slate-400 py-4">ไม่มีแบนเนอร์โปรโมชันเปิดใช้งานอยู่</Text>
              </View>
            ) : (
              banners.map((banner, index) => (
                <View key={banner.id} className="bg-white rounded-xl border border-slate-200 p-3 mr-4 w-64" style={{ opacity: banner.isActive ? 1 : 0.5 }}>
                  <Image source={{ uri: banner.url }} className="w-full h-32 bg-slate-100 rounded-xl mb-3" resizeMode="cover" />
                  <View className="flex-row items-center justify-between">
                    <View>
                      <Text className="font-ibm-bold text-sm text-slate-700">แบนเนอร์ {index + 1}</Text>
                      <Text className="font-ibm text-[10px] text-slate-400" numberOfLines={1}>
                        {banner.isActive ? 'กำลังแสดงผล' : 'ปิดการแสดงผล'}
                      </Text>
                    </View>
                    <View className="flex-row items-center" style={{ gap: 4 }}>
                      <Switch value={banner.isActive} onValueChange={() => toggleBanner(banner.id)} trackColor={{ true: '#5b8c4d' }} />
                      <TouchableOpacity onPress={() => removeBanner(banner.id)} className="p-2">
                        <FontAwesome name="trash" size={16} color="#ef4444" />
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              ))
            )}
          </ScrollView>
        </View>

        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">การควบคุมสิทธิ์และเงื่อนไขร้านค้า</Text>
        </View>
        <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-6">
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
        <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-6">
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
        <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-8">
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
          <TouchableOpacity onPress={handleSaveSettings} disabled={isLoading} className={`p-4 rounded-xl items-center ${isLoading ? 'bg-slate-400' : 'bg-[#6b9649]'}`}>
            {isLoading ? <ActivityIndicator color="white" /> : <Text className="text-white font-ibm-bold text-base tracking-wider">บันทึกโครงสร้างและข้ออนุญาตระบบ</Text>}
          </TouchableOpacity>
        </View>

      </ScrollView>
    </View>
  );
}