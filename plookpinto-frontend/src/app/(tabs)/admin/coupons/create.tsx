import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { callRpc } from '../../../../lib/api/core';
import {
  adminCreateCoupon,
  type AdminCouponInput,
  type CouponDiscountType,
  type CouponFunder,
} from '../../../../lib/api/coupons';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase } from '../../../../lib/supabase';
import { parseIntStrict, parseMoney, roundMoney } from '../../../../lib/validate';

const CODE_RE = /^[A-Z0-9_-]{3,30}$/;
const MAX_DAYS = 365;

interface ShopOption {
  id: number;
  shop_name: string;
}

/** One row of `admin_list_shop_requests` (only the fields used here). */
interface ShopRequestRow {
  shop: { id: number; shop_name: string; status: string } | null;
}

interface FormState {
  funder: CouponFunder;
  shop: ShopOption | null;
  code: string;
  type: CouponDiscountType;
  value: string;
  maxDiscount: string;
  minOrder: string;
  days: string;
  maxUses: string;
  perUser: string;
  budget: string;
  sponsor: string;
  owner: string;
  note: string;
}

const EMPTY: FormState = {
  funder: 'school',
  shop: null,
  code: '',
  type: 'amount',
  value: '',
  maxDiscount: '',
  minOrder: '0',
  days: '30',
  maxUses: '',
  perUser: '1',
  budget: '',
  sponsor: '',
  owner: '',
  note: '',
};

type BuildResult = { ok: true; body: AdminCouponInput } | { ok: false; message: string };

