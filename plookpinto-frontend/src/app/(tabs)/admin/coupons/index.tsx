import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  COUPON_STATUS_COLOR,
  COUPON_STATUS_LABEL,
  adminListCoupons,
  adminSetCouponEnabled,
  adminVoidCoupon,
  describeCouponDiscount,
  type Coupon,
  type CouponFunder,
  type CouponStatus,
} from '../../../../lib/api/coupons';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase } from '../../../../lib/supabase';

const PAGE_SIZE = 50;

type FunderFilter = 'all' | CouponFunder;
type StatusFilter = 'all' | CouponStatus;

const FUNDER_TABS: { key: FunderFilter; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'school', label: 'โรงเรียน/ผู้สนับสนุน' },
  { key: 'shop', label: 'ร้านค้า' },
];

const STATUS_TABS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'ทุกสถานะ' },
  { key: 'active', label: COUPON_STATUS_LABEL.active },
  { key: 'inactive', label: COUPON_STATUS_LABEL.inactive },
  { key: 'exhausted', label: COUPON_STATUS_LABEL.exhausted },
  { key: 'expired', label: COUPON_STATUS_LABEL.expired },
  { key: 'voided', label: COUPON_STATUS_LABEL.voided },
];

interface ApprovedProduct {
  id: number;
  name: string;
  added_by: string | null;
}

const baht = (n: number | string) => `฿${Number(n).toLocaleString('th-TH')}`;

/** Human label of who the coupon is for (school coupons never show a seller name). */
function fundingLabel(c: Coupon): string {
  if (c.funder === 'shop') return `ร้าน: ${c.shop_name ?? `#${c.shop_id}`}`;
  return `ผู้สนับสนุน: ${c.sponsor_name ?? 'โรงเรียน (ไม่ระบุ)'}`;
}

function scopeLabel(c: Coupon): string {
  if (c.funder === 'shop') return 'ใช้ได้เฉพาะสินค้าของร้าน';
  if (c.scope === null) return 'ยังไม่เปิดใช้ (ซ่อนอยู่)';
  if (c.scope === 'all_shops') return 'ใช้ได้ทุกร้าน';
  return `ใช้ได้เฉพาะ ${c.product_ids.length} รายการสินค้า`;
}

