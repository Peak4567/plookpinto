import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

const API_BASE_URL = 'http://10.0.2.2:8000/api';

interface Category {
  id: string;
  name: string;
  icon: string;
  product_count: number;
  is_active: boolean;
}

type FAIcon =
  | 'leaf' | 'tshirt' | 'mobile' | 'home' | 'cutlery'
  | 'book' | 'heart' | 'car' | 'gamepad' | 'music'
  | 'camera' | 'paw' | 'star' | 'gift' | 'tag';

const ICON_OPTIONS: FAIcon[] = [
  'leaf', 'tshirt', 'mobile', 'home', 'cutlery',
  'book', 'heart', 'car', 'gamepad', 'music',
  'camera', 'paw', 'star', 'gift', 'tag',
];

const MOCK_CATEGORIES: Category[] = [
  { id: '1', name: 'เสื้อผ้าและแฟชั่น', icon: 'tshirt', product_count: 342, is_active: true },
  { id: '2', name: 'อาหารและเครื่องดื่ม', icon: 'cutlery', product_count: 218, is_active: true },
  { id: '3', name: 'อิเล็กทรอนิกส์', icon: 'mobile', product_count: 156, is_active: true },
  { id: '4', name: 'ของใช้ในบ้าน', icon: 'home', product_count: 290, is_active: true },
  { id: '5', name: 'หนังสือและการศึกษา', icon: 'book', product_count: 88, is_active: false },
  { id: '6', name: 'สัตว์เลี้ยง', icon: 'paw', product_count: 64, is_active: true },
];

