import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

interface StaffEntry {
  id: string;
  title: string;
  description: string;
  icon: React.ComponentProps<typeof FontAwesome>['name'];
  href: '/staff/receive' | '/staff/pickup' | '/staff/pack-list' | '/staff/qc';
}

const ENTRIES: StaffEntry[] = [
  {
    id: 'receive',
    title: 'รับของจากร้าน',
    description: 'ตรวจสินค้าจากผู้ขายและรับเข้าจุดรับ หรือปฏิเสธสินค้า',
    icon: 'archive',
    href: '/staff/receive',
  },
  {
    id: 'pickup',
    title: 'รายการรับของวันนี้ / ส่งมอบ',
    description: 'ค้นหาออเดอร์ ส่งมอบด้วยรหัส 4 หลัก ทำเครื่องหมายไม่มารับ หรือเลื่อนรอบ',
    icon: 'check-square-o',
    href: '/staff/pickup',
  },
  {
    id: 'pack-list',
    title: 'รายการแพ็ก',
    description: 'สรุปจำนวนสินค้าที่ต้องจัดของแยกตามสินค้าและร้านค้า',
    icon: 'list-alt',
    href: '/staff/pack-list',
  },
  {
    id: 'qc',
    title: 'ตรวจรับ / ตีกลับสินค้า',
    description: 'บันทึกผลตรวจรับสินค้าจากร้าน ตีกลับพร้อมรูปหลักฐาน และดูประวัติ 7 วัน',
    icon: 'camera',
    href: '/staff/qc',
  },
];

/** Staff hub (`staff` / `admin` only; guarded by `staff/_layout.tsx`). */
export default function StaffHubScreen() {
  const router = useRouter();

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-3 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center" accessibilityRole="button" accessibilityLabel="กลับ">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">งานทีมงาน</Text>
        <View className="w-10" />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {ENTRIES.map((entry) => (
          <TouchableOpacity
            key={entry.id}
            onPress={() => router.push(entry.href as any)}
            accessibilityRole="button"
            accessibilityLabel={entry.title}
            className="bg-white rounded-xl border border-slate-200 p-4 mb-3 flex-row items-center active:bg-slate-50"
          >
            <View className="w-10 h-10 rounded-full bg-[#e2edd9] items-center justify-center">
              <FontAwesome name={entry.icon} size={16} color="#5b8c4d" />
            </View>
            <View className="flex-1 ml-3">
              <Text className="font-ibm-bold text-sm text-slate-800">{entry.title}</Text>
              <Text className="font-ibm text-xs text-slate-500 mt-0.5">{entry.description}</Text>
            </View>
            <FontAwesome name="chevron-right" size={12} color="#b1c2a3" />
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}
