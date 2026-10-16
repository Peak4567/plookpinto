import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import {
  COUPON_STATUS_COLOR,
  COUPON_STATUS_LABEL,
  describeCouponDiscount,
  sellerCreateCoupon,
  sellerListCoupons,
  sellerSetCouponActive,
  type Coupon,
  type CouponDiscountType,
} from '../../../../lib/api/coupons';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase } from '../../../../lib/supabase';
import { parseIntStrict, parseMoney, roundMoney } from '../../../../lib/validate';

/**
 * Seller limits (PORT-V3-PLAN §1 / §8.3). The server enforces them in `seller_create_coupon` and
 * `seller_set_coupon_active`; these values only drive the hints and client-side validation.
 * Defaults mirror the migration defaults and are replaced by `system_settings` when readable.
 */
interface SellerLimits {
  enabled: boolean;
  maxActive: number;
  maxPercent: number;
  maxAmount: number;
}

const DEFAULT_LIMITS: SellerLimits = { enabled: true, maxActive: 10, maxPercent: 30, maxAmount: 100 };
const MAX_DAYS = 60;
const MAX_USES_TOTAL = 500;
const MAX_USES_PER_USER = 5;
const CODE_RE = /^[A-Z0-9_-]{3,30}$/;

interface FormState {
  code: string;
  type: CouponDiscountType;
  value: string;
  maxDiscount: string;
  minOrder: string;
  days: string;
  maxUses: string;
  perUser: string;
  note: string;
}

const EMPTY_FORM: FormState = {
  code: '',
  type: 'amount',
  value: '',
  maxDiscount: '',
  minOrder: '0',
  days: '30',
  maxUses: '100',
  perUser: '1',
  note: '',
};

/** Coupons that still count toward the per-shop active cap (server: active, not voided, not expired). */
const countsAsActive = (c: Coupon) => c.is_active && c.status !== 'expired' && c.status !== 'voided';