export default function AdminCouponsScreen() {
  const router = useRouter();
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isMoreLoading, setIsMoreLoading] = useState(false);
  const [funder, setFunder] = useState<FunderFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // scope modal (enable school coupon / change its scope)
  const [scopeTarget, setScopeTarget] = useState<Coupon | null>(null);
  const [scopeMode, setScopeMode] = useState<'all_shops' | 'products'>('all_shops');
  const [products, setProducts] = useState<ApprovedProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [isSavingScope, setIsSavingScope] = useState(false);

  // void modal
  const [voidTarget, setVoidTarget] = useState<Coupon | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);

  const fetchPage = useCallback(
    async (offset: number) => {
      return adminListCoupons({
        funder: funder === 'all' ? null : funder,
        status: status === 'all' ? null : status,
        search: search.trim() || null,
        limit: PAGE_SIZE,
        offset,
      });
    },
    [funder, status, search]
  );

  const reload = useCallback(async () => {
    try {
      const res = await fetchPage(0);
      setCoupons(res.coupons);
      setTotal(res.total);
    } catch (err) {
      setCoupons([]);
      setTotal(0);
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [fetchPage]);

  useFocusEffect(
    useCallback(() => {
      setIsLoading(true);
      reload();
    }, [reload])
  );

  const loadMore = async () => {
    if (isMoreLoading || coupons.length >= total) return;
    setIsMoreLoading(true);
    try {
      const res = await fetchPage(coupons.length);
      setCoupons((prev) => [...prev, ...res.coupons]);
      setTotal(res.total);
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      setIsMoreLoading(false);
    }
  };

  /** Replaces one row with the server's returned coupon (keeps list order and counts). */
  const replaceRow = (updated: Coupon) => {
    setCoupons((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  // Ref guards (state updates are async): one coupon mutation at a time, so a double tap cannot repeat it.
  const couponActionLockRef = useRef(false);

  const toggleShopCoupon = async (c: Coupon, next: boolean) => {
    if (couponActionLockRef.current) return;
    couponActionLockRef.current = true;
    setBusyId(c.id);
    try {
      replaceRow(await adminSetCouponEnabled(c.id, next));
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      couponActionLockRef.current = false;
      setBusyId(null);
    }
  };

  const disableSchoolCoupon = (c: Coupon) => {
    Alert.alert('ซ่อนคูปอง', `ซ่อนคูปอง ${c.code} จากผู้ใช้ทั้งหมด?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ซ่อน',
        style: 'destructive',
        onPress: async () => {
          if (couponActionLockRef.current) return;
          couponActionLockRef.current = true;
          setBusyId(c.id);
          try {
            replaceRow(await adminSetCouponEnabled(c.id, false));
          } catch (err) {
            Alert.alert('ผิดพลาด', toThaiMessage(err));
          } finally {
            couponActionLockRef.current = false;
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const loadProducts = async () => {
    setProductsLoading(true);
    try {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, added_by')
        .eq('status', 'อนุมัติ')
        .order('name', { ascending: true })
        .limit(500);
      if (error) throw error;
      setProducts(Array.isArray(data) ? (data as unknown as ApprovedProduct[]) : []);
    } catch (err) {
      setProducts([]);
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      setProductsLoading(false);
    }
  };

  const openScopeModal = (c: Coupon) => {
    setScopeTarget(c);
    const mode = c.scope === 'products' ? 'products' : 'all_shops';
    setScopeMode(mode);
    setSelectedIds(c.product_ids ?? []);
    setProductSearch('');
    if (products.length === 0) loadProducts();
  };

  const toggleSelectedId = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const saveScope = async () => {
    if (!scopeTarget || couponActionLockRef.current) return;
    if (scopeMode === 'products' && selectedIds.length === 0) {
      Alert.alert('ยังไม่ได้เลือกสินค้า', 'กรุณาเลือกสินค้าที่คูปองใช้ได้อย่างน้อย 1 รายการ');
      return;
    }
    couponActionLockRef.current = true;
    setIsSavingScope(true);
    try {
      const updated = await adminSetCouponEnabled(
        scopeTarget.id,
        true,
        scopeMode,
        scopeMode === 'products' ? selectedIds : null
      );
      replaceRow(updated);
      setScopeTarget(null);
    } catch (err) {
      Alert.alert('เปิดใช้คูปองไม่สำเร็จ', toThaiMessage(err));
    } finally {
      couponActionLockRef.current = false;
      setIsSavingScope(false);
    }
  };

  const submitVoid = async () => {
    if (!voidTarget || couponActionLockRef.current) return;
    const reason = voidReason.trim();
    if (reason.length < 3) {
      Alert.alert('กรุณาระบุเหตุผล', 'เหตุผลการยกเลิกต้องมีอย่างน้อย 3 ตัวอักษร');
      return;
    }
    couponActionLockRef.current = true;
    setIsVoiding(true);
    try {
      replaceRow(await adminVoidCoupon(voidTarget.id, reason));
      setVoidTarget(null);
      setVoidReason('');
    } catch (err) {
      Alert.alert('ยกเลิกคูปองไม่สำเร็จ', toThaiMessage(err));
    } finally {
      couponActionLockRef.current = false;
      setIsVoiding(false);
    }
  };

  const visibleProducts = products.filter((p) => {
    const q = productSearch.trim().toLowerCase();
    return q === '' || p.name.toLowerCase().includes(q) || String(p.id) === q;
  });

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center" accessibilityRole="button">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="ticket" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">คูปองส่วนลด</Text>
        </View>
        <TouchableOpacity
          onPress={() => router.push('/admin/coupons/create' as any)}
          accessibilityRole="button"
          className="flex-row items-center bg-[#5b8c4d] rounded-full px-3 py-1.5"
        >
          <FontAwesome name="plus" size={11} color="#ffffff" />
          <Text className="font-ibm-bold text-[11px] text-white ml-1.5">สร้าง</Text>
        </TouchableOpacity>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <View className="bg-white rounded-xl border border-slate-200 p-3 mb-3">
            <Text className="font-ibm text-[11px] text-slate-500 leading-5">
              คูปองโรงเรียน/ผู้สนับสนุนเริ่มต้นที่ปิดและซ่อนอยู่ ต้องเปิดใช้และเลือกขอบเขต (ทุกร้าน หรือเฉพาะสินค้าที่เลือก) ก่อนผู้ใช้จึงจะเห็นและใช้ได้
            </Text>
            <TouchableOpacity
              onPress={() => router.push('/admin/promotions' as any)}
              accessibilityRole="link"
              className="flex-row items-center mt-2"
            >
              <FontAwesome name="gift" size={11} color="#d97706" />
              <Text className="font-ibm-bold text-[11px] text-amber-600 ml-1.5">โค้ดส่วนลดเดิม (promo_codes) →</Text>
            </TouchableOpacity>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 8 }}>
            {FUNDER_TABS.map((t) => (
              <TouchableOpacity
                key={t.key}
                onPress={() => {
                  setFunder(t.key);
                  setIsLoading(true);
                }}
                style={{ marginRight: 8 }}
                className={`px-4 py-2 rounded-full border ${funder === t.key ? 'bg-amber-400 border-amber-400' : 'bg-white border-slate-200'}`}
              >
                <Text className={`font-ibm-bold text-xs ${funder === t.key ? 'text-slate-900' : 'text-slate-500'}`}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 8 }}>
            {STATUS_TABS.map((t) => (
              <TouchableOpacity
                key={t.key}
                onPress={() => {
                  setStatus(t.key);
                  setIsLoading(true);
                }}
                style={{ marginRight: 8 }}
                className={`px-3 py-1.5 rounded-full border ${status === t.key ? 'bg-slate-700 border-slate-700' : 'bg-white border-slate-200'}`}
              >
                <Text className={`font-ibm-bold text-[11px] ${status === t.key ? 'text-white' : 'text-slate-500'}`}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View className="flex-row items-center bg-white rounded-xl border border-slate-200 px-3 mb-3">
            <FontAwesome name="search" size={13} color="#94a3b8" />
            <TextInput
              value={searchInput}
              onChangeText={setSearchInput}
              onSubmitEditing={() => {
                setSearch(searchInput);
                setIsLoading(true);
              }}
              returnKeyType="search"
              placeholder="ค้นหารหัสคูปอง หรือชื่อผู้สนับสนุน"
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
              className="flex-1 ml-2 py-2.5 font-ibm text-sm text-slate-800"
            />
          </View>

          <Text className="font-ibm text-[11px] text-slate-400 mb-2">แสดง {coupons.length} จาก {total} รายการ</Text>

          {coupons.length === 0 ? (
            <View className="bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="ticket" size={26} color="#94a3b8" />
              <Text className="font-ibm-bold text-sm text-slate-500 mt-3">ไม่มีคูปองในหมวดนี้</Text>
            </View>
          ) : (
            coupons.map((c) => {
              const st = COUPON_STATUS_COLOR[c.status] ?? COUPON_STATUS_COLOR.inactive;
              const isVoided = c.status === 'voided';
              const isBusy = busyId === c.id;
              return (
                <View key={c.id} className="bg-white rounded-xl border border-slate-200 p-3.5 mb-3">
                  <View className="flex-row items-center justify-between mb-1.5">
                    <Text className="font-ibm-bold text-sm text-slate-800">{c.code}</Text>
                    <View style={{ backgroundColor: st.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                      <Text className="font-ibm-bold" style={{ color: st.color, fontSize: 10 }}>
                        {COUPON_STATUS_LABEL[c.status] ?? c.status}
                      </Text>
                    </View>
                  </View>
                  <Text className="font-ibm text-xs text-slate-500">{fundingLabel(c)}</Text>
                  <Text className="font-ibm text-xs text-slate-500 mt-0.5">
                    {describeCouponDiscount(c)}
                    {c.min_order_amount > 0 ? ` · ขั้นต่ำ ${baht(c.min_order_amount)}` : ''}
                  </Text>
                  <Text className="font-ibm text-xs text-slate-500 mt-0.5">ขอบเขต: {scopeLabel(c)}</Text>
                  {c.funder === 'school' && c.budget_amount != null && (
                    <Text className="font-ibm text-xs text-slate-500 mt-0.5">
                      งบ {baht(c.budget_used)} / {baht(c.budget_amount)} (เหลือ {baht(c.budget_remaining ?? 0)})
                    </Text>
                  )}
                  <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">
                    ใช้แล้ว {c.uses_count}/{c.max_uses_total ?? '∞'} ครั้ง · ต่อคน {c.max_uses_per_user} ครั้ง · หมดเขต{' '}
                    {new Date(c.expires_at).toLocaleDateString('th-TH')}
                    {c.owner_user_id != null ? ' · คูปองส่วนตัว' : ''}
                  </Text>
                  {isVoided && c.void_reason && (
                    <Text className="font-ibm text-[11px] text-red-500 mt-1.5">เหตุผลที่ยกเลิก: {c.void_reason}</Text>
                  )}

                  {!isVoided && (
                    <View className="mt-3 pt-3 border-t border-slate-100">
                      {c.funder === 'shop' ? (
                        <View className="flex-row items-center justify-between">
                          <Text className="font-ibm-bold text-xs text-slate-600">{c.is_active ? 'เปิดใช้งาน' : 'ปิดอยู่'}</Text>
                          {isBusy ? (
                            <ActivityIndicator size="small" color="#5b8c4d" />
                          ) : (
                            <Switch
                              value={c.is_active}
                              onValueChange={(next) => toggleShopCoupon(c, next)}
                              trackColor={{ false: '#e2e8f0', true: '#a7c99a' }}
                              thumbColor={c.is_active ? '#5b8c4d' : '#f8fafc'}
                              accessibilityLabel={`เปิดใช้งานคูปอง ${c.code}`}
                            />
                          )}
                        </View>
                      ) : (
                        <View className="flex-row" style={{ gap: 8 }}>
                          {isBusy ? (
                            <ActivityIndicator size="small" color="#5b8c4d" />
                          ) : c.is_active ? (
                            <>
                              <TouchableOpacity
                                onPress={() => openScopeModal(c)}
                                className="flex-1 flex-row items-center justify-center bg-emerald-50 border border-emerald-100 py-2.5 rounded-xl"
                              >
                                <FontAwesome name="pencil" size={11} color="#059669" />
                                <Text className="font-ibm-bold text-xs text-emerald-600 ml-1.5">แก้ขอบเขต</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => disableSchoolCoupon(c)}
                                className="flex-1 flex-row items-center justify-center bg-slate-50 border border-slate-200 py-2.5 rounded-xl"
                              >
                                <FontAwesome name="eye-slash" size={11} color="#475569" />
                                <Text className="font-ibm-bold text-xs text-slate-600 ml-1.5">ซ่อนคูปอง</Text>
                              </TouchableOpacity>
                            </>
                          ) : (
                            <TouchableOpacity
                              onPress={() => openScopeModal(c)}
                              className="flex-1 flex-row items-center justify-center bg-[#5b8c4d] py-2.5 rounded-xl"
                            >
                              <FontAwesome name="eye" size={11} color="#ffffff" />
                              <Text className="font-ibm-bold text-xs text-white ml-1.5">เปิดใช้และเลือกขอบเขต</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      )}

                      <TouchableOpacity
                        onPress={() => {
                          setVoidReason('');
                          setVoidTarget(c);
                        }}
                        disabled={isBusy}
                        className="flex-row items-center justify-center mt-2.5 py-2 rounded-xl border border-red-100 bg-red-50"
                      >
                        <FontAwesome name="ban" size={11} color="#dc2626" />
                        <Text className="font-ibm-bold text-xs text-red-600 ml-1.5">ยกเลิกคูปอง</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })
          )}

          {coupons.length < total && (
            <TouchableOpacity
              onPress={loadMore}
              disabled={isMoreLoading}
              className="items-center py-3 rounded-xl bg-white border border-slate-200"
            >
              {isMoreLoading ? <ActivityIndicator size="small" color="#5b8c4d" /> : (
                <Text className="font-ibm-bold text-xs text-[#5b8c4d]">โหลดเพิ่มเติม</Text>
              )}
            </TouchableOpacity>
          )}
        </ScrollView>
      )}

      {/* Scope modal: enable a school coupon (all shops or selected products) */}
      <Modal visible={!!scopeTarget} animationType="slide" transparent onRequestClose={() => setScopeTarget(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-8" style={{ maxHeight: '85%' }}>
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-base text-slate-800">เปิดใช้คูปอง {scopeTarget?.code}</Text>
              <TouchableOpacity onPress={() => setScopeTarget(null)} accessibilityRole="button" accessibilityLabel="ปิด">
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <Text className="font-ibm text-xs text-slate-500 mb-3">
              เมื่อเปิดใช้ ผู้ใช้ที่เข้าเงื่อนไขจะเห็นและใช้คูปองนี้ได้ งบรวมของคูปองจะถูกใช้จนหมด
            </Text>

            <View className="flex-row" style={{ gap: 8 }}>
              {(
                [
                  { key: 'all_shops', label: 'ทุกร้านค้า' },
                  { key: 'products', label: 'เฉพาะสินค้าที่เลือก' },
                ] as const
              ).map((m) => (
                <TouchableOpacity
                  key={m.key}
                  onPress={() => setScopeMode(m.key)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: scopeMode === m.key }}
                  className={`flex-1 py-2.5 rounded-xl border items-center ${scopeMode === m.key ? 'bg-[#e2edd9] border-[#5b8c4d]' : 'bg-white border-slate-200'}`}
                >
                  <Text className={`font-ibm-bold text-xs ${scopeMode === m.key ? 'text-[#5b8c4d]' : 'text-slate-500'}`}>{m.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {scopeMode === 'products' && (
              <>
                <View className="flex-row items-center bg-slate-50 border border-slate-200 rounded-xl px-3 mt-3">
                  <FontAwesome name="search" size={12} color="#94a3b8" />
                  <TextInput
                    value={productSearch}
                    onChangeText={setProductSearch}
                    placeholder="ค้นหาสินค้า (ชื่อ หรือรหัส)"
                    placeholderTextColor="#94a3b8"
                    className="flex-1 ml-2 py-2.5 font-ibm text-sm text-slate-800"
                  />
                </View>
                <Text className="font-ibm-bold text-[11px] text-slate-500 mt-2 mb-1">เลือกแล้ว {selectedIds.length} รายการ</Text>
                {productsLoading ? (
                  <ActivityIndicator size="small" color="#5b8c4d" style={{ marginVertical: 16 }} />
                ) : (
                  <ScrollView style={{ maxHeight: 320 }} className="border border-slate-100 rounded-xl">
                    {visibleProducts.length === 0 ? (
                      <Text className="font-ibm text-xs text-slate-400 p-4 text-center">ไม่พบสินค้าที่อนุมัติแล้ว</Text>
                    ) : (
                      visibleProducts.map((p) => {
                        const checked = selectedIds.includes(p.id);
                        return (
                          <TouchableOpacity
                            key={p.id}
                            onPress={() => toggleSelectedId(p.id)}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked }}
                            className="flex-row items-center px-3 py-2.5 border-b border-slate-100"
                          >
                            <FontAwesome name={checked ? 'check-square' : 'square-o'} size={16} color={checked ? '#5b8c4d' : '#cbd5e1'} />
                            <Text className="font-ibm text-xs text-slate-700 ml-2.5 flex-1" numberOfLines={1}>
                              {p.name}
                            </Text>
                            <Text className="font-ibm text-[10px] text-slate-400 ml-2">#{p.id}</Text>
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </ScrollView>
                )}
              </>
            )}

            <TouchableOpacity
              onPress={saveScope}
              disabled={isSavingScope}
              accessibilityRole="button"
              className={`mt-4 py-3.5 rounded-xl items-center ${isSavingScope ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
            >
              {isSavingScope ? <ActivityIndicator color="white" /> : (
                <Text className="font-ibm-bold text-sm text-white">ยืนยันและเปิดใช้คูปอง</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Void modal */}
      <Modal visible={!!voidTarget} animationType="slide" transparent onRequestClose={() => setVoidTarget(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-base text-slate-800">ยกเลิกคูปอง {voidTarget?.code}</Text>
              <TouchableOpacity onPress={() => setVoidTarget(null)} accessibilityRole="button" accessibilityLabel="ปิด">
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <Text className="font-ibm text-xs text-slate-500 mb-3">
              คูปองที่ถูกยกเลิกจะใช้ไม่ได้อีก การจองที่ค้างอยู่จะดำเนินการตามสถานะการชำระเงินของออเดอร์นั้น
            </Text>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">เหตุผล (จำเป็น)</Text>
            <TextInput
              value={voidReason}
              onChangeText={setVoidReason}
              maxLength={200}
              placeholder="เช่น ออกผิดรอบ / หมดงบ"
              placeholderTextColor="#94a3b8"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-5"
            />
            <TouchableOpacity
              onPress={submitVoid}
              disabled={isVoiding}
              accessibilityRole="button"
              className={`py-4 rounded-xl items-center ${isVoiding ? 'bg-slate-300' : 'bg-red-500'}`}
            >
              {isVoiding ? <ActivityIndicator color="white" /> : (
                <Text className="font-ibm-bold text-sm text-white">ยืนยันยกเลิกคูปอง</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