export default function AdminCreateCouponScreen() {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [isSaving, setIsSaving] = useState(false);
  const [shopModal, setShopModal] = useState(false);
  const [shops, setShops] = useState<ShopOption[]>([]);
  const [shopsLoading, setShopsLoading] = useState(false);
  const [shopSearch, setShopSearch] = useState('');

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const openShopModal = async () => {
    setShopModal(true);
    if (shops.length > 0) return;
    setShopsLoading(true);
    try {
      try {
        const rows = await callRpc<ShopRequestRow[]>('admin_list_shop_requests', { p_status: 'approved' });
        const list = (Array.isArray(rows) ? rows : [])
          .map((r) => r.shop)
          .filter((s): s is { id: number; shop_name: string; status: string } => !!s && s.status === 'approved')
          .map((s) => ({ id: s.id, shop_name: s.shop_name }));
        if (list.length > 0) {
          setShops(list);
          return;
        }
      } catch {}

      const { data } = await supabase.from('shops').select('id, shop_name').eq('status', 'approved');
      if (Array.isArray(data)) {
        setShops(data.map((s) => ({ id: s.id, shop_name: s.shop_name })));
      }
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      setShopsLoading(false);
    }
  };

  const buildInput = (): BuildResult => {
    const code = form.code.trim().toUpperCase();
    if (!CODE_RE.test(code)) return { ok: false, message: 'รหัสคูปองใช้ A-Z 0-9 _ - ได้ ความยาว 3-30 ตัวอักษร' };

    if (form.funder === 'shop' && !form.shop) return { ok: false, message: 'กรุณาเลือกร้านค้าที่ออกค่าใช้จ่าย' };

    let value: number | null;
    if (form.type === 'percent') {
      value = parseMoney(form.value, { max: 100 });
      if (value === null) return { ok: false, message: 'ส่วนลดเปอร์เซ็นต์ต้องอยู่ระหว่าง 0.01 ถึง 100' };
    } else {
      value = parseMoney(form.value);
      if (value === null) return { ok: false, message: 'ส่วนลดบาทต้องมากกว่า 0' };
    }

    let maxDiscount: number | null = null;
    if (form.type === 'percent' && form.maxDiscount.trim() !== '') {
      maxDiscount = parseMoney(form.maxDiscount);
      if (maxDiscount === null) return { ok: false, message: 'ส่วนลดสูงสุดต้องมากกว่า 0' };
    }

    const minOrder = parseMoney(form.minOrder || '0', { allowZero: true });
    if (minOrder === null) return { ok: false, message: 'ยอดสั่งซื้อขั้นต่ำไม่ถูกต้อง' };

    const days = parseIntStrict(form.days, { min: 1, max: MAX_DAYS });
    if (days === null) return { ok: false, message: `อายุคูปองต้องอยู่ระหว่าง 1 ถึง ${MAX_DAYS} วัน` };

    let maxUses: number | null = null;
    if (form.maxUses.trim() !== '') {
      maxUses = parseIntStrict(form.maxUses, { min: 1 });
      if (maxUses === null) return { ok: false, message: 'จำนวนครั้งที่ใช้ได้ทั้งหมดต้องเป็นจำนวนเต็มบวก (เว้นว่าง = ไม่จำกัด)' };
    }

    const perUser = parseIntStrict(form.perUser, { min: 1, max: 10 });
    if (perUser === null) return { ok: false, message: 'จำนวนครั้งต่อผู้ใช้ต้องอยู่ระหว่าง 1 ถึง 10' };

    let budget: number | null = null;
    let sponsor: string | null = null;
    if (form.funder === 'school') {
      budget = parseMoney(form.budget);
      if (budget === null) return { ok: false, message: 'คูปองโรงเรียนต้องระบุงบประมาณรวม (มากกว่า 0)' };
      sponsor = form.sponsor.trim() === '' ? null : form.sponsor.trim();
      if (sponsor && sponsor.length > 80) return { ok: false, message: 'ชื่อผู้สนับสนุนต้องไม่เกิน 80 ตัวอักษร' };
    }

    const owner = form.owner.trim().replace(/^@/, '');
    const note = form.note.trim();

    return {
      ok: true,
      body: {
        funder: form.funder,
        code,
        discount_type: form.type,
        discount_value: value,
        max_discount: maxDiscount,
        min_order_amount: roundMoney(minOrder),
        expires_at: new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString(),
        max_uses_total: maxUses,
        max_uses_per_user: perUser,
        shop_id: form.funder === 'shop' ? form.shop?.id ?? null : null,
        budget_amount: budget,
        sponsor_name: sponsor,
        owner_username: owner === '' ? null : owner,
        note: note === '' ? null : note,
      },
    };
  };

  const createLockRef = useRef(false);

  const handleSubmit = async () => {
    if (createLockRef.current) return;
    const parsed = buildInput();
    if (!parsed.ok) {
      Alert.alert('ข้อมูลไม่ถูกต้อง', parsed.message);
      return;
    }
    createLockRef.current = true;
    setIsSaving(true);
    try {
      await adminCreateCoupon(parsed.body);
      if (parsed.body.funder === 'school') {
        Alert.alert(
          'สร้างคูปองแล้ว',
          'คูปองโรงเรียนถูกสร้างแบบปิดและซ่อนอยู่ กรุณาเปิดใช้และเลือกขอบเขต (ทุกร้าน หรือเฉพาะสินค้า) จากรายการคูปอง',
          [{ text: 'ตกลง', onPress: () => router.back() }]
        );
      } else {
        Alert.alert('สร้างคูปองแล้ว', `คูปองร้านค้า ${parsed.body.code} เปิดใช้งานแล้ว`, [
          { text: 'ตกลง', onPress: () => router.back() },
        ]);
      }
    } catch (err) {
      Alert.alert('สร้างคูปองไม่สำเร็จ', toThaiMessage(err));
    } finally {
      createLockRef.current = false;
      setIsSaving(false);
    }
  };

  const inputClass = 'bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800';
  const labelClass = 'font-ibm-bold text-xs text-slate-600 mb-1.5 mt-3';

  const segment = <T extends string>(
    options: { key: T; label: string }[],
    value: T,
    onChange: (v: T) => void
  ) => (
    <View className="flex-row" style={{ gap: 8 }}>
      {options.map((o) => (
        <TouchableOpacity
          key={o.key}
          onPress={() => onChange(o.key)}
          accessibilityRole="radio"
          accessibilityState={{ selected: value === o.key }}
          className={`flex-1 py-2.5 rounded-xl border items-center ${value === o.key ? 'bg-[#e2edd9] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
        >
          <Text className={`font-ibm-bold text-xs ${value === o.key ? 'text-[#5b8c4d]' : 'text-slate-500'}`}>{o.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  const filteredShops = shops.filter((s) => {
    const q = shopSearch.trim().toLowerCase();
    return q === '' || s.shop_name.toLowerCase().includes(q) || String(s.id) === q;
  });

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center" accessibilityRole="button">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="font-ibm-bold text-base text-slate-800">สร้างคูปองใหม่</Text>
        <View className="w-14" />
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
        <View className="bg-white rounded-xl border border-slate-200 p-4">
          <Text className={labelClass}>ผู้ออกค่าใช้จ่าย</Text>
          {segment<CouponFunder>(
            [
              { key: 'school', label: 'โรงเรียน / ผู้สนับสนุน' },
              { key: 'shop', label: 'ร้านค้า (หักจาก payout)' },
            ],
            form.funder,
            (v) => set('funder', v)
          )}

          {form.funder === 'shop' && (
            <>
              <Text className={labelClass}>ร้านค้า</Text>
              <TouchableOpacity
                onPress={openShopModal}
                accessibilityRole="button"
                className="flex-row items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-4 py-3"
              >
                <Text className={`font-ibm text-sm ${form.shop ? 'text-slate-800' : 'text-slate-400'}`}>
                  {form.shop ? `${form.shop.shop_name} (#${form.shop.id})` : 'แตะเพื่อเลือกร้านค้า'}
                </Text>
                <FontAwesome name="chevron-down" size={11} color="#94a3b8" />
              </TouchableOpacity>
              <Text className="font-ibm text-[10px] text-slate-400 mt-1.5">คูปองร้านใช้ได้เฉพาะสินค้าของร้านนี้ และส่วนลดถูกหักจากยอดรับเงินของร้าน</Text>
            </>
          )}

          {form.funder === 'school' && (
            <>
              <Text className={labelClass}>งบประมาณรวม (฿)</Text>
              <TextInput
                value={form.budget}
                onChangeText={(t) => set('budget', t)}
                keyboardType="decimal-pad"
                placeholder="เช่น 5000"
                placeholderTextColor="#94a3b8"
                className={inputClass}
              />
              <Text className={labelClass}>ชื่อผู้สนับสนุน (ไม่บังคับ, ≤ 80 ตัวอักษร)</Text>
              <TextInput
                value={form.sponsor}
                onChangeText={(t) => set('sponsor', t)}
                maxLength={80}
                placeholder="เช่น ชื่อมูลนิธิ / ผู้บริจาค"
                placeholderTextColor="#94a3b8"
                className={inputClass}
              />
            </>
          )}

          <Text className={labelClass}>รหัสคูปอง (A-Z 0-9 _ - ไม่เกิน 30 ตัว)</Text>
          <TextInput
            value={form.code}
            onChangeText={(t) => set('code', t.toUpperCase())}
            autoCapitalize="characters"
            maxLength={30}
            placeholder="เช่น SCHOOL50"
            placeholderTextColor="#94a3b8"
            className={inputClass}
          />

          <Text className={labelClass}>รูปแบบส่วนลด</Text>
          {segment<CouponDiscountType>(
            [
              { key: 'amount', label: 'ลดเป็นบาท' },
              { key: 'percent', label: 'ลดเป็น %' },
            ],
            form.type,
            (v) => set('type', v)
          )}

          <Text className={labelClass}>{form.type === 'amount' ? 'ส่วนลด (฿)' : 'ส่วนลด (% 0.01-100)'}</Text>
          <TextInput
            value={form.value}
            onChangeText={(t) => set('value', t)}
            keyboardType="decimal-pad"
            placeholderTextColor="#94a3b8"
            className={inputClass}
          />

          {form.type === 'percent' && (
            <>
              <Text className={labelClass}>ลดสูงสุดไม่เกิน (฿, เว้นว่าง = ไม่จำกัด)</Text>
              <TextInput
                value={form.maxDiscount}
                onChangeText={(t) => set('maxDiscount', t)}
                keyboardType="decimal-pad"
                placeholderTextColor="#94a3b8"
                className={inputClass}
              />
            </>
          )}

          <Text className={labelClass}>ยอดสั่งซื้อขั้นต่ำ (฿, 0 = ไม่กำหนด)</Text>
          <TextInput
            value={form.minOrder}
            onChangeText={(t) => set('minOrder', t)}
            keyboardType="decimal-pad"
            className={inputClass}
          />

          <Text className={labelClass}>อายุคูปอง (วัน, 1-{MAX_DAYS})</Text>
          <TextInput
            value={form.days}
            onChangeText={(t) => set('days', t)}
            keyboardType="number-pad"
            className={inputClass}
          />

          <Text className={labelClass}>จำนวนครั้งที่ใช้ได้ทั้งหมด (เว้นว่าง = ไม่จำกัด)</Text>
          <TextInput
            value={form.maxUses}
            onChangeText={(t) => set('maxUses', t)}
            keyboardType="number-pad"
            className={inputClass}
          />

          <Text className={labelClass}>จำนวนครั้งต่อผู้ใช้ 1 คน (1-10)</Text>
          <TextInput
            value={form.perUser}
            onChangeText={(t) => set('perUser', t)}
            keyboardType="number-pad"
            className={inputClass}
          />

          <Text className={labelClass}>คูปองส่วนตัว: ชื่อผู้ใช้ (ไม่บังคับ — เว้นว่าง = โค้ดสาธารณะ)</Text>
          <TextInput
            value={form.owner}
            onChangeText={(t) => set('owner', t)}
            autoCapitalize="none"
            placeholder="username ของผู้ใช้"
            placeholderTextColor="#94a3b8"
            className={inputClass}
          />

          <Text className={labelClass}>หมายเหตุภายใน (ไม่บังคับ)</Text>
          <TextInput
            value={form.note}
            onChangeText={(t) => set('note', t)}
            maxLength={200}
            placeholderTextColor="#94a3b8"
            className={inputClass}
          />

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={isSaving}
            accessibilityRole="button"
            className={`mt-6 py-3.5 rounded-xl items-center ${isSaving ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
          >
            {isSaving ? <ActivityIndicator color="white" /> : (
              <Text className="font-ibm-bold text-sm text-white">บันทึกคูปอง</Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      <Modal visible={shopModal} animationType="slide" transparent onRequestClose={() => setShopModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-8" style={{ maxHeight: '80%' }}>
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-base text-slate-800">เลือกร้านค้า</Text>
              <TouchableOpacity onPress={() => setShopModal(false)} accessibilityRole="button" accessibilityLabel="ปิด">
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <TextInput
              value={shopSearch}
              onChangeText={setShopSearch}
              placeholder="ค้นหาชื่อร้าน หรือรหัสร้าน"
              placeholderTextColor="#94a3b8"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-ibm text-sm text-slate-800 mb-3"
            />
            {shopsLoading ? (
              <ActivityIndicator size="small" color="#5b8c4d" style={{ marginVertical: 16 }} />
            ) : (
              <ScrollView className="border border-slate-100 rounded-xl">
                {filteredShops.length === 0 ? (
                  <Text className="font-ibm text-xs text-slate-400 p-4 text-center">ไม่พบร้านค้าที่อนุมัติแล้ว</Text>
                ) : (
                  filteredShops.map((s) => (
                    <TouchableOpacity
                      key={s.id}
                      onPress={() => {
                        set('shop', s);
                        setShopModal(false);
                      }}
                      accessibilityRole="button"
                      className="flex-row items-center justify-between px-3 py-3 border-b border-slate-100"
                    >
                      <Text className="font-ibm-bold text-xs text-slate-700 flex-1" numberOfLines={1}>{s.shop_name}</Text>
                      <Text className="font-ibm text-[10px] text-slate-400 ml-2">#{s.id}</Text>
                    </TouchableOpacity>
                  ))
                )}
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