export default function SellerCouponsScreen() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();
  const [limits, setLimits] = useState<SellerLimits>(DEFAULT_LIMITS);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [isSaving, setIsSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadLimits = useCallback(async () => {
    try {
      const { data, error: settingsError } = await supabase
        .from('system_settings')
        .select('seller_coupons_enabled, seller_coupon_max_active, seller_coupon_max_percent, seller_coupon_max_amount')
        .eq('id', 1)
        .maybeSingle();
      if (settingsError || !data) return;
      setLimits({
        enabled: data.seller_coupons_enabled !== false,
        maxActive: Number(data.seller_coupon_max_active) || DEFAULT_LIMITS.maxActive,
        maxPercent: Number(data.seller_coupon_max_percent) || DEFAULT_LIMITS.maxPercent,
        maxAmount: Number(data.seller_coupon_max_amount) || DEFAULT_LIMITS.maxAmount,
      });
    } catch {
      // keep defaults; the server still enforces the real limits
    }
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const rows = await sellerListCoupons();
      setCoupons(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setCoupons([]);
      setError(toThaiMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!ready || !profile) return;
      setIsLoading(true);
      loadLimits();
      load();
    }, [ready, profile, loadLimits, load])
  );

  const activeCount = coupons.filter(countsAsActive).length;
  const atCap = activeCount >= limits.maxActive;

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  /** Validates the form against the limits; returns the request body or an error message. */
  const buildInput = (): { ok: true; body: Parameters<typeof sellerCreateCoupon>[0] } | { ok: false; message: string } => {
    const code = form.code.trim().toUpperCase();
    if (!CODE_RE.test(code)) return { ok: false, message: 'รหัสคูปองใช้ A-Z 0-9 _ - ได้ ความยาว 3-30 ตัวอักษร' };

    const maxAmount = limits.maxAmount;
    let value: number | null;
    if (form.type === 'percent') {
      value = parseMoney(form.value, { max: limits.maxPercent });
      if (value === null) return { ok: false, message: `ส่วนลดเปอร์เซ็นต์ต้องอยู่ระหว่าง 0.01 ถึง ${limits.maxPercent}%` };
    } else {
      value = parseMoney(form.value, { max: maxAmount });
      if (value === null) return { ok: false, message: `ส่วนลดบาทต้องอยู่ระหว่าง ฿1 ถึง ฿${maxAmount.toLocaleString('th-TH')}` };
    }

    let maxDiscount: number | null = null;
    if (form.type === 'percent') {
      const cap = form.maxDiscount.trim() === '' ? maxAmount : parseMoney(form.maxDiscount, { max: maxAmount });
      if (cap === null) return { ok: false, message: `ส่วนลดสูงสุดต้องไม่เกิน ฿${maxAmount.toLocaleString('th-TH')}` };
      maxDiscount = cap;
    }

    const minOrder = parseMoney(form.minOrder || '0', { allowZero: true });
    if (minOrder === null) return { ok: false, message: 'ยอดสั่งซื้อขั้นต่ำไม่ถูกต้อง' };

    const days = parseIntStrict(form.days, { min: 1, max: MAX_DAYS });
    if (days === null) return { ok: false, message: `อายุคูปองต้องอยู่ระหว่าง 1 ถึง ${MAX_DAYS} วัน` };

    const maxUses = parseIntStrict(form.maxUses, { min: 1, max: MAX_USES_TOTAL });
    if (maxUses === null) return { ok: false, message: `จำนวนครั้งที่ใช้ได้ต้องอยู่ระหว่าง 1 ถึง ${MAX_USES_TOTAL}` };

    const perUser = parseIntStrict(form.perUser, { min: 1, max: MAX_USES_PER_USER });
    if (perUser === null) return { ok: false, message: `จำนวนครั้งต่อผู้ใช้ต้องอยู่ระหว่าง 1 ถึง ${MAX_USES_PER_USER}` };

    const note = form.note.trim();
    return {
      ok: true,
      body: {
        code,
        discount_type: form.type,
        discount_value: value,
        max_discount: maxDiscount,
        min_order_amount: roundMoney(minOrder),
        expires_at: new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString(),
        max_uses_total: maxUses,
        max_uses_per_user: perUser,
        note: note === '' ? null : note,
      },
    };
  };

  const handleCreate = async () => {
    const parsed = buildInput();
    if (!parsed.ok) {
      Alert.alert('ข้อมูลไม่ถูกต้อง', parsed.message);
      return;
    }
    setIsSaving(true);
    try {
      await sellerCreateCoupon(parsed.body);
      setForm(EMPTY_FORM);
      setShowForm(false);
      Alert.alert('สร้างคูปองแล้ว', `คูปอง ${parsed.body.code} พร้อมใช้งาน`);
      setIsLoading(true);
      await load();
    } catch (err) {
      Alert.alert('สร้างคูปองไม่สำเร็จ', toThaiMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = async (coupon: Coupon, next: boolean) => {
    setBusyId(coupon.id);
    try {
      const updated = await sellerSetCouponActive(coupon.id, next);
      setCoupons((prev) => prev.map((c) => (c.id === coupon.id ? { ...c, ...updated } : c)));
    } catch (err) {
      Alert.alert('เปลี่ยนสถานะไม่สำเร็จ', toThaiMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const inputClass = 'bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800';
  const labelClass = 'font-ibm-bold text-xs text-slate-600 mb-1.5 mt-3';

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center" accessibilityRole="button">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">คูปองส่วนลดของร้าน</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
          <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
            <Text className="font-ibm-bold text-xs text-slate-700 mb-2">เงื่อนไขการสร้างคูปอง</Text>
            <Text className="font-ibm text-[11px] text-slate-500 leading-5">
              • ส่วนลดจากคูปองของร้านจะถูกหักจากยอดรับเงินของร้านคุณ{'\n'}
              • ใช้ได้เฉพาะสินค้าของร้านคุณ{'\n'}
              • ส่วนลดไม่เกิน ฿{limits.maxAmount.toLocaleString('th-TH')} หรือ {limits.maxPercent}%{'\n'}
              • ใช้งานพร้อมกันได้ไม่เกิน {limits.maxActive} ใบ (ตอนนี้ {activeCount} ใบ){'\n'}
              • อายุคูปองไม่เกิน {MAX_DAYS} วัน
            </Text>
          </View>

          {!limits.enabled && (
            <View className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-3">
              <Text className="font-ibm-bold text-xs text-amber-700">
                ขณะนี้ระบบปิดการสร้างคูปองของผู้ขายชั่วคราว คูปองที่มีอยู่ยังคงใช้งานตามปกติ
              </Text>
            </View>
          )}

          {error ? (
            <View className="bg-white rounded-xl border border-red-100 p-5 items-center mb-3">
              <Text className="text-xs font-ibm-bold text-slate-600 text-center">{error}</Text>
              <TouchableOpacity
                onPress={() => {
                  setIsLoading(true);
                  load();
                }}
                className="mt-3 bg-[#5b8c4d] rounded-xl px-5 py-2"
              >
                <Text className="text-xs font-ibm-bold text-white">ลองอีกครั้ง</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {limits.enabled && !error && (
            <TouchableOpacity
              onPress={() => setShowForm((v) => !v)}
              disabled={!showForm && atCap}
              accessibilityRole="button"
              className={`flex-row items-center justify-center py-3 rounded-xl mb-3 ${!showForm && atCap ? 'bg-slate-200' : 'bg-[#5b8c4d]'}`}
            >
              <FontAwesome name={showForm ? 'times' : 'plus'} size={12} color="#ffffff" />
              <Text className="font-ibm-bold text-sm text-white ml-2">
                {showForm ? 'ยกเลิกการสร้าง' : atCap ? `ครบ ${limits.maxActive} ใบแล้ว` : 'สร้างคูปองใหม่'}
              </Text>
            </TouchableOpacity>
          )}

          {showForm && (
            <View className="bg-white rounded-xl border border-slate-200 p-4 mb-3">
              <Text className={labelClass}>รหัสคูปอง (A-Z 0-9 _ - ไม่เกิน 30 ตัว)</Text>
              <TextInput
                value={form.code}
                onChangeText={(t) => setField('code', t.toUpperCase())}
                autoCapitalize="characters"
                placeholder="เช่น SHOP10"
                placeholderTextColor="#94a3b8"
                maxLength={30}
                className={inputClass}
              />

              <Text className={labelClass}>รูปแบบส่วนลด</Text>
              <View className="flex-row" style={{ gap: 8 }}>
                {(['amount', 'percent'] as CouponDiscountType[]).map((t) => (
                  <TouchableOpacity
                    key={t}
                    onPress={() => setField('type', t)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: form.type === t }}
                    className={`flex-1 py-2.5 rounded-xl border items-center ${form.type === t ? 'bg-[#e2edd9] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
                  >
                    <Text className={`font-ibm-bold text-xs ${form.type === t ? 'text-[#5b8c4d]' : 'text-slate-500'}`}>
                      {t === 'amount' ? 'ลดเป็นบาท' : 'ลดเป็น %'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text className={labelClass}>
                {form.type === 'amount' ? `ส่วนลด (฿, สูงสุด ${limits.maxAmount})` : `ส่วนลด (%, สูงสุด ${limits.maxPercent})`}
              </Text>
              <TextInput
                value={form.value}
                onChangeText={(t) => setField('value', t)}
                keyboardType="decimal-pad"
                placeholder={form.type === 'amount' ? 'เช่น 20' : 'เช่น 10'}
                placeholderTextColor="#94a3b8"
                className={inputClass}
              />

              {form.type === 'percent' && (
                <>
                  <Text className={labelClass}>ลดสูงสุดไม่เกิน (฿) — เว้นว่างเพื่อใช้ ฿{limits.maxAmount}</Text>
                  <TextInput
                    value={form.maxDiscount}
                    onChangeText={(t) => setField('maxDiscount', t)}
                    keyboardType="decimal-pad"
                    placeholder={`ไม่เกิน ${limits.maxAmount}`}
                    placeholderTextColor="#94a3b8"
                    className={inputClass}
                  />
                </>
              )}

              <Text className={labelClass}>ยอดสั่งซื้อขั้นต่ำ (฿, 0 = ไม่กำหนด)</Text>
              <TextInput
                value={form.minOrder}
                onChangeText={(t) => setField('minOrder', t)}
                keyboardType="decimal-pad"
                className={inputClass}
              />

              <Text className={labelClass}>อายุคูปอง (วัน, 1-{MAX_DAYS})</Text>
              <TextInput
                value={form.days}
                onChangeText={(t) => setField('days', t)}
                keyboardType="number-pad"
                className={inputClass}
              />

              <Text className={labelClass}>จำนวนครั้งที่ใช้ได้ทั้งหมด (1-{MAX_USES_TOTAL})</Text>
              <TextInput
                value={form.maxUses}
                onChangeText={(t) => setField('maxUses', t)}
                keyboardType="number-pad"
                className={inputClass}
              />

              <Text className={labelClass}>จำนวนครั้งต่อผู้ใช้ 1 คน (1-{MAX_USES_PER_USER})</Text>
              <TextInput
                value={form.perUser}
                onChangeText={(t) => setField('perUser', t)}
                keyboardType="number-pad"
                className={inputClass}
              />

              <Text className={labelClass}>หมายเหตุภายในร้าน (ไม่บังคับ)</Text>
              <TextInput
                value={form.note}
                onChangeText={(t) => setField('note', t)}
                maxLength={200}
                placeholder="เช่น โปรสิ้นเดือน"
                placeholderTextColor="#94a3b8"
                className={inputClass}
              />

              <TouchableOpacity
                onPress={handleCreate}
                disabled={isSaving}
                accessibilityRole="button"
                className={`mt-5 py-3.5 rounded-xl items-center ${isSaving ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
              >
                {isSaving ? <ActivityIndicator color="white" /> : (
                  <Text className="font-ibm-bold text-sm text-white">บันทึกคูปอง</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          <Text className="font-ibm-bold text-sm text-slate-800 mt-3 mb-2">คูปองทั้งหมดของร้าน</Text>
          {coupons.length === 0 ? (
            <View className="bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="ticket" size={26} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2 text-center">ยังไม่มีคูปองของร้าน</Text>
            </View>
          ) : (
            coupons.map((c) => {
              const st = COUPON_STATUS_COLOR[c.status] ?? COUPON_STATUS_COLOR.inactive;
              const locked = c.status === 'expired' || c.status === 'voided';
              return (
                <View key={c.id} className="bg-white rounded-xl border border-slate-200 p-3.5 mb-3">
                  <View className="flex-row items-center justify-between mb-1.5">
                    <View className="border border-dashed rounded-xl px-2 py-1 border-amber-500">
                      <Text className="text-[11px] font-ibm-bold text-amber-600">{c.code}</Text>
                    </View>
                    <View style={{ backgroundColor: st.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                      <Text className="font-ibm-bold" style={{ color: st.color, fontSize: 10 }}>
                        {COUPON_STATUS_LABEL[c.status] ?? c.status}
                      </Text>
                    </View>
                  </View>
                  <Text className="font-ibm-bold text-sm text-slate-800 mt-1">{describeCouponDiscount(c)}</Text>
                  <Text className="font-ibm text-[11px] text-slate-500 mt-1">
                    {c.min_order_amount > 0 ? `ขั้นต่ำ ฿${Number(c.min_order_amount).toLocaleString('th-TH')} · ` : ''}
                    ใช้แล้ว {c.uses_count}/{c.max_uses_total ?? '∞'} ครั้ง · ต่อคน {c.max_uses_per_user} ครั้ง
                  </Text>
                  <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">
                    หมดเขต {new Date(c.expires_at).toLocaleDateString('th-TH')}
                  </Text>
                  <View className="flex-row items-center justify-between mt-3 pt-3 border-t border-slate-100">
                    <Text className="font-ibm-bold text-xs text-slate-600">{c.is_active ? 'เปิดใช้งาน' : 'ปิดอยู่'}</Text>
                    {busyId === c.id ? (
                      <ActivityIndicator size="small" color="#5b8c4d" />
                    ) : (
                      <Switch
                        value={c.is_active}
                        disabled={locked}
                        onValueChange={(next) => handleToggle(c, next)}
                        trackColor={{ false: '#e2e8f0', true: '#a7c99a' }}
                        thumbColor={c.is_active ? '#5b8c4d' : '#f8fafc'}
                        accessibilityLabel={`เปิดใช้งานคูปอง ${c.code}`}
                      />
                    )}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}
