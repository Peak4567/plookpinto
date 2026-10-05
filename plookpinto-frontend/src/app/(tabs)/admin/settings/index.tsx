import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MAX_IMAGE_BYTES, supabase, uploadLocalFile } from '../../../../lib/supabase';
import { parseIntStrict, parseMoney } from '../../../../lib/validate';
import { getInstalledVersion, isStrictVersion, compareVersions } from '../../../../lib/version';

interface Banner {
  id: string;
  url: string;
  isActive: boolean;
}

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
  const settingsIdRef = useRef<number | null>(null);
  const [hasSettingsRow, setHasSettingsRow] = useState(false);
  const [pickedLogoMime, setPickedLogoMime] = useState<string | null>(null);

  const [supportsVersionPolicy, setSupportsVersionPolicy] = useState(false);
  const [latestVersion, setLatestVersion] = useState('');
  const [minSupportedVersion, setMinSupportedVersion] = useState('');
  const [androidStoreUrl, setAndroidStoreUrl] = useState('');
  const [updateMessage, setUpdateMessage] = useState('');
  const installedVersion = getInstalledVersion();

  const fetchSystemSettings = async () => {
    try {
      setIsFetching(true);

      const [{ data: settings, error: settingsError }, { data: bannersData, error: bannersError }] = await Promise.all([
        supabase.from('system_settings').select('*').limit(1).maybeSingle(),
        supabase.from('home_banners').select('id, image_url, is_active').order('id', { ascending: false }),
      ]);

      if (settingsError) throw settingsError;
      if (bannersError) throw bannersError;

      if (settings) {
        settingsIdRef.current = settings.id;
        setHasSettingsRow(true);
        setIsMaintenanceMode(settings.is_maintenance_mode ?? false);
        setAllowNewRegistrations(settings.allow_new_registrations ?? true);
        setSystemVersion(settings.system_version ?? '');
        setApiTimeout(String(settings.api_timeout ?? 5000));
        setRequireShopVerification(settings.require_shop_verification ?? true);
        setAutoApproveProducts(settings.auto_approve_products ?? false);
        setAllowCustomerReviews(settings.allow_customer_reviews ?? true);
        setEnableCod(settings.enable_cod ?? true);
        setMarketCommissionRate(String(settings.market_commission_rate ?? 0));
        setMinWithdrawAmount(String(settings.min_withdraw_amount ?? 0));
        setAppLogoUri(settings.app_logo_url ?? null);

        const supportsVersion = 'latest_version' in settings;
        setSupportsVersionPolicy(supportsVersion);
        if (supportsVersion) {
          setLatestVersion(settings.latest_version ?? '');
          setMinSupportedVersion(settings.min_supported_version ?? '');
          setAndroidStoreUrl(settings.android_store_url ?? '');
          setUpdateMessage(settings.update_message ?? '');
        }
      } else {
        settingsIdRef.current = null;
        setHasSettingsRow(false);
      }

      if (Array.isArray(bannersData)) {
        setBanners(bannersData.map((b: any) => ({ id: String(b.id), url: b.image_url, isActive: b.is_active })));
      }
    } catch (error) {
      console.error('Error fetching settings:', error);
      Alert.alert('ข้อผิดพลาด', 'ไม่สามารถโหลดข้อมูลระบบจากเซิร์ฟเวอร์ได้');
    } finally {
      setIsFetching(false);
    }
  };

  const fetchBanners = async () => {
    const { data, error } = await supabase
      .from('home_banners')
      .select('id, image_url, is_active')
      .order('id', { ascending: false });
    if (error || !Array.isArray(data)) {
      Alert.alert('ข้อผิดพลาด', 'ไม่สามารถโหลดแบนเนอร์ได้');
      return;
    }
    setBanners(data.map((b: any) => ({ id: String(b.id), url: b.image_url, isActive: b.is_active })));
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
      setPickedLogoMime(result.assets[0].mimeType ?? null);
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
        const mime = result.assets[0].mimeType ?? 'image/jpeg';
        const publicUrl = await uploadLocalFile(localUri, 'banners', mime, { maxBytes: MAX_IMAGE_BYTES });
        const { data, error } = await supabase.from('home_banners').insert({ image_url: publicUrl }).select('id');
        if (error || !data || data.length === 0) throw error ?? new Error('insert failed');
        Alert.alert('สำเร็จ', 'เพิ่มแบนเนอร์ใหม่ลงระบบเรียบร้อยแล้ว');
        await fetchBanners();
      } catch (error) {
        console.error('Add banner error:', error);
        Alert.alert('ล้มเหลว', error instanceof Error ? error.message : 'ไม่สามารถส่งรูปภาพไปยังหลังบ้านได้');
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
            const { data, error } = await supabase.from('home_banners').delete().eq('id', id).select('id');
            if (error || !data || data.length === 0) throw error ?? new Error('delete failed');
            Alert.alert('สำเร็จ', 'ลบแบนเนอร์เรียบร้อยแล้ว');
            setBanners((prev) => prev.filter((banner) => banner.id !== id));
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
    const target = banners.find((b) => b.id === id);
    if (!target) return;
    const { data, error } = await supabase
      .from('home_banners')
      .update({ is_active: !target.isActive })
      .eq('id', id)
      .select('id');
    if (error || !data || data.length === 0) {
      Alert.alert('ล้มเหลว', 'ไม่สามารถอัปเดตสถานะแบนเนอร์ได้');
      return;
    }
    setBanners((prev) => prev.map((b) => (b.id === id ? { ...b, isActive: !b.isActive } : b)));
  };

  const handleSaveSettings = async () => {
    if (!settingsIdRef.current) {
      Alert.alert('ข้อผิดพลาด', 'ไม่พบข้อมูลการตั้งค่าในระบบ ไม่สามารถบันทึกได้');
      return;
    }

    const commissionRate = parseMoney(marketCommissionRate, { allowZero: true, max: 100 });
    if (commissionRate === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกค่าคอมมิชชันตลาดให้ถูกต้อง (0-100)');
      return;
    }
    const minWithdraw = parseMoney(minWithdrawAmount, { allowZero: true });
    if (minWithdraw === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกจำนวนเงินถอนขั้นต่ำให้ถูกต้อง');
      return;
    }
    const timeout = parseIntStrict(apiTimeout, { min: 1 });
    if (timeout === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอก API Timeout เป็นจำนวนเต็มบวก');
      return;
    }
    if (!systemVersion.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกเวอร์ชันแอป');
      return;
    }

    const trimmedLatest = latestVersion.trim();
    const trimmedMinSupported = minSupportedVersion.trim();
    const trimmedStoreUrl = androidStoreUrl.trim();
    const trimmedMessage = updateMessage.trim();

    if (supportsVersionPolicy) {
      if (trimmedLatest !== '' && !isStrictVersion(trimmedLatest)) {
        Alert.alert('ข้อผิดพลาด', 'กรุณากรอก "เวอร์ชันล่าสุด" ให้ถูกต้องในรูปแบบ x.y.z (ตัวเลขครบ 3 ส่วน เช่น 1.2.0)');
        return;
      }
      if (trimmedMinSupported !== '' && !isStrictVersion(trimmedMinSupported)) {
        Alert.alert('ข้อผิดพลาด', 'กรุณากรอก "เวอร์ชันต่ำสุดที่รองรับ" ให้ถูกต้องในรูปแบบ x.y.z (ตัวเลขครบ 3 ส่วน เช่น 1.0.0)');
        return;
      }
      if (
        trimmedLatest !== '' &&
        trimmedMinSupported !== '' &&
        isStrictVersion(trimmedLatest) &&
        isStrictVersion(trimmedMinSupported) &&
        compareVersions(trimmedMinSupported, trimmedLatest) > 0
      ) {
        Alert.alert('ข้อผิดพลาด', '"เวอร์ชันต่ำสุดที่รองรับ" ต้องไม่มากกว่า "เวอร์ชันล่าสุด"');
        return;
      }
      if (trimmedStoreUrl !== '' && !/^(https:\/\/|market:\/\/)/.test(trimmedStoreUrl)) {
        Alert.alert('ข้อผิดพลาด', 'ลิงก์สโตร์ต้องขึ้นต้นด้วย https:// หรือ market://');
        return;
      }
    }

    setIsLoading(true);
    try {
      let logoUrl = appLogoUri;
      if (logoUrl && !/^https?:\/\//.test(logoUrl)) {
        logoUrl = await uploadLocalFile(logoUrl, 'logos', pickedLogoMime || 'image/jpeg', {
          maxBytes: MAX_IMAGE_BYTES,
        });
      }

      const payload: Record<string, unknown> = {
        is_maintenance_mode: isMaintenanceMode,
        allow_new_registrations: allowNewRegistrations,
        system_version: systemVersion.trim(),
        api_timeout: timeout,
        require_shop_verification: requireShopVerification,
        auto_approve_products: autoApproveProducts,
        allow_customer_reviews: allowCustomerReviews,
        enable_cod: enableCod,
        market_commission_rate: commissionRate,
        min_withdraw_amount: minWithdraw,
        app_logo_url: logoUrl,
      };

      if (supportsVersionPolicy) {
        payload.latest_version = trimmedLatest === '' ? null : trimmedLatest;
        payload.min_supported_version = trimmedMinSupported === '' ? null : trimmedMinSupported;
        payload.android_store_url = trimmedStoreUrl === '' ? null : trimmedStoreUrl;
        payload.update_message = trimmedMessage === '' ? null : trimmedMessage;
      }

      const { data, error } = await supabase
        .from('system_settings')
        .update(payload)
        .eq('id', settingsIdRef.current)
        .select('id');
      if (error || !data || data.length === 0) throw error ?? new Error('ไม่สำเร็จ — อาจไม่มีสิทธิ์หรือข้อมูลถูกลบไปแล้ว');

      setAppLogoUri(logoUrl);
      setPickedLogoMime(null);
      Alert.alert("สำเร็จ!", "อัปเดตโครงสร้างระบบและสิทธิ์การใช้งานลงฐานข้อมูลเรียบร้อยแล้ว");
    } catch (error) {
      console.error('Save system settings error:', error);
      Alert.alert('ข้อผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถบันทึกการปรับเปลี่ยนไปยังฐานข้อมูลได้');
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

        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">เวอร์ชันแอป (บังคับ/แจ้งอัปเดต)</Text>
        </View>
        <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-8">
          <Text className="font-ibm text-[10px] text-slate-400 mb-4">
            เวอร์ชันที่ติดตั้งอยู่บนอุปกรณ์นี้: {installedVersion}
          </Text>

          {!supportsVersionPolicy && (
            <View className="mb-4 bg-amber-50 border border-amber-100 rounded-xl p-3">
              <Text className="font-ibm text-xs text-amber-700">
                ต้องรัน SQL ใน Supabase ก่อน (ดู SETUP-BACKEND.md)
              </Text>
            </View>
          )}

          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">เวอร์ชันล่าสุด (latest_version)</Text>
            <TextInput
              value={latestVersion}
              onChangeText={setLatestVersion}
              editable={supportsVersionPolicy}
              placeholder="เช่น 1.2.0"
              className={`border p-3.5 rounded-xl font-ibm text-sm ${supportsVersionPolicy ? 'bg-slate-50 border-slate-200 text-slate-800' : 'bg-slate-100 border-slate-200 text-slate-400'}`}
            />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">เวอร์ชันต่ำสุดที่รองรับ (min_supported_version)</Text>
            <TextInput
              value={minSupportedVersion}
              onChangeText={setMinSupportedVersion}
              editable={supportsVersionPolicy}
              placeholder="เช่น 1.0.0"
              className={`border p-3.5 rounded-xl font-ibm text-sm ${supportsVersionPolicy ? 'bg-slate-50 border-slate-200 text-slate-800' : 'bg-slate-100 border-slate-200 text-slate-400'}`}
            />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ลิงก์สโตร์ (android_store_url) — ไม่บังคับ</Text>
            <TextInput
              value={androidStoreUrl}
              onChangeText={setAndroidStoreUrl}
              editable={supportsVersionPolicy}
              placeholder="https://play.google.com/store/apps/details?id=com.peak.plookpinto"
              autoCapitalize="none"
              className={`border p-3.5 rounded-xl font-ibm text-sm ${supportsVersionPolicy ? 'bg-slate-50 border-slate-200 text-slate-800' : 'bg-slate-100 border-slate-200 text-slate-400'}`}
            />
          </View>
          <View>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ข้อความแจ้งอัปเดต (update_message) — ไม่บังคับ</Text>
            <TextInput
              value={updateMessage}
              onChangeText={setUpdateMessage}
              editable={supportsVersionPolicy}
              placeholder="เช่น เวอร์ชันนี้มีการแก้ไขบั๊กสำคัญ กรุณาอัปเดต"
              multiline
              className={`border p-3.5 rounded-xl font-ibm text-sm ${supportsVersionPolicy ? 'bg-slate-50 border-slate-200 text-slate-800' : 'bg-slate-100 border-slate-200 text-slate-400'}`}
            />
          </View>
        </View>

        {!hasSettingsRow && (
          <View className="mx-4 mb-3 bg-red-50 border border-red-100 rounded-xl p-3">
            <Text className="font-ibm text-xs text-red-500">ไม่พบข้อมูลการตั้งค่าในระบบ ไม่สามารถบันทึกได้</Text>
          </View>
        )}
        <View className="px-4">
          <TouchableOpacity
            onPress={handleSaveSettings}
            disabled={isLoading || !hasSettingsRow}
            className={`p-4 rounded-xl items-center ${isLoading || !hasSettingsRow ? 'bg-slate-400' : 'bg-[#6b9649]'}`}
          >
            {isLoading ? <ActivityIndicator color="white" /> : <Text className="text-white font-ibm-bold text-base tracking-wider">บันทึกโครงสร้างและข้ออนุญาตระบบ</Text>}
          </TouchableOpacity>
        </View>

      </ScrollView>
    </View>
  );
}