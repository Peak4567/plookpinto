import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';

const API_BASE_URL = 'http://10.0.2.2:8001/api';

interface Promo {
  id: number;
  code: string;
  title: string;
  discount_type: 'percent' | 'fixed';
  discount_value: string;
  min_order_amount: string;
  is_active: boolean;
}

export default function AdminPromotionsScreen() {
  const router = useRouter();
  const [promos, setPromos] = useState<Promo[]>([]);
  const [isFetching, setIsFetching] = useState(true);

  const [modalVisible, setModalVisible] = useState(false);
  const [editTarget, setEditTarget] = useState<Promo | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formCode, setFormCode] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formType, setFormType] = useState<'percent' | 'fixed'>('percent');
  const [formValue, setFormValue] = useState('');
  const [formMinOrder, setFormMinOrder] = useState('');

  const fetchPromos = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/promo-codes`);
      setPromos(res.ok ? await res.json() : []);
    } catch {
      setPromos([]);
    } finally {
      setIsFetching(false);
    }
  };

  useEffect(() => {
    fetchPromos();
  }, []);

  const openAdd = () => {
    setEditTarget(null);
    setFormCode('');
    setFormTitle('');
    setFormType('percent');
    setFormValue('');
    setFormMinOrder('');
    setModalVisible(true);
  };

  const openEdit = (promo: Promo) => {
    setEditTarget(promo);
    setFormCode(promo.code);
    setFormTitle(promo.title);
    setFormType(promo.discount_type);
    setFormValue(String(Number(promo.discount_value)));
    setFormMinOrder(String(Number(promo.min_order_amount)));
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (!formTitle.trim() || !formValue.trim() || (!editTarget && !formCode.trim())) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกข้อมูลให้ครบถ้วน');
      return;
    }

    setIsSaving(true);
    try {
      const body = {
        code: formCode.trim(),
        title: formTitle.trim(),
        discount_type: formType,
        discount_value: Number(formValue),
        min_order_amount: Number(formMinOrder) || 0,
      };

      const res = editTarget
        ? await fetch(`${API_BASE_URL}/admin/promo-codes/${editTarget.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
        : await fetch(`${API_BASE_URL}/admin/promo-codes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });

      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'บันทึกโปรโมชั่นไม่สำเร็จ');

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
    try {
      await fetch(`${API_BASE_URL}/admin/promo-codes/${promo.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !promo.is_active }),
      });
      setPromos((prev) => prev.map((p) => (p.id === promo.id ? { ...p, is_active: !p.is_active } : p)));
    } catch {
      Alert.alert('ผิดพลาด', 'ไม่สามารถอัปเดตสถานะได้');
    }
  };

  const handleDelete = (promo: Promo) => {
    Alert.alert('ลบโปรโมชั่น', `ต้องการลบโค้ด "${promo.code}" ใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบ',
        style: 'destructive',
        onPress: async () => {
          try {
            await fetch(`${API_BASE_URL}/admin/promo-codes/${promo.id}`, { method: 'DELETE' });
            setPromos((prev) => prev.filter((p) => p.id !== promo.id));
          } catch {
            Alert.alert('ผิดพลาด', 'ไม่สามารถลบได้');
          }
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
