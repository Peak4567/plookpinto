import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '../../../lib/supabase';

const fmtCount = (n: number | null) => (n === null ? '-' : n.toLocaleString());

export default function AdminDashboardScreen() {
  const router = useRouter();

  // real counts from the database; '-' until loaded or when a query fails
  const [counts, setCounts] = useState<{ users: number | null; pendingShops: number | null; monthSales: number | null; openTickets: number | null }>({
    users: null,
    pendingShops: null,
    monthSales: null,
    openTickets: null,
  });

  useEffect(() => {
    let active = true;
    (async () => {
      const countOf = async (table: string, filter?: (q: any) => any): Promise<number | null> => {
        try {
          let q: any = supabase.from(table).select('id', { count: 'exact', head: true });
          if (filter) q = filter(q);
          const { count, error } = await q;
          return error ? null : count ?? 0;
        } catch {
          return null;
        }
      };
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);

      const salesPromise = (async (): Promise<number | null> => {
        try {
          const { data, error } = await supabase
            .from('orders')
            .select('total_amount')
            .gte('created_at', monthStart.toISOString());
          if (error || !Array.isArray(data)) return null;
          return data.reduce((sum, o: any) => sum + (Number(o.total_amount) || 0), 0);
        } catch {
          return null;
        }
      })();

      const [users, pendingShops, openTickets, monthSales] = await Promise.all([
        countOf('users'),
        countOf('shops', (q) => q.eq('status', 'pending')),
        countOf('tickets', (q) => q.eq('status', 'open')),
        salesPromise,
      ]);
      if (active) setCounts({ users, pendingShops, monthSales, openTickets });
    })();
    return () => {
      active = false;
    };
  }, []);

  const stats = [
    { id: 1, title: 'ผู้ใช้งานทั้งหมด', value: fmtCount(counts.users), icon: 'users', color: '#2E7D32' },
    { id: 2, title: 'ร้านค้าที่รออนุมัติ', value: fmtCount(counts.pendingShops), icon: 'building', color: '#388E3C' },
    {
      id: 3,
      title: 'ยอดขายรวม (เดือนนี้)',
      value: counts.monthSales === null ? '-' : `฿${Math.round(counts.monthSales).toLocaleString()}`,
      icon: 'line-chart',
      color: '#1B5E20',
    },
    { id: 4, title: 'Ticket ที่ยังไม่ได้ตอบ', value: fmtCount(counts.openTickets), icon: 'bell', color: '#43A047' },
  ];

  const adminMenus = [
    { id: 1, title: 'จัดการรายชื่อผู้ใช้งาน', description: 'แบน, ระงับ, เปลี่ยนสิทธิ์ผู้ใช้งาน', icon: 'id-card-o', route: '/admin/users' },
    { id: 2, title: 'ตรวจสอบและอนุมัติร้านค้า', description: 'ดูเอกสารคำขอเปิดร้านใหม่', icon: 'check-square-o', route: '/admin/approve-shops' },
    { id: 3, title: 'จัดการหมวดหมู่สินค้า', description: 'เพิ่ม/ลด หมวดหมู่หลักของระบบ', icon: 'tags', route: '/admin/categories' },
    { id: 4, title: 'อนุมัติสินค้า & โปรโมชั่นสินค้า', description: 'ตรวจสอบสินค้าใหม่ เปิด/ปิดสินค้าโปรโมชั่น', icon: 'cube', route: '/admin/products' },
    { id: 5, title: 'จัดการคำสั่งซื้อ', description: 'ดูออเดอร์และอัปเดตสถานะการจัดส่ง', icon: 'shopping-cart', route: '/admin/orders' },
    { id: 10, title: 'การโอนเงิน', description: 'โอนเงินให้ร้านค้าและคืนเงินผู้ซื้อ, สรุปยอดรายวัน', icon: 'exchange', route: '/admin/payouts' },
    { id: 6, title: 'จัดการโปรโมชั่น', description: 'สร้างและเปิด/ปิดโค้ดส่วนลด', icon: 'gift', route: '/admin/promotions' },
    { id: 14, title: 'คูปองส่วนลด', description: 'ออกคูปองร้าน/โรงเรียน, เปิดใช้ตามขอบเขต, ยกเลิก', icon: 'ticket', route: '/admin/coupons' },
    { id: 7, title: 'แชทสนับสนุนลูกค้า', description: 'ตอบแชทจากผู้ใช้งานทุกคน', icon: 'comments', route: '/admin/chats' },
    { id: 8, title: 'รายงานปัญหา (Tickets)', description: 'ข้อร้องเรียนจากผู้ซื้อและผู้ขาย', icon: 'warning', route: '/admin/tickets' },
    { id: 9, title: 'ตั้งค่าระบบหลัก', description: 'เปิด/ปิด ปรับปรุงเซิร์ฟเวอร์ & แบนเนอร์', icon: 'cogs', route: '/admin/settings' },
    { id: 11, title: 'วันหยุด / วันปิดรับสินค้า', description: 'กำหนดวันที่ไม่รับสินค้าที่โรงเรียน', icon: 'calendar-times-o', route: '/admin/closed-dates' },
    { id: 12, title: 'ข้อกำหนด & นโยบาย (PDPA)', description: 'อัปโหลดเอกสาร .md และดูประวัติเวอร์ชัน', icon: 'file-text-o', route: '/admin/legal' },
    { id: 13, title: 'ส่งประกาศ / แจ้งเตือน', description: 'ส่งข้อความถึงผู้ใช้ตามกลุ่ม พร้อมแจ้งเตือนเด้ง', icon: 'bullhorn', route: '/admin/notifications' },
    { id: 15, title: 'เกณฑ์ตรวจรับสินค้า (QC)', description: 'จัดการเกณฑ์และรูปตัวอย่างสำหรับเจ้าหน้าที่ตรวจรับ', icon: 'check-square-o', route: '/admin/qc-criteria' },
    { id: 16, title: 'รายงานตรวจรับ / ตีกลับ', description: 'อัตราตีกลับรายร้าน และรายการที่เกินสต็อกต้องจัดการ', icon: 'bar-chart', route: '/admin/qc-reports' },
    { id: 17, title: 'คำขอลบบัญชี', description: 'อนุมัติหรือไม่อนุมัติคำขอลบบัญชีและลบข้อมูลส่วนบุคคล', icon: 'user-times', route: '/admin/deletion-requests' },
    { id: 25, title: 'รีวิวสินค้า', description: 'ค้นหา ซ่อน/แสดงรีวิวของผู้ซื้อ', icon: 'star', route: '/admin/reviews' },
    { id: 26, title: 'ตั้งค่าผู้ช่วย AI', description: 'เปิด/ปิด, โมเดล OpenRouter, คีย์ และโควตาการใช้งาน', icon: 'comment-o', route: '/admin/ai' },
    { id: 27, title: 'ตัวชี้วัด KRI การรับสินค้า', description: 'เวลาส่งมอบที่โรงเรียน, อัตราไม่มารับ, อัตราตีกลับ QC', icon: 'line-chart', route: '/admin/kri' },
  ];

  return (
    <View className="flex-1 bg-[#F4F8F4]">
      {/* Header */}
      <View className="bg-plook-primary px-4 pt-14 pb-4 flex-row items-center justify-between shadow-sm">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center py-1 px-2 rounded-lg bg-white/10">
          <FontAwesome name="chevron-left" size={15} color="#ffffff" />
          <Text className="font-ibm-bold text-xs text-white ml-1.5">กลับ</Text>
        </TouchableOpacity>

        <View className="flex-row items-center">
          <FontAwesome name="shield" size={18} color="#ffffff" />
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
        <View className="px-4 mt-5 mb-2">
          <Text className="font-ibm-bold text-sm text-slate-800">ภาพรวมระบบ (Overview)</Text>
        </View>

        <View className="flex-row flex-wrap justify-between px-4 mt-1">
          {stats.map((stat) => (
            <View key={stat.id} className="bg-white w-[48%] p-3.5 rounded-xl mb-3 border border-plook-border shadow-sm">
              <View className="w-7 h-7 rounded-lg bg-plook-light items-center justify-center mb-2">
                <FontAwesome name={stat.icon as any} size={14} color={stat.color} />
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
              className="bg-white rounded-xl p-3.5 mb-2.5 flex-row items-center justify-between border border-plook-border shadow-sm active:bg-plook-soft"
            >
              <View className="flex-row items-center flex-1 pr-3">
                <View className="w-8 h-8 rounded-lg bg-plook-light items-center justify-center mr-3">
                  <FontAwesome name={menu.icon as any} size={15} color="#2E7D32" />
                </View>
                <View className="flex-1">
                  <Text className="font-ibm-bold text-sm text-slate-800">{menu.title}</Text>
                  <Text className="font-ibm text-[10px] text-slate-400 mt-0.5" numberOfLines={1}>
                    {menu.description}
                  </Text>
                </View>
              </View>
              <FontAwesome name="chevron-right" size={12} color="#A5D6A7" />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}