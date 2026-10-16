import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { adminUpdateSystemSettings } from '../../../../lib/api/pickup';
import { toThaiMessage } from '../../../../lib/errors';
import { clearPublicSettingsCache, getPublicSettings } from '../../../../lib/settings';
import { supabase, uploadPublicFile } from '../../../../lib/supabase';
import { parseIntStrict } from '../../../../lib/validate';

interface Banner {
  id: string;
  url: string;
  isActive: boolean;
}

const HHMM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * การตั้งค่ารับสินค้าที่โรงเรียน (PORT-V3-PLAN §3.2, §8.4/§8.6). โหลดจาก get_public_settings และบันทึกผ่าน
 * admin_update_system_settings เท่านั้น (ไม่เขียนตาราง system_settings ตรง).
 * Seller coupon settings are FE-4 and are not here.
 */
function PickupSettingsSection() {
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [schoolEnabled, setSchoolEnabled] = useState(true);
  const [ordersPaused, setOrdersPaused] = useState(false);
  const [pausedMessage, setPausedMessage] = useState('');
  const [weekendsClosed, setWeekendsClosed] = useState(true);
  const [cutoff, setCutoff] = useState('20:00');
  const [startTime, setStartTime] = useState('15:30');
  const [deadlineTime, setDeadlineTime] = useState('17:30');
  const [reminderMinutes, setReminderMinutes] = useState('15');
  const [advanceDays, setAdvanceDays] = useState('14');
  const [dailyCap, setDailyCap] = useState('');
  const [location, setLocation] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const s = await getPublicSettings({ force: true });
      if (!s) throw new Error('settings unavailable');
      const f = s.fulfillment;
      setSchoolEnabled(f.school_delivery_enabled);
      setOrdersPaused(s.orders_paused);
      setPausedMessage(s.orders_paused_message ?? '');
      setWeekendsClosed(f.weekends_closed);
      setCutoff(f.order_cutoff_time);
      setStartTime(f.pickup_start_time);
      setDeadlineTime(f.pickup_deadline_time);
      setReminderMinutes(String(f.pickup_reminder_minutes));
      setAdvanceDays(String(f.pickup_max_advance_days));
      setDailyCap(f.daily_order_cap == null ? '' : String(f.daily_order_cap));
      setLocation(f.pickup_location);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    const reminder = Number(reminderMinutes);
    const advance = Number(advanceDays);
    const capText = dailyCap.trim();
    const cap = capText === '' ? null : Number(capText);
    const loc = location.trim();
    const message = pausedMessage.trim();

    if (![cutoff, startTime, deadlineTime].every((t) => HHMM_PATTERN.test(t))) {
      Alert.alert('ข้อผิดพลาด', 'เวลาต้องอยู่ในรูปแบบ HH:MM (เช่น 15:30)');
      return;
    }
    if (deadlineTime <= startTime) {
      Alert.alert('ข้อผิดพลาด', 'เวลาปิดรับต้องหลังเวลาเริ่มรับ');
      return;
    }
    if (!Number.isInteger(reminder) || reminder < 1 || reminder > 120) {
      Alert.alert('ข้อผิดพลาด', 'เตือนก่อนรับ (นาที) ต้องอยู่ระหว่าง 1–120');
      return;
    }
    if (!Number.isInteger(advance) || advance < 1 || advance > 60) {
      Alert.alert('ข้อผิดพลาด', 'จองล่วงหน้าได้ไม่เกิน (วัน) ต้องอยู่ระหว่าง 1–60');
      return;
    }
    if (cap !== null && (!Number.isInteger(cap) || cap < 1 || cap > 5000)) {
      Alert.alert('ข้อผิดพลาด', 'จำนวนออเดอร์ต่อวันต้องเป็นจำนวนเต็ม 1–5000 หรือเว้นว่างเพื่อไม่จำกัด');
      return;
    }
    if (loc.length < 1 || loc.length > 120) {
      Alert.alert('ข้อผิดพลาด', 'จุดรับสินค้าต้องมี 1–120 ตัวอักษร');
      return;
    }
    if (message.length > 200) {
      Alert.alert('ข้อผิดพลาด', 'ข้อความปิดรับต้องไม่เกิน 200 ตัวอักษร');
      return;
    }

    setSaving(true);
    try {
      await adminUpdateSystemSettings({
        school_delivery_enabled: schoolEnabled,
        orders_paused: ordersPaused,
        orders_paused_message: message || null,
        weekends_closed: weekendsClosed,
        order_cutoff_time: cutoff,
        pickup_start_time: startTime,
        pickup_deadline_time: deadlineTime,
        pickup_reminder_minutes: reminder,
        pickup_max_advance_days: advance,
        daily_order_cap: cap,
        pickup_location_text: loc,
      });
      await getPublicSettings({ force: true });
      Alert.alert('สำเร็จ', 'บันทึกการตั้งค่ารับสินค้าที่โรงเรียนแล้ว');
    } catch (error) {
      Alert.alert('บันทึกไม่สำเร็จ', toThaiMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View>
      <View className="px-4 mb-2">
        <Text className="font-ibm-bold text-sm text-slate-800">รับสินค้าที่โรงเรียน (ประตู 7)</Text>
      </View>
      <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-6">
        {loading ? (
          <ActivityIndicator size="small" color="#5b8c4d" />
        ) : loadFailed ? (
          <View className="items-center py-2">
            <Text className="font-ibm text-xs text-red-500 mb-3">โหลดการตั้งค่ารับสินค้าไม่สำเร็จ</Text>
            <TouchableOpacity onPress={load} accessibilityRole="button" className="bg-[#5b8c4d] rounded-xl px-5 py-2">
              <Text className="font-ibm-bold text-xs text-white">ลองใหม่</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View className="flex-row items-center justify-between pb-4 border-b border-slate-100">
              <View className="flex-1 pr-4">
                <Text className="font-ibm-bold text-sm text-slate-800">เปิดรับสินค้าที่โรงเรียน</Text>
                <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ปิดแล้วผู้ซื้อจะเลือกรับที่โรงเรียนไม่ได้ (แยกจากการหยุดรับออเดอร์)</Text>
              </View>
              <Switch
                trackColor={{ false: '#cbd5e1', true: '#86efac' }}
                thumbColor={schoolEnabled ? '#10b981' : '#f1f5f9'}
                onValueChange={setSchoolEnabled}
                value={schoolEnabled}
                accessibilityLabel="เปิดรับสินค้าที่โรงเรียน"
              />
            </View>

            <View className="flex-row items-center justify-between py-4 border-b border-slate-100">
              <View className="flex-1 pr-4">
                <Text className="font-ibm-bold text-sm text-slate-800">หยุดรับออเดอร์ทั้งหมดชั่วคราว</Text>
                <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ใช้เมื่อปิดปรับปรุงระบบการสั่งซื้อ</Text>
              </View>
              <Switch
                trackColor={{ false: '#cbd5e1', true: '#fca5a5' }}
                thumbColor={ordersPaused ? '#ef4444' : '#f1f5f9'}
                onValueChange={setOrdersPaused}
                value={ordersPaused}
                accessibilityLabel="หยุดรับออเดอร์ทั้งหมดชั่วคราว"
              />
            </View>
            <View className="py-4 border-b border-slate-100">
              <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ข้อความแจ้งเมื่อหยุดรับออเดอร์ (ไม่บังคับ, ≤200 ตัวอักษร)</Text>
              <TextInput value={pausedMessage} onChangeText={setPausedMessage} maxLength={200} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
            </View>

            <View className="flex-row items-center justify-between py-4 border-b border-slate-100">
              <View className="flex-1 pr-4">
                <Text className="font-ibm-bold text-sm text-slate-800">เสาร์-อาทิตย์ปิดรับ</Text>
                <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">วันหยุดรายสัปดาห์จะไม่นับเป็นวันรับสินค้า</Text>
              </View>
              <Switch
                trackColor={{ false: '#cbd5e1', true: '#86efac' }}
                thumbColor={weekendsClosed ? '#10b981' : '#f1f5f9'}
                onValueChange={setWeekendsClosed}
                value={weekendsClosed}
                accessibilityLabel="เสาร์-อาทิตย์ปิดรับ"
              />
            </View>

            <View className="py-4 border-b border-slate-100">
              <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">เวลาตัดรอบ (HH:MM) — หลังเวลานี้นับเป็นวันถัดไป</Text>
              <TextInput value={cutoff} onChangeText={setCutoff} autoCapitalize="none" maxLength={5} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
            </View>
            <View className="py-4 border-b border-slate-100">
              <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">เวลาเริ่มรับ (HH:MM)</Text>
              <TextInput value={startTime} onChangeText={setStartTime} autoCapitalize="none" maxLength={5} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
            </View>
            <View className="py-4 border-b border-slate-100">
              <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">เวลาปิดรับ (HH:MM) — ต้องหลังเวลาเริ่มรับ</Text>
              <TextInput value={deadlineTime} onChangeText={setDeadlineTime} autoCapitalize="none" maxLength={5} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
            </View>
            <View className="py-4 border-b border-slate-100">
              <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">เตือนก่อนเวลารับ (นาที, 1–120)</Text>
              <TextInput value={reminderMinutes} onChangeText={setReminderMinutes} keyboardType="numeric" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
            </View>
            <View className="py-4 border-b border-slate-100">
              <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">จองวันรับล่วงหน้าได้ไม่เกิน (วัน, 1–60)</Text>
              <TextInput value={advanceDays} onChangeText={setAdvanceDays} keyboardType="numeric" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
            </View>
            <View className="py-4 border-b border-slate-100">
              <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">จำนวนออเดอร์รับต่อวัน (ว่าง = ไม่จำกัด, 1–5000)</Text>
              <TextInput value={dailyCap} onChangeText={setDailyCap} keyboardType="numeric" placeholder="ไม่จำกัด" placeholderTextColor="#94a3b8" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
            </View>
            <View className="pt-4">
              <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">จุดรับสินค้า (1–120 ตัวอักษร)</Text>
              <TextInput value={location} onChangeText={setLocation} maxLength={120} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
            </View>

            <TouchableOpacity
              onPress={save}
              disabled={saving}
              accessibilityRole="button"
              className={`mt-5 p-4 rounded-xl items-center ${saving ? 'bg-slate-400' : 'bg-[#6b9649]'}`}
            >
              {saving ? <ActivityIndicator color="white" /> : <Text className="text-white font-ibm-bold text-sm">บันทึกการตั้งค่ารับสินค้า</Text>}
            </TouchableOpacity>
          </>
        )}
      </View>
    </View>
  );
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
  const [homeAutoCloseDays, setHomeAutoCloseDays] = useState('7');
  const [schoolAutoCloseDays, setSchoolAutoCloseDays] = useState('3');
  const [paymentExpiryMinutes, setPaymentExpiryMinutes] = useState('15');
  const [homeDeliveryFee, setHomeDeliveryFee] = useState('50');
  const settingsIdRef = useRef<number | null>(null);

  const fetchSystemSettings = async () => {
    try {
      setIsFetching(true);

      const [{ data: settings, error: settingsError }, { data: bannersData, error: bannersError }] = await Promise.all([
        supabase.from('system_settings').select('*').limit(1).maybeSingle(),
        supabase.from('home_banners').select('id, image_url, is_active').order('id', { ascending: false }),
      ]);

      if (!settingsError && settings) {
        settingsIdRef.current = settings.id;
        setIsMaintenanceMode(settings.is_maintenance_mode);
        setAllowNewRegistrations(settings.allow_new_registrations);
        setSystemVersion(settings.system_version);
        setApiTimeout(String(settings.api_timeout));
        setRequireShopVerification(settings.require_shop_verification);
        setAutoApproveProducts(settings.auto_approve_products);
        setAllowCustomerReviews(settings.allow_customer_reviews);
        setEnableCod(settings.enable_cod);
        setMarketCommissionRate(String(settings.market_commission_rate));
        setMinWithdrawAmount(String(settings.min_withdraw_amount));
        setHomeAutoCloseDays(String(settings.home_auto_close_days ?? 7));
        setSchoolAutoCloseDays(String(settings.school_auto_close_days ?? 3));
        setPaymentExpiryMinutes(String(settings.payment_expiry_minutes ?? 15));
        setHomeDeliveryFee(String(settings.home_delivery_fee ?? 50));
        setAppLogoUri(settings.app_logo_url);
      }

      if (!bannersError && Array.isArray(bannersData)) {
        setBanners(bannersData.map((b: any) => ({ id: String(b.id), url: b.image_url, isActive: b.is_active })));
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
        const { publicUrl } = await uploadPublicFile(localUri, 'public-media', 'banners', 'image/jpeg');
        const { error } = await supabase.from('home_banners').insert({ image_url: publicUrl });
        if (error) throw error;
        Alert.alert('สำเร็จ', 'เพิ่มแบนเนอร์ใหม่ลงระบบเรียบร้อยแล้ว');
        fetchSystemSettings();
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
            const { error } = await supabase.from('home_banners').delete().eq('id', id);
            if (error) throw error;
            Alert.alert('สำเร็จ', 'ลบแบนเนอร์เรียบร้อยแล้ว');
            setBanners(banners.filter((banner) => banner.id !== id));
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
    try {
      const { error } = await supabase.from('home_banners').update({ is_active: !target.isActive }).eq('id', id);
      if (error) throw error;
      setBanners((prev) => prev.map((b) => (b.id === id ? { ...b, isActive: !b.isActive } : b)));
    } catch (error) {
      Alert.alert('ล้มเหลว', 'ไม่สามารถอัปเดตสถานะแบนเนอร์ได้');
    }
  };

  const handleSaveSettings = async () => {
    const homeAutoClose = parseInt(homeAutoCloseDays, 10);
    const schoolAutoClose = parseInt(schoolAutoCloseDays, 10);
    const expiryMinutes = parseInt(paymentExpiryMinutes, 10);
    const deliveryFee = parseFloat(homeDeliveryFee);
    if (!(homeAutoClose >= 0) || !(schoolAutoClose >= 0) || !(expiryMinutes >= 1) || !(deliveryFee >= 0)) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกตัวเลขให้ถูกต้อง: จำนวนวันปิดยอดและค่าจัดส่งต้องไม่ติดลบ เวลาหมดอายุการชำระเงินต้องอย่างน้อย 1 นาที');
      return;
    }
    // parseFloat('abc') is NaN and "|| 0" would silently save 0, so reject bad input explicitly
    const apiTimeoutValue = parseIntStrict(apiTimeout, { min: 1, max: 600000 });
    if (apiTimeoutValue === null) {
      Alert.alert('ข้อผิดพลาด', 'API timeout ต้องเป็นจำนวนเต็มบวก (มิลลิวินาที)');
      return;
    }
    const commissionValue = Number(marketCommissionRate);
    if (!Number.isFinite(commissionValue) || commissionValue < 0 || commissionValue > 100) {
      Alert.alert('ข้อผิดพลาด', 'อัตราค่าคอมมิชชันต้องอยู่ระหว่าง 0-100');
      return;
    }
    const minWithdrawValue = Number(minWithdrawAmount);
    if (!Number.isFinite(minWithdrawValue) || minWithdrawValue < 0) {
      Alert.alert('ข้อผิดพลาด', 'ยอดถอนขั้นต่ำต้องไม่ติดลบ');
      return;
    }

    setIsLoading(true);
    try {
      const payload = {
        is_maintenance_mode: isMaintenanceMode,
        allow_new_registrations: allowNewRegistrations,
        system_version: systemVersion,
        api_timeout: apiTimeoutValue,
        require_shop_verification: requireShopVerification,
        auto_approve_products: autoApproveProducts,
        allow_customer_reviews: allowCustomerReviews,
        enable_cod: enableCod,
        market_commission_rate: commissionValue,
        min_withdraw_amount: minWithdrawValue,
        home_auto_close_days: homeAutoClose,
        school_auto_close_days: schoolAutoClose,
        payment_expiry_minutes: expiryMinutes,
        home_delivery_fee: deliveryFee,
        app_logo_url: appLogoUri,
      };

      // Writes go through the whitelisted RPC (direct writes to system_settings are blocked after cutover).
      await adminUpdateSystemSettings(payload);
      clearPublicSettingsCache();

      Alert.alert("สำเร็จ!", "อัปเดตโครงสร้างระบบและสิทธิ์การใช้งานลงฐานข้อมูลเรียบร้อยแล้ว");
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
          <Text className="font-ibm-bold text-sm text-slate-800">การชำระเงินและการปิดยอด</Text>
        </View>
        <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ปิดยอดอัตโนมัติ: ส่งถึงบ้าน (วัน หลังจัดส่ง)</Text>
            <TextInput value={homeAutoCloseDays} keyboardType="numeric" onChangeText={setHomeAutoCloseDays} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ปิดยอดอัตโนมัติ: รับที่โรงเรียน (วัน หลังพร้อมรับ)</Text>
            <TextInput value={schoolAutoCloseDays} keyboardType="numeric" onChangeText={setSchoolAutoCloseDays} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">หมดเวลาชำระเงิน (นาที)</Text>
            <TextInput value={paymentExpiryMinutes} keyboardType="numeric" onChangeText={setPaymentExpiryMinutes} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-2">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ค่าจัดส่งถึงบ้าน (฿)</Text>
            <TextInput value={homeDeliveryFee} keyboardType="numeric" onChangeText={setHomeDeliveryFee} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
        </View>

        <PickupSettingsSection />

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