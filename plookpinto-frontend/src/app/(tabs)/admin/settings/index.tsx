import { FontAwesome } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase, uploadPublicFile } from '../../../../lib/supabase';
import { clearPublicSettingsCache } from '../../../../lib/settings';
import { parseIntStrict, parseMoney } from '../../../../lib/validate';
import { getInstalledVersion, isStrictVersion, compareVersions } from '../../../../lib/version';

interface Banner {
  id: string;
  url: string;
  isActive: boolean;
}

/** `HH:MM` 24-hour clock (B.6 `time` columns). */
const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
function isHHMM(value: string): boolean {
  return HHMM_RE.test(value.trim());
}
function hhmmToMinutes(value: string): number {
  const [h, m] = value.trim().split(':').map(Number);
  return h * 60 + m;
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

  // F.2 / C.3: image-limit, payment timing, topup limits, refund window, AI enable.
  const [imageLimitEnabled, setImageLimitEnabled] = useState(true);
  const [imageMaxKb, setImageMaxKb] = useState('1024');
  const [imageMaxDimension, setImageMaxDimension] = useState('1600');
  const [imageJpegQuality, setImageJpegQuality] = useState('0.80');
  const [paymentTimeoutMinutes, setPaymentTimeoutMinutes] = useState('30');
  const [paymentGraceMinutes, setPaymentGraceMinutes] = useState('15');
  const [topupMinAmount, setTopupMinAmount] = useState('20');
  const [topupMaxAmount, setTopupMaxAmount] = useState('50000');
  const [aiChatEnabled, setAiChatEnabled] = useState(false);

  // FE-5 / DESIGN-V3 B.6: school pickup (ประตู 7), order controls, refund window (hours), coupons.
  const [pickupEnabled, setPickupEnabled] = useState(true);
  const [shippingEnabled, setShippingEnabled] = useState(true);
  const [orderCutoffTime, setOrderCutoffTime] = useState('20:00');
  const [pickupStartTime, setPickupStartTime] = useState('15:30');
  const [pickupDeadlineTime, setPickupDeadlineTime] = useState('17:30');
  const [pickupReminderMinutes, setPickupReminderMinutes] = useState('15');
  const [pickupLocationText, setPickupLocationText] = useState('');
  const [dailyOrderCap, setDailyOrderCap] = useState('');
  const [weekendsClosed, setWeekendsClosed] = useState(true);
  const [pickupMaxAdvanceDays, setPickupMaxAdvanceDays] = useState('14');
  const [ordersPaused, setOrdersPaused] = useState(false);
  const [ordersPausedMessage, setOrdersPausedMessage] = useState('');
  const [refundWindowHours, setRefundWindowHours] = useState('24');
  const [couponValidDays, setCouponValidDays] = useState('30');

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

        setImageLimitEnabled(settings.image_limit_enabled ?? true);
        setImageMaxKb(String(settings.image_max_kb ?? 1024));
        setImageMaxDimension(String(settings.image_max_dimension ?? 1600));
        setImageJpegQuality(String(settings.image_jpeg_quality ?? 0.8));
        setPaymentTimeoutMinutes(String(settings.payment_timeout_minutes ?? 30));
        setPaymentGraceMinutes(String(settings.payment_grace_minutes ?? 15));
        setTopupMinAmount(String(settings.topup_min_amount ?? 20));
        setTopupMaxAmount(String(settings.topup_max_amount ?? 50000));
        setAiChatEnabled(settings.ai_chat_enabled ?? false);

        setPickupEnabled(settings.pickup_enabled ?? true);
        setShippingEnabled(settings.shipping_enabled ?? true);
        // `time` columns come back as 'HH:MM:SS'; the form edits 'HH:MM'.
        setOrderCutoffTime(String(settings.order_cutoff_time ?? '20:00').slice(0, 5));
        setPickupStartTime(String(settings.pickup_start_time ?? '15:30').slice(0, 5));
        setPickupDeadlineTime(String(settings.pickup_deadline_time ?? '17:30').slice(0, 5));
        setPickupReminderMinutes(String(settings.pickup_reminder_minutes ?? 15));
        setPickupLocationText(settings.pickup_location_text ?? '');
        setDailyOrderCap(settings.daily_order_cap == null ? '' : String(settings.daily_order_cap));
        setWeekendsClosed(settings.weekends_closed ?? true);
        setPickupMaxAdvanceDays(String(settings.pickup_max_advance_days ?? 14));
        setOrdersPaused(settings.orders_paused ?? false);
        setOrdersPausedMessage(settings.orders_paused_message ?? '');
        setRefundWindowHours(String(settings.refund_window_hours ?? 24));
        setCouponValidDays(String(settings.coupon_valid_days ?? 30));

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
        const { publicUrl } = await uploadPublicFile(localUri, 'public-media', 'admin/banners', mime);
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
    const timeout = parseIntStrict(apiTimeout, { min: 1, max: 600000 });
    if (timeout === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอก API Timeout เป็นจำนวนเต็มบวก');
      return;
    }
    if (!systemVersion.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกเวอร์ชันแอป');
      return;
    }

    const imageMaxKbNum = parseIntStrict(imageMaxKb, { min: 100, max: 20480 });
    if (imageMaxKbNum === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกขนาดไฟล์ภาพสูงสุดให้ถูกต้อง (100-20480 KB)');
      return;
    }
    const imageMaxDimensionNum = parseIntStrict(imageMaxDimension, { min: 320, max: 4096 });
    if (imageMaxDimensionNum === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกความละเอียดสูงสุดให้ถูกต้อง (320-4096 px)');
      return;
    }
    const imageJpegQualityNum = Number(imageJpegQuality);
    if (!Number.isFinite(imageJpegQualityNum) || imageJpegQualityNum < 0.3 || imageJpegQualityNum > 1) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกคุณภาพ JPEG ให้ถูกต้อง (0.30-1.00)');
      return;
    }
    const paymentTimeoutNum = parseIntStrict(paymentTimeoutMinutes, { min: 5, max: 1440 });
    if (paymentTimeoutNum === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกเวลาหมดอายุการชำระเงินให้ถูกต้อง (5-1440 นาที)');
      return;
    }
    const paymentGraceNum = parseIntStrict(paymentGraceMinutes, { min: 0, max: 120 });
    if (paymentGraceNum === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกเวลาผ่อนผันการชำระเงินให้ถูกต้อง (0-120 นาที)');
      return;
    }
    const topupMinNum = parseMoney(topupMinAmount, { min: 0.01 });
    if (topupMinNum === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกยอดเติมเงินขั้นต่ำให้ถูกต้อง');
      return;
    }
    const topupMaxNum = parseMoney(topupMaxAmount, { min: topupMinNum });
    if (topupMaxNum === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกยอดเติมเงินสูงสุดให้ถูกต้อง (ต้องไม่น้อยกว่ายอดขั้นต่ำ)');
      return;
    }
    // FE-5 / B.6 validation (server CHECK constraints are the final guard).
    if (!pickupEnabled && !shippingEnabled) {
      Alert.alert('ข้อผิดพลาด', 'ต้องเปิดอย่างน้อยหนึ่งวิธีรับสินค้า (รับที่โรงเรียน หรือ จัดส่งพัสดุ)');
      return;
    }
    if (!isHHMM(orderCutoffTime) || !isHHMM(pickupStartTime) || !isHHMM(pickupDeadlineTime)) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกเวลาในรูปแบบ HH:MM (24 ชั่วโมง) ให้ครบทุกช่อง');
      return;
    }
    if (hhmmToMinutes(pickupDeadlineTime) <= hhmmToMinutes(pickupStartTime)) {
      Alert.alert('ข้อผิดพลาด', 'เวลาปิดรับของต้องมากกว่าเวลาเริ่มรับของ');
      return;
    }
    const reminderNum = parseIntStrict(pickupReminderMinutes, { min: 1, max: 120 });
    if (reminderNum === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกเวลาแจ้งเตือนก่อนปิดรับ (1-120 นาที)');
      return;
    }
    const locationTrimmed = pickupLocationText.trim();
    if (locationTrimmed === '' || locationTrimmed.length > 120) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกจุดรับสินค้า (1-120 ตัวอักษร)');
      return;
    }
    let capNum: number | null = null;
    if (dailyOrderCap.trim() !== '') {
      capNum = parseIntStrict(dailyOrderCap, { min: 1, max: 5000 });
      if (capNum === null) {
        Alert.alert('ข้อผิดพลาด', 'จำกัดออเดอร์ต่อวันต้องเป็นจำนวนเต็ม 1-5000 หรือเว้นว่างเพื่อไม่จำกัด');
        return;
      }
    }
    const advanceNum = parseIntStrict(pickupMaxAdvanceDays, { min: 1, max: 60 });
    if (advanceNum === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกจำนวนวันจองล่วงหน้า (1-60 วัน)');
      return;
    }
    const pausedMessageTrimmed = ordersPausedMessage.trim();
    if (pausedMessageTrimmed.length > 200) {
      Alert.alert('ข้อผิดพลาด', 'ข้อความแจ้งปิดรับออเดอร์ต้องไม่เกิน 200 ตัวอักษร');
      return;
    }
    const refundHoursNum = parseIntStrict(refundWindowHours, { min: 1, max: 720 });
    if (refundHoursNum === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกระยะเวลาขอเคลมหลังรับสินค้า (1-720 ชั่วโมง)');
      return;
    }
    const couponDaysNum = parseIntStrict(couponValidDays, { min: 1, max: 365 });
    if (couponDaysNum === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกอายุคูปองให้ถูกต้อง (1-365 วัน)');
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
        const uploaded = await uploadPublicFile(logoUrl, 'public-media', 'admin/logos', pickedLogoMime || 'image/jpeg');
        logoUrl = uploaded.publicUrl;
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
        image_limit_enabled: imageLimitEnabled,
        image_max_kb: imageMaxKbNum,
        image_max_dimension: imageMaxDimensionNum,
        image_jpeg_quality: imageJpegQualityNum,
        payment_timeout_minutes: paymentTimeoutNum,
        payment_grace_minutes: paymentGraceNum,
        topup_min_amount: topupMinNum,
        topup_max_amount: topupMaxNum,
        pickup_enabled: pickupEnabled,
        shipping_enabled: shippingEnabled,
        order_cutoff_time: orderCutoffTime.trim(),
        pickup_start_time: pickupStartTime.trim(),
        pickup_deadline_time: pickupDeadlineTime.trim(),
        pickup_reminder_minutes: reminderNum,
        pickup_location_text: locationTrimmed,
        daily_order_cap: capNum,
        weekends_closed: weekendsClosed,
        pickup_max_advance_days: advanceNum,
        orders_paused: ordersPaused,
        orders_paused_message: pausedMessageTrimmed === '' ? null : pausedMessageTrimmed,
        refund_window_hours: refundHoursNum,
        coupon_valid_days: couponDaysNum,
        // ai_chat_enabled intentionally NOT written here — /admin/ai is the single source of
        // truth for that toggle (see code review note); this screen only displays it read-only.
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
      clearPublicSettingsCache();
      Alert.alert("สำเร็จ!", "อัปเดตโครงสร้างระบบและสิทธิ์การใช้งานลงฐานข้อมูลเรียบร้อยแล้ว");
    } catch (error) {
      console.error('Save system settings error:', error);
      // Supabase PostgrestError is not an Error instance; read `.message` (CHECK violations land here).
      const rawMessage = (error as { message?: unknown } | null)?.message;
      Alert.alert(
        'ข้อผิดพลาด',
        typeof rawMessage === 'string' && rawMessage.trim() !== ''
          ? `บันทึกไม่สำเร็จ: ${rawMessage}`
          : 'ไม่สามารถบันทึกการปรับเปลี่ยนไปยังฐานข้อมูลได้'
      );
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
              <Text className="font-ibm-bold text-sm text-slate-800">เปิดระบบรีวิวและให้คะแนนสินค้า</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ควบคุมการเขียนและแก้ไขรีวิวของผู้ซื้อทั้งระบบ (ปิดแล้วรีวิวเดิมยังแสดงอยู่)</Text>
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

        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">ขนาดรูปภาพที่อัปโหลดได้ (Image Limit)</Text>
        </View>
        <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-8">
          <View className="flex-row items-center justify-between pb-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">บังคับจำกัดขนาดรูปภาพ</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">บีบอัดรูปภาพทุกจุดอัปโหลดให้ไม่เกินค่าที่กำหนด</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={imageLimitEnabled ? '#10b981' : '#f1f5f9'} onValueChange={setImageLimitEnabled} value={imageLimitEnabled} />
          </View>
          <View className="mt-4 mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ขนาดไฟล์สูงสุด (KB)</Text>
            <TextInput value={imageMaxKb} keyboardType="numeric" onChangeText={setImageMaxKb} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ความละเอียดด้านยาวสูงสุด (px)</Text>
            <TextInput value={imageMaxDimension} keyboardType="numeric" onChangeText={setImageMaxDimension} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">คุณภาพ JPEG (0.30 - 1.00)</Text>
            <TextInput value={imageJpegQuality} keyboardType="decimal-pad" onChangeText={setImageJpegQuality} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
        </View>

        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">การชำระเงิน เติมเงิน และคืนเงิน</Text>
        </View>
        <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-8">
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">เวลาหมดอายุการชำระเงิน (นาที)</Text>
            <TextInput value={paymentTimeoutMinutes} keyboardType="numeric" onChangeText={setPaymentTimeoutMinutes} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ระยะเวลาผ่อนผันหลังหมดเวลา (นาที)</Text>
            <TextInput value={paymentGraceMinutes} keyboardType="numeric" onChangeText={setPaymentGraceMinutes} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ยอดเติมเงินขั้นต่ำ (฿)</Text>
            <TextInput value={topupMinAmount} keyboardType="decimal-pad" onChangeText={setTopupMinAmount} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ยอดเติมเงินสูงสุด (฿)</Text>
            <TextInput value={topupMaxAmount} keyboardType="decimal-pad" onChangeText={setTopupMaxAmount} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
        </View>

        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">การเคลมและคูปอง</Text>
        </View>
        <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-8">
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">เวลาขอเคลมหลังรับสินค้า (ชั่วโมง, 1-720)</Text>
            <Text className="font-ibm text-[10px] text-slate-400 mb-2 ml-1">นับจากเวลารับสินค้า (รับที่โรงเรียน) หรือเวลาสำเร็จ (จัดส่ง)</Text>
            <TextInput value={refundWindowHours} keyboardType="number-pad" onChangeText={setRefundWindowHours} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">อายุคูปอง (วัน, 1-365)</Text>
            <TextInput value={couponValidDays} keyboardType="number-pad" onChangeText={setCouponValidDays} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
        </View>

        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">การรับสินค้าที่โรงเรียน (ประตู 7)</Text>
        </View>
        <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <View className="flex-row items-center justify-between pb-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">เปิดรับสินค้าที่โรงเรียน</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ผู้ซื้อเลือกรับที่ประตู 7 ได้</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={pickupEnabled ? '#10b981' : '#f1f5f9'} value={pickupEnabled} onValueChange={(v) => {
              if (!v && !shippingEnabled) {
                Alert.alert('ไม่สามารถปิดได้', 'ต้องเปิดอย่างน้อยหนึ่งวิธีรับสินค้า');
                return;
              }
              setPickupEnabled(v);
            }} />
          </View>
          <View className="flex-row items-center justify-between py-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">เปิดจัดส่งพัสดุ</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ผู้ซื้อเลือกจัดส่งทางพัสดุได้</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={shippingEnabled ? '#10b981' : '#f1f5f9'} value={shippingEnabled} onValueChange={(v) => {
              if (!v && !pickupEnabled) {
                Alert.alert('ไม่สามารถปิดได้', 'ต้องเปิดอย่างน้อยหนึ่งวิธีรับสินค้า');
                return;
              }
              setShippingEnabled(v);
            }} />
          </View>

          <View className="mt-4 mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ตัดรอบสั่งซื้อ (HH:MM)</Text>
            <TextInput value={orderCutoffTime} onChangeText={setOrderCutoffTime} placeholder="20:00" maxLength={5} autoCapitalize="none" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">เริ่มรับของ (HH:MM)</Text>
            <TextInput value={pickupStartTime} onChangeText={setPickupStartTime} placeholder="15:30" maxLength={5} autoCapitalize="none" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ปิดรับของ (HH:MM) — ต้องมากกว่าเวลาเริ่มรับ</Text>
            <TextInput value={pickupDeadlineTime} onChangeText={setPickupDeadlineTime} placeholder="17:30" maxLength={5} autoCapitalize="none" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">แจ้งเตือนก่อนปิดรับ (นาที, 1-120)</Text>
            <TextInput value={pickupReminderMinutes} keyboardType="number-pad" onChangeText={setPickupReminderMinutes} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">จุดรับสินค้า (สูงสุด 120 ตัวอักษร)</Text>
            <TextInput value={pickupLocationText} onChangeText={setPickupLocationText} maxLength={120} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">จำกัดออเดอร์ต่อวัน (ว่าง = ไม่จำกัด, 1-5000)</Text>
            <TextInput value={dailyOrderCap} onChangeText={setDailyOrderCap} keyboardType="number-pad" placeholder="ไม่จำกัด" placeholderTextColor="#94a3b8" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">จองล่วงหน้าได้สูงสุด (วัน, 1-60)</Text>
            <TextInput value={pickupMaxAdvanceDays} keyboardType="number-pad" onChangeText={setPickupMaxAdvanceDays} className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="flex-row items-center justify-between pt-2">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">ปิดรับสินค้าเสาร์-อาทิตย์</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">วันเสาร์และอาทิตย์ไม่มีรอบรับสินค้า</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={weekendsClosed ? '#10b981' : '#f1f5f9'} value={weekendsClosed} onValueChange={setWeekendsClosed} />
          </View>
        </View>

        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">ควบคุมการรับออเดอร์</Text>
        </View>
        <View className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <View className="flex-row items-center justify-between pb-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">หยุดรับออเดอร์ใหม่ชั่วคราว</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ออเดอร์ที่มีอยู่แล้วยังดำเนินการต่อได้ (แอดมินสั่งซื้อได้เสมอ)</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#fca5a5' }} thumbColor={ordersPaused ? '#ef4444' : '#f1f5f9'} value={ordersPaused} onValueChange={setOrdersPaused} />
          </View>
          <View className="mt-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ข้อความแจ้งผู้ซื้อ (ไม่บังคับ, สูงสุด 200 ตัวอักษร)</Text>
            <TextInput value={ordersPausedMessage} onChangeText={setOrdersPausedMessage} maxLength={200} multiline placeholder="เช่น ปิดรับออเดอร์ชั่วคราวช่วงสอบ" placeholderTextColor="#94a3b8" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
        </View>

        <View className="px-4 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">ผู้ช่วย AI</Text>
        </View>
        {/* The enable toggle lives in exactly one place (/admin/ai) to avoid two screens racing
            to write `system_settings.ai_chat_enabled`. This card is read-only + a shortcut. */}
        <TouchableOpacity
          onPress={() => router.push('/admin/ai')}
          className="mx-4 bg-white rounded-xl border border-slate-200 p-4 mb-8 flex-row items-center justify-between"
        >
          <View className="flex-1 pr-4">
            <Text className="font-ibm-bold text-sm text-slate-800">เปิดใช้งานผู้ช่วย AI</Text>
            <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">
              สถานะปัจจุบัน: {aiChatEnabled ? 'เปิดใช้งาน' : 'ปิดใช้งาน'} — แก้ไขได้ที่หน้า "ตั้งค่าผู้ช่วย AI"
            </Text>
          </View>
          <FontAwesome name="chevron-right" size={14} color="#cbd5e1" />
        </TouchableOpacity>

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