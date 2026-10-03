import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '../../../../lib/supabase';
import { parseMoney } from '../../../../lib/validate';

interface Promo {
  id: number;
  code: string;
  title: string;
  discount_type: 'percent' | 'fixed';
  discount_value: string;
  min_order_amount: string;
  is_active: boolean;
  expires_at: string | null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Formats an ISO timestamp as "YYYY-MM-DD" using local date parts (avoids UTC day-shift). */
function formatLocalDate(iso: string): string {
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parses a "YYYY-MM-DD" string into an ISO timestamp for the end of that day (local time). */
function parseExpiryDate(input: string): { ok: true; iso: string | null } | { ok: false } {
  const s = input.trim();
  if (s === '') return { ok: true, iso: null };
  if (!DATE_RE.test(s)) return { ok: false };

  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(y, m - 1, d, 23, 59, 59, 999);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    return { ok: false };
  }
  return { ok: true, iso: date.toISOString() };
}

export default function AdminPromotionsScreen() {
  const router = useRouter();
  const [promos, setPromos] = useState<Promo[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [modalVisible, setModalVisible] = useState(false);
  const [editTarget, setEditTarget] = useState<Promo | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formCode, setFormCode] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formType, setFormType] = useState<'percent' | 'fixed'>('percent');
  const [formValue, setFormValue] = useState('');
  const [formMinOrder, setFormMinOrder] = useState('');
  const [formExpiry, setFormExpiry] = useState('');

  const fetchPromos = useCallback(async () => {
    setIsFetching(true);
    setLoadError(false);
    try {
      const { data, error } = await supabase.from('promo_codes').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      setPromos((data as unknown as Promo[]) ?? []);
    } catch {
      setPromos([]);
      setLoadError(true);
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchPromos();
  }, [fetchPromos]);

  const openAdd = () => {
    setEditTarget(null);
    setFormCode('');
    setFormTitle('');
    setFormType('percent');
    setFormValue('');
    setFormMinOrder('');
    setFormExpiry('');
    setModalVisible(true);
  };

  const openEdit = (promo: Promo) => {
    setEditTarget(promo);
    setFormCode(promo.code);
    setFormTitle(promo.title);
    setFormType(promo.discount_type);
    setFormValue(String(Number(promo.discount_value)));
    setFormMinOrder(String(Number(promo.min_order_amount)));
    setFormExpiry(promo.expires_at ? formatLocalDate(promo.expires_at) : '');
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (isSaving) return;

    const code = formCode.trim().toUpperCase();
    if (!editTarget && !code) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกโค้ดโปรโมชั่น');
      return;
    }
    if (!editTarget && /\s/.test(code)) {
      Alert.alert('ข้อผิดพลาด', 'โค้ดโปรโมชั่นต้องไม่มีช่องว่าง');
      return;
    }
    if (!formTitle.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกชื่อโปรโมชั่น');
      return;
    }

    const value = parseMoney(formValue, { max: formType === 'percent' ? 100 : undefined });
    if (value === null) {
      Alert.alert('ข้อผิดพลาด', formType === 'percent' ? 'มูลค่าส่วนลดต้องมากกว่า 0 และไม่เกิน 100%' : 'กรุณากรอกมูลค่าส่วนลดให้ถูกต้อง');
      return;
    }

    const minOrder = parseMoney(formMinOrder, { allowZero: true });
    if (minOrder === null) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกยอดสั่งซื้อขั้นต่ำให้ถูกต้อง');
      return;
    }

    if (formType === 'fixed' && minOrder > 0 && value > minOrder) {
      Alert.alert('ข้อผิดพลาด', 'ส่วนลดแบบจำนวนเงินต้องไม่มากกว่ายอดสั่งซื้อขั้นต่ำ');
      return;
    }

    const expiryResult = parseExpiryDate(formExpiry);
    if (!expiryResult.ok) {
      Alert.alert('ข้อผิดพลาด', 'รูปแบบวันหมดอายุไม่ถูกต้อง กรุณากรอกเป็น YYYY-MM-DD');
      return;
    }

