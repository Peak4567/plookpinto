import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
interface StaffEntry {
  id: string;
  title: string;
  description: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  href: '/staff/receive' | '/staff/pickup' | '/staff/pack-list' | '/staff/qc';
}

const ENTRIES: StaffEntry[] = [
  {
    id: 'receive',
    title: 'รับของจากร้าน',
    description: 'ตรวจสินค้าจากผู้ขายและรับเข้าจุดรับ หรือปฏิเสธสินค้า',
    icon: 'archive-outline',
    href: '/staff/receive',
  },
  {
    id: 'pickup',
    title: 'รายการรับของวันนี้ / ส่งมอบ',
    description: 'ค้นหาออเดอร์ ส่งมอบด้วยรหัส 4 หลัก ทำเครื่องหมายไม่มารับ หรือเลื่อนรอบ',
    icon: 'checkbox-outline',
    href: '/staff/pickup',
  },
  {
    id: 'pack-list',
    title: 'รายการแพ็ก',
    description: 'สรุปจำนวนสินค้าที่ต้องจัดของแยกตามสินค้าและร้านค้า',
    icon: 'list-outline',
    href: '/staff/pack-list',
  },
  {
    id: 'qc',
    title: 'ตรวจรับ / ตีกลับสินค้า',
    description: 'บันทึกผลตรวจรับสินค้าจากร้าน ตีกลับพร้อมรูปหลักฐาน และดูประวัติ 7 วัน',
    icon: 'camera-outline',
    href: '/staff/qc',
  },
];

/** Staff hub (`staff` / `admin` only; guarded by `staff/_layout.tsx`). */
export default function StaffHubScreen() {
  const router = useRouter();

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader tone="work" title={'งานทีมงาน'}/>

      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {ENTRIES.map((entry) => (
          <TouchableOpacity
            key={entry.id}
            onPress={() => router.push(entry.href)}
            accessibilityRole="button"
            accessibilityLabel={entry.title}
            className="bg-white rounded-card border border-line p-4 mb-3 flex-row items-center active:bg-page"
          >
            <View className="w-10 h-10 rounded-full bg-brand-soft items-center justify-center">
              <Ionicons name={entry.icon} size={16} color={colors.brand} />
            </View>
            <View className="flex-1 ml-3">
              <Text className="font-kanit-medium text-body text-ink">{entry.title}</Text>
              <Text className="font-kanit text-small text-ink-3 mt-0.5">{entry.description}</Text>
            </View>
            <Ionicons name="chevron-forward" size={12} color={colors.ink4} />
          </TouchableOpacity>
        ))}
        <DoodleFill />
      </ScrollView>
    </View>
  );
}
