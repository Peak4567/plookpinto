import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

export default function AdminDashboardScreen() {
  const router = useRouter();

  const stats = [
    { id: 1, title: 'ผู้ใช้งานทั้งหมด', value: '1,284', icon: 'users', color: '#3b82f6' },
    { id: 2, title: 'ร้านค้าที่รออนุมัติ', value: '12', icon: 'building', color: '#f59e0b' },
    { id: 3, title: 'ยอดขายรวม (เดือนนี้)', value: '฿45K', icon: 'line-chart', color: '#10b981' },
    { id: 4, title: 'แจ้งเตือนระบบ', value: '3', icon: 'bell', color: '#ef4444' },
  ];

  const adminMenus = [
    { id: 1, title: 'จัดการรายชื่อผู้ใช้งาน', description: 'แบน, ระงับ, หรือเปลี่ยนสิทธิ์ผู้ใช้', icon: 'id-card-o', route: '/admin/users' },
    { id: 2, title: 'ตรวจสอบและอนุมัติร้านค้า', description: 'ดูเอกสารคำขอเปิดร้านใหม่', icon: 'check-square-o', route: '/admin/approve-shops' },
    { id: 3, title: 'จัดการหมวดหมู่สินค้า', description: 'เพิ่ม/ลด หมวดหมู่หลักของระบบ', icon: 'tags', route: '/admin/categories' },
    { id: 4, title: 'รายงานปัญหา (Tickets)', description: 'ข้อร้องเรียนจากผู้ซื้อและผู้ขาย', icon: 'warning', route: '/admin/tickets' },
    { id: 5, title: 'ตั้งค่าระบบหลัก', description: 'เปิด/ปิด ปรับปรุงเซิร์ฟเวอร์', icon: 'cogs', route: '/admin/settings' }, 
  ];

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {/* Header */}
      <View className="bg-slate-900 px-4 pt-14 pb-5 flex-row items-center justify-between shadow-lg z-10">
        <TouchableOpacity 
          onPress={() => router.back()}
          className="flex-row items-center p-1 bg-slate-800 rounded-lg px-2 py-1.5"
        >
          <FontAwesome name="chevron-left" size={14} color="#fbbf24" />
          <Text className="font-ibm-bold text-xs text-slate-300 ml-1.5">กลับ</Text>
        </TouchableOpacity>
        
        <View className="flex-row items-center">
          <FontAwesome name="shield" size={18} color="#fbbf24" />
          <Text className="font-ibm-bold text-lg text-white ml-2 tracking-wider">ระบบสั่งการแอดมิน</Text>
        </View>
        <View className="w-14" />
      </View>

      <ScrollView 
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* ส่วนสถิติ */}
        <View className="px-4 mt-6 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">ภาพรวมระบบ (Overview)</Text>
        </View>

        <View className="flex-row flex-wrap justify-between px-4 mt-2">
          {stats.map((stat) => (
            <View key={stat.id} className="bg-white w-[48%] p-4 rounded-2xl mb-4 border border-slate-200 shadow-sm">
              <View className="flex-row justify-between items-start mb-2">
                <View className="w-8 h-8 rounded-full items-center justify-center" style={{ backgroundColor: `${stat.color}15` }}>
                  <FontAwesome name={stat.icon as any} size={14} color={stat.color} />
                </View>
              </View>
              <Text className="font-ibm-bold text-[10px] text-slate-500 mb-0.5">{stat.title}</Text>
              <Text className="font-ibm-bold text-xl text-slate-800">{stat.value}</Text>
            </View>
          ))}
        </View>

        {/* เมนูจัดการ */}
        <View className="px-4 mt-2 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">โมดูลการจัดการ (Management)</Text>
        </View>

        <View className="px-4">
          {adminMenus.map((menu) => (
            <TouchableOpacity 
              key={menu.id}
              // 💡 สั่งให้กดแล้ว router.push ไปที่หน้าตาม route ทันที
              onPress={() => {
                if (menu.route) {
                  router.push(menu.route as any);
                }
              }}
              className="bg-white rounded-2xl p-4 mb-3 flex-row items-center justify-between border border-slate-200 shadow-sm active:bg-slate-50"
            >
              <View className="flex-row items-center flex-1 pr-4">
                <View className="w-10 h-10 bg-slate-100 rounded-xl items-center justify-center border border-slate-200">
                  <FontAwesome name={menu.icon as any} size={18} color="#475569" />
                </View>
                <View className="ml-3 flex-1">
                  <Text className="font-ibm-bold text-sm text-slate-800">{menu.title}</Text>
                  <Text className="font-ibm text-[10px] text-slate-400 mt-0.5" numberOfLines={1}>
                    {menu.description}
                  </Text>
                </View>
              </View>
              <FontAwesome name="chevron-right" size={14} color="#cbd5e1" />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}