    setIsSaving(true);
    try {
      const body = {
        code,
        title: formTitle.trim(),
        discount_type: formType,
        discount_value: value,
        min_order_amount: minOrder,
        expires_at: expiryResult.iso,
      };

      if (editTarget) {
        // The code is not editable; leave the stored value untouched (it may predate uppercasing).
        const { code: _code, ...updateBody } = body;
        const { data, error } = await supabase
          .from('promo_codes')
          .update(updateBody)
          .eq('id', editTarget.id)
          .select('id');
        if (error) throw new Error(error.code === '23505' ? 'มีโค้ดนี้ในระบบแล้ว' : 'บันทึกโปรโมชั่นไม่สำเร็จ');
        if (!data || data.length === 0) throw new Error('บันทึกไม่สำเร็จ — อาจไม่มีสิทธิ์หรือข้อมูลถูกลบไปแล้ว');
      } else {
        const { error } = await supabase.from('promo_codes').insert({ ...body, is_active: true });
        if (error) throw new Error(error.code === '23505' ? 'มีโค้ดนี้ในระบบแล้ว' : 'บันทึกโปรโมชั่นไม่สำเร็จ');
      }

      setModalVisible(false);
      await fetchPromos();
      Alert.alert('สำเร็จ', editTarget ? 'แก้ไขโปรโมชั่นสำเร็จ' : 'สร้างโปรโมชั่นสำเร็จ');
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถบันทึกได้');
    } finally {
      setIsSaving(false);
    }
  };

  const toggleActive = async (promo: Promo) => {
    const { data, error } = await supabase
      .from('promo_codes')
      .update({ is_active: !promo.is_active })
      .eq('id', promo.id)
      .select('id');
    if (error || !data || data.length === 0) {
      Alert.alert('ผิดพลาด', 'ไม่สามารถอัปเดตสถานะได้');
      return;
    }
    setPromos((prev) => prev.map((p) => (p.id === promo.id ? { ...p, is_active: !p.is_active } : p)));
  };

  const handleDelete = (promo: Promo) => {
    Alert.alert('ลบโปรโมชั่น', `ต้องการลบโค้ด "${promo.code}" ใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบ',
        style: 'destructive',
        onPress: async () => {
          const { data, error } = await supabase.from('promo_codes').delete().eq('id', promo.id).select('id');
          if (error || !data || data.length === 0) {
            Alert.alert('ผิดพลาด', 'ไม่สามารถลบได้');
            return;
          }
          setPromos((prev) => prev.filter((p) => p.id !== promo.id));
        },
      },
    ]);
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center">
        <ActivityIndicator size="large" color="#5b8c4d" />
      </View>
    );
  }

  if (loadError) {
    return (
      <View className="flex-1 bg-[#f8fafc] items-center justify-center px-8">
        <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
        <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดโปรโมชั่นไม่สำเร็จ</Text>
        <TouchableOpacity onPress={fetchPromos} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
          <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
        </TouchableOpacity>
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
          <FontAwesome name="gift" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">จัดการโปรโมชั่น</Text>
        </View>
        <TouchableOpacity onPress={openAdd} className="flex-row items-center bg-[#6b9649] rounded-xl px-2.5 py-1.5">
          <FontAwesome name="plus" size={12} color="white" />
          <Text className="font-ibm-bold text-xs text-white ml-1">เพิ่ม</Text>
        </TouchableOpacity>
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {promos.length === 0 ? (
          <View className="items-center justify-center py-24">
            <FontAwesome name="gift" size={28} color="#94a3b8" />
            <Text className="font-ibm-bold text-base text-slate-600 mt-4">ยังไม่มีโปรโมชั่น</Text>
            <Text className="font-ibm text-xs text-slate-400 mt-1">แตะ &quot;เพิ่ม&quot; เพื่อสร้างโค้ดส่วนลดใหม่</Text>
          </View>
        ) : (
          promos.map((promo) => (
            <View key={promo.id} className="bg-white rounded-xl border border-slate-200 mb-3 overflow-hidden" style={{ opacity: promo.is_active ? 1 : 0.55 }}>
              <View className="p-3.5 flex-row items-center">
                <View className="mr-3">
                  <FontAwesome name="gift" size={22} color="#d97706" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text className="font-ibm-bold text-sm text-slate-800" numberOfLines={1}>{promo.title}</Text>
                  <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">
                    {promo.code} · {promo.discount_type === 'percent' ? `${Number(promo.discount_value)}%` : `฿${Number(promo.discount_value)}`}
                    {promo.expires_at ? ` · หมดอายุ ${formatLocalDate(promo.expires_at)}` : ''}
                  </Text>
                </View>
                <Switch value={promo.is_active} onValueChange={() => toggleActive(promo)} trackColor={{ true: '#5b8c4d' }} />
              </View>
              <View className="flex-row border-t border-slate-100">
                <TouchableOpacity onPress={() => openEdit(promo)} className="flex-1 flex-row items-center justify-center py-2.5">
                  <FontAwesome name="pencil" size={12} color="#3b82f6" />
                  <Text className="font-ibm-bold text-[11px] text-blue-600 ml-1.5">แก้ไข</Text>
                </TouchableOpacity>
                <View className="w-px bg-slate-100" />
                <TouchableOpacity onPress={() => handleDelete(promo)} className="flex-1 flex-row items-center justify-center py-2.5">
                  <FontAwesome name="trash" size={12} color="#ef4444" />
                  <Text className="font-ibm-bold text-[11px] text-red-500 ml-1.5">ลบ</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      <Modal visible={modalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">{editTarget ? 'แก้ไขโปรโมชั่น' : 'สร้างโปรโมชั่นใหม่'}</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">โค้ดโปรโมชั่น</Text>
              <TextInput
                value={formCode}
                onChangeText={setFormCode}
                placeholder="เช่น ORGANIC15"
                placeholderTextColor="#94a3b8"
                autoCapitalize="characters"
                editable={!editTarget}
                className={`border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4 ${editTarget ? 'bg-slate-100' : 'bg-slate-50'}`}
              />

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ชื่อโปรโมชั่น</Text>
              <TextInput
                value={formTitle}
                onChangeText={setFormTitle}
                placeholder="เช่น ลด 15% ผักออร์แกนิกทั้งร้าน"
                placeholderTextColor="#94a3b8"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
              />

              <Text className="font-ibm-bold text-xs text-slate-600 mb-2">ประเภทส่วนลด</Text>
              <View className="flex-row mb-4" style={{ gap: 10 }}>
                <TouchableOpacity
                  onPress={() => setFormType('percent')}
                  className={`flex-1 py-3 rounded-xl border items-center ${formType === 'percent' ? 'bg-emerald-50 border-emerald-400' : 'border-slate-200'}`}
                >
                  <Text className={`font-ibm-bold text-xs ${formType === 'percent' ? 'text-emerald-600' : 'text-slate-500'}`}>เปอร์เซ็นต์ (%)</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setFormType('fixed')}
                  className={`flex-1 py-3 rounded-xl border items-center ${formType === 'fixed' ? 'bg-emerald-50 border-emerald-400' : 'border-slate-200'}`}
                >
                  <Text className={`font-ibm-bold text-xs ${formType === 'fixed' ? 'text-emerald-600' : 'text-slate-500'}`}>จำนวนเงิน (฿)</Text>
                </TouchableOpacity>
              </View>

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">มูลค่าส่วนลด</Text>
              <TextInput
                value={formValue}
                onChangeText={setFormValue}
                placeholder="0"
                placeholderTextColor="#94a3b8"
                keyboardType="decimal-pad"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
              />

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ยอดสั่งซื้อขั้นต่ำ (บาท)</Text>
              <TextInput
                value={formMinOrder}
                onChangeText={setFormMinOrder}
                placeholder="0"
                placeholderTextColor="#94a3b8"
                keyboardType="decimal-pad"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
              />

              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">วันหมดอายุ (YYYY-MM-DD, เว้นว่างได้)</Text>
              <TextInput
                value={formExpiry}
                onChangeText={setFormExpiry}
                placeholder="เช่น 2026-12-31"
                placeholderTextColor="#94a3b8"
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-6"
              />

              <TouchableOpacity
                onPress={handleSave}
                disabled={isSaving}
                className={`py-4 rounded-xl items-center ${isSaving ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
              >
                {isSaving ? <ActivityIndicator color="white" /> : (
                  <Text className="font-ibm-bold text-sm text-white">{editTarget ? 'บันทึกการแก้ไข' : 'สร้างโปรโมชั่น'}</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