export default function AdminCategoriesScreen() {
  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [editTarget, setEditTarget] = useState<Category | null>(null);
  const [formName, setFormName] = useState('');
  const [formIcon, setFormIcon] = useState<FAIcon>('tag');

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/categories`);
        setCategories(res.ok ? await res.json() : MOCK_CATEGORIES);
      } catch {
        setCategories(MOCK_CATEGORIES);
      } finally {
        setIsFetching(false);
      }
    })();
  }, []);

  const openAdd = () => { setEditTarget(null); setFormName(''); setFormIcon('tag'); setModalVisible(true); };
  const openEdit = (cat: Category) => { setEditTarget(cat); setFormName(cat.name); setFormIcon(cat.icon as FAIcon); setModalVisible(true); };

  const handleSave = async () => {
    if (!formName.trim()) { Alert.alert('ข้อผิดพลาด', 'กรุณากรอกชื่อหมวดหมู่'); return; }
    setIsLoading(true);
    try {
      if (editTarget) {
        setCategories((prev) => prev.map((c) => (c.id === editTarget.id ? { ...c, name: formName, icon: formIcon } : c)));
      } else {
        const newCat: Category = { id: String(Date.now()), name: formName, icon: formIcon, product_count: 0, is_active: true };
        setCategories((prev) => [...prev, newCat]);
      }
      Alert.alert('สำเร็จ', editTarget ? 'อัปเดตหมวดหมู่เรียบร้อย' : 'เพิ่มหมวดหมู่ใหม่เรียบร้อย');
      setModalVisible(false);
    } finally {
      setIsLoading(false);
    }
  };

  const toggleActive = (cat: Category) => {
    setCategories((prev) => prev.map((c) => (c.id === cat.id ? { ...c, is_active: !c.is_active } : c)));
  };

  const handleDelete = (cat: Category) => {
    Alert.alert('ลบหมวดหมู่', `ลบ "${cat.name}" ออกจากระบบใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      { text: 'ลบออก', style: 'destructive', onPress: () => setCategories((prev) => prev.filter((c) => c.id !== cat.id)) },
    ]);
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f1f5f9] items-center justify-center">
        <ActivityIndicator size="large" color="#fbbf24" />
        <Text className="font-ibm text-xs text-slate-500 mt-3">กำลังโหลดหมวดหมู่...</Text>
      </View>
    );
  }

  const activeCount = categories.filter((c) => c.is_active).length;

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {/* Header */}
      <View className="bg-slate-900 px-4 pt-14 pb-5 flex-row items-center justify-between">
        <TouchableOpacity
          onPress={() => router.back()}
          className="flex-row items-center bg-slate-800 rounded-lg px-2 py-1.5"
        >
          <FontAwesome name="chevron-left" size={14} color="#fbbf24" />
          <Text className="font-ibm-bold text-xs text-slate-300 ml-1.5">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="tags" size={18} color="#fbbf24" />
          <Text className="font-ibm-bold text-base text-white ml-2">จัดการหมวดหมู่</Text>
        </View>
        <TouchableOpacity
          onPress={openAdd}
          className="flex-row items-center bg-amber-500 rounded-lg px-2.5 py-1.5"
        >
          <FontAwesome name="plus" size={12} color="white" />
          <Text className="font-ibm-bold text-xs text-white ml-1">เพิ่ม</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Summary cards */}
        <View className="flex-row mb-5" style={{ gap: 10 }}>
          {[
            { label: 'ทั้งหมด', value: categories.length, color: '#475569' },
            { label: 'เปิดใช้งาน', value: activeCount, color: '#10b981' },
            { label: 'ปิดอยู่', value: categories.length - activeCount, color: '#94a3b8' },
          ].map((item) => (
            <View key={item.label} className="flex-1 bg-white rounded-2xl border border-slate-200 p-3.5 items-center">
              <Text className="font-ibm-bold text-xl" style={{ color: item.color }}>{item.value}</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">{item.label}</Text>
            </View>
          ))}
        </View>

        {/* Category list */}
        {categories.map((cat) => (
          <View
            key={cat.id}
            className="bg-white rounded-2xl border border-slate-200 mb-3 overflow-hidden"
            style={{ opacity: cat.is_active ? 1 : 0.55 }}
          >
            <View className="p-3.5 flex-row items-center">
              {/* Icon */}
              <View
                className="w-11 h-11 rounded-xl items-center justify-center mr-3"
                style={{ backgroundColor: cat.is_active ? '#fef9ee' : '#f1f5f9' }}
              >
                <FontAwesome
                  name={cat.icon as any}
                  size={20}
                  color={cat.is_active ? '#f59e0b' : '#94a3b8'}
                />
              </View>

              {/* Info */}
              <View style={{ flex: 1 }}>
                <Text className="font-ibm-bold text-sm text-slate-800" numberOfLines={1}>{cat.name}</Text>
                <View className="flex-row items-center mt-0.5">
                  <Text className="font-ibm text-[10px] text-slate-400 mr-2">{cat.product_count} สินค้า</Text>
                  <View
                    style={{
                      backgroundColor: cat.is_active ? '#f0fdf4' : '#f1f5f9',
                      borderRadius: 99,
                      paddingHorizontal: 8,
                      paddingVertical: 2,
                      alignSelf: 'flex-start',
                    }}
                  >
                    <Text
                      style={{
                        color: cat.is_active ? '#059669' : '#94a3b8',
                        fontSize: 10,
                        fontFamily: 'IBMPlexSansThai-Bold',
                      }}
                    >
                      {cat.is_active ? 'เปิดใช้งาน' : 'ปิดอยู่'}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Action buttons */}
              <View className="flex-row items-center" style={{ gap: 8 }}>
                <TouchableOpacity
                  onPress={() => toggleActive(cat)}
                  className={`w-8 h-8 rounded-lg items-center justify-center border ${
                    cat.is_active ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-100 border-slate-200'
                  }`}
                >
                  <FontAwesome
                    name={cat.is_active ? 'eye' : 'eye-slash'}
                    size={13}
                    color={cat.is_active ? '#10b981' : '#94a3b8'}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => openEdit(cat)}
                  className="w-8 h-8 rounded-lg items-center justify-center border bg-blue-50 border-blue-200"
                >
                  <FontAwesome name="pencil" size={13} color="#3b82f6" />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleDelete(cat)}
                  className="w-8 h-8 rounded-lg items-center justify-center border bg-red-50 border-red-200"
                >
                  <FontAwesome name="trash" size={13} color="#ef4444" />
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ))}
      </ScrollView>

      {/* Add / Edit Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-3xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">
                {editTarget ? 'แก้ไขหมวดหมู่' : 'เพิ่มหมวดหมู่ใหม่'}
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>

            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ชื่อหมวดหมู่</Text>
            <TextInput
              value={formName}
              onChangeText={setFormName}
              placeholder="เช่น เสื้อผ้า, อาหาร..."
              placeholderTextColor="#94a3b8"
              className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 font-ibm text-sm text-slate-800 mb-4"
            />

            <Text className="font-ibm-bold text-xs text-slate-600 mb-2">เลือกไอคอน</Text>
            <View className="flex-row flex-wrap mb-6" style={{ gap: 8 }}>
              {ICON_OPTIONS.map((icon) => (
                <TouchableOpacity
                  key={icon}
                  onPress={() => setFormIcon(icon)}
                  className={`w-11 h-11 rounded-xl items-center justify-center border ${
                    formIcon === icon ? 'bg-amber-50 border-amber-400' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <FontAwesome
                    name={icon as any}
                    size={18}
                    color={formIcon === icon ? '#f59e0b' : '#94a3b8'}
                  />
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              onPress={handleSave}
              disabled={isLoading}
              className={`py-4 rounded-xl items-center ${isLoading ? 'bg-slate-300' : 'bg-slate-900'}`}
            >
              {isLoading ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text className="font-ibm-bold text-sm text-white">
                  {editTarget ? 'บันทึกการแก้ไข' : 'เพิ่มหมวดหมู่'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
