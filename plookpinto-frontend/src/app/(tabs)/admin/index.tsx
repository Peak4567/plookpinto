import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { adminListPayments, adminListRefunds } from '../../../lib/api/admin';
import { supabase } from '../../../lib/supabase';

interface Stat {
  id: number;
  title: string;
  value: string;
  icon: string;
  color: string;
}

export default function AdminDashboardScreen() {
  const router = useRouter();
  const [stats, setStats] = useState<Stat[]>([
    { id: 1, title: 'ผู้ใช้งานทั้งหมด', value: '-', icon: 'users', color: '#3b82f6' },
    { id: 2, title: 'ร้านค้าที่รออนุมัติ', value: '-', icon: 'building', color: '#f59e0b' },
    { id: 3, title: 'คำสั่งซื้อทั้งหมด', value: '-', icon: 'shopping-cart', color: '#10b981' },
    { id: 4, title: 'รายงานปัญหาที่เปิดอยู่', value: '-', icon: 'bell', color: '#ef4444' },
    { id: 5, title: 'การชำระเงินรอตรวจสอบ', value: '-', icon: 'credit-card', color: '#8b5cf6' },
    { id: 6, title: 'คำขอคืนเงินที่รอดำเนินการ', value: '-', icon: 'undo', color: '#dc2626' },
  ]);

  useEffect(() => {
    (async () => {
      const [usersRes, shopsRes, ordersRes, ticketsRes, paymentsRes, refundsRes] = await Promise.all([
        supabase.from('users').select('id', { count: 'exact', head: true }),
        supabase.from('shops').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('orders').select('id', { count: 'exact', head: true }),
        supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('status', 'open'),
        adminListPayments({ p_status: 'manual_review', p_limit: 200 }).catch(() => null),
        adminListRefunds({ p_status: 'pending', p_limit: 200 }).catch(() => null),
      ]);

      setStats([
        {
          id: 1,
          title: 'ผู้ใช้งานทั้งหมด',
          value: usersRes.error ? '-' : String(usersRes.count ?? 0),
          icon: 'users',
          color: '#3b82f6',
        },
        {
          id: 2,
          title: 'ร้านค้าที่รออนุมัติ',
          value: shopsRes.error ? '-' : String(shopsRes.count ?? 0),
          icon: 'building',
          color: '#f59e0b',
        },
        {
          id: 3,
          title: 'คำสั่งซื้อทั้งหมด',
          value: ordersRes.error ? '-' : String(ordersRes.count ?? 0),
          icon: 'shopping-cart',
          color: '#10b981',
        },
        {
          id: 4,
          title: 'รายงานปัญหาที่เปิดอยู่',
          value: ticketsRes.error ? '-' : String(ticketsRes.count ?? 0),
          icon: 'bell',
          color: '#ef4444',
        },
        {
          id: 5,
          title: 'การชำระเงินรอตรวจสอบ',
          value: paymentsRes ? String(paymentsRes.length) : '-',
          icon: 'credit-card',
          color: '#8b5cf6',
        },
        {
          id: 6,
          title: 'คำขอคืนเงินที่รอดำเนินการ',
          value: refundsRes ? String(refundsRes.length) : '-',
          icon: 'undo',
          color: '#dc2626',
        },
      ]);
    })();
  }, []);

  const adminMenus = [
    { id: 1, title: 'จัดการรายชื่อผู้ใช้งาน', description: 'ระงับ/เปิดใช้งาน, เปลี่ยนสิทธิ์, เติม/หักเงินผู้ใช้', icon: 'id-card-o', route: '/admin/users' },
    { id: 2, title: 'ตรวจสอบและอนุมัติร้านค้า', description: 'ดูเอกสารคำขอเปิดร้านใหม่', icon: 'check-square-o', route: '/admin/approve-shops' },
    { id: 4, title: 'อนุมัติสินค้า & โปรโมชั่นสินค้า', description: 'ตรวจสอบสินค้าใหม่ เปิด/ปิดสินค้าโปรโมชั่น', icon: 'cube', route: '/admin/products' },
    { id: 5, title: 'จัดการคำสั่งซื้อ', description: 'ดูออเดอร์ ยกเลิก/ปิดงาน และกรอกเลขพัสดุ', icon: 'shopping-cart', route: '/admin/orders' },
    { id: 6, title: 'ตรวจสอบการชำระเงิน', description: 'รายการที่ต้องตรวจสอบสลิปด้วยตนเอง', icon: 'credit-card', route: '/admin/payments' },
    { id: 7, title: 'คำขอคืนเงิน', description: 'อนุมัติ/ปฏิเสธคำขอคืนเงินจากผู้ซื้อ', icon: 'undo', route: '/admin/refunds' },
    { id: 8, title: 'ตั้งค่าการชำระเงิน', description: 'พร้อมเพย์ ผู้รับเงิน ผู้ให้บริการตรวจสลิป', icon: 'qrcode', route: '/admin/payment-settings' },
    { id: 9, title: 'ตั้งค่าขนส่ง', description: 'เปิด/ปิดผู้ให้บริการขนส่งและกุญแจ API', icon: 'truck', route: '/admin/shipping' },
    { id: 10, title: 'รายงานสรุปยอดขาย', description: 'ภาพรวมยอดขาย ส่วนลด และคืนเงินทั้งระบบ', icon: 'bar-chart', route: '/admin/sales' },
    { id: 11, title: 'ตั้งค่าผู้ช่วย AI', description: 'เลือกโมเดล จำกัดโควต้า และพรอมป์เพิ่มเติม', icon: 'comment-o', route: '/admin/ai' },
    { id: 12, title: 'จัดการโปรโมชั่น', description: 'สร้างและเปิด/ปิดโค้ดส่วนลด', icon: 'gift', route: '/admin/promotions' },
    { id: 13, title: 'แชทสนับสนุนลูกค้า', description: 'ตอบแชทจากผู้ใช้งานทุกคน', icon: 'comments', route: '/admin/chats' },
    { id: 14, title: 'รายงานปัญหา (Tickets)', description: 'ข้อร้องเรียนจากผู้ซื้อและผู้ขาย', icon: 'warning', route: '/admin/tickets' },
    { id: 15, title: 'ตั้งค่าระบบหลัก', description: 'เปิด/ปิด ปรับปรุงเซิร์ฟเวอร์ & แบนเนอร์ & ขนาดรูป', icon: 'cogs', route: '/admin/settings' },
    { id: 16, title: 'ข้อกำหนด & นโยบาย (PDPA)', description: 'เผยแพร่เวอร์ชันเอกสารกฎหมายและดูประวัติ', icon: 'file-text-o', route: '/admin/legal' },
    { id: 17, title: 'คำขอลบบัญชี', description: 'ตรวจสอบและอนุมัติคำขอลบข้อมูลส่วนบุคคล', icon: 'user-times', route: '/admin/deletion-requests' },
    { id: 18, title: 'วันหยุด / วันปิดรับสินค้า', description: 'กำหนดวันที่ไม่มีรอบรับสินค้าที่โรงเรียน', icon: 'calendar-times-o', route: '/admin/closed-dates' },
    { id: 19, title: 'เกณฑ์ตรวจรับสินค้า (QC)', description: 'หมวดหมู่และตัวอย่างเกณฑ์การคัดทิ้ง', icon: 'check-square-o', route: '/admin/qc-criteria' },
    { id: 20, title: 'รายงานตีกลับสินค้า (QC)', description: 'อัตราตีกลับรายร้าน รูปถ่าย และรายการที่ต้องจัดการ', icon: 'ban', route: '/admin/qc-reports' },
    { id: 21, title: 'กระทบยอดรายวัน', description: 'เทียบยอดชำระในระบบกับยอดเงินเข้าตาม Statement', icon: 'balance-scale', route: '/admin/reconciliation' },
    { id: 22, title: 'ตัวชี้วัด KRI', description: 'เวลาส่งมอบ สินค้าตกค้าง และอัตราตีกลับ QC', icon: 'line-chart', route: '/admin/kri' },
    { id: 23, title: 'คูปอง', description: 'ออกคูปองให้ผู้ใช้ ดูสถานะ และยกเลิกคูปอง', icon: 'ticket', route: '/admin/coupons' },
    { id: 25, title: 'รีวิวสินค้า', description: 'ค้นหา ซ่อน/แสดงรีวิวของผู้ซื้อ', icon: 'star', route: '/admin/reviews' },
    { id: 26, title: 'ส่งประกาศ / แจ้งเตือน', description: 'ส่งประกาศถึงผู้ใช้ตามกลุ่มหรือรายคน พร้อมลิงก์และ push', icon: 'bullhorn', route: '/admin/notifications' },
    { id: 24, title: 'งานหน้างาน (รับสินค้า)', description: 'หน้าจอเจ้าหน้าที่: รับสินค้า ส่งมอบ และตรวจรับ', icon: 'id-badge', route: '/staff' },
  ];

  // Screens backed by mock data (not yet wired to the database). Shown only in dev builds and
  // always under a clearly labelled "ตัวอย่าง" section, so they never look live to admins.
  const sampleMenus = [
    { id: 101, title: 'จัดการหมวดหมู่สินค้า', description: 'เพิ่ม/ลด หมวดหมู่หลักของระบบ', icon: 'tags', route: '/admin/categories' },
  ];

  const renderMenu = (menu: { id: number; title: string; description: string; icon: string; route: string }) => (
    <TouchableOpacity
      key={menu.id}
      onPress={() => {
        if (menu.route) {
          router.push(menu.route as any);
        }
      }}
      className="bg-white rounded-xl p-4 mb-3 flex-row items-center justify-between border border-slate-200 active:bg-slate-50"
    >
      <View className="flex-row items-center flex-1 pr-4">
        <FontAwesome name={menu.icon as any} size={18} color="#475569" />
        <View className="ml-3 flex-1">
          <Text className="font-ibm-bold text-sm text-slate-800">{menu.title}</Text>
          <Text className="font-ibm text-[10px] text-slate-400 mt-0.5" numberOfLines={1}>
            {menu.description}
          </Text>
        </View>
      </View>
      <FontAwesome name="chevron-right" size={14} color="#cbd5e1" />
    </TouchableOpacity>
  );

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {/* Header */}
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>

        <View className="flex-row items-center">
          <FontAwesome name="shield" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-lg text-slate-800 ml-2 tracking-wider">ระบบสั่งการแอดมิน</Text>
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
            <View key={stat.id} className="bg-white w-[48%] p-4 rounded-xl mb-4 border border-slate-200">
              <View className="flex-row justify-between items-start mb-2">
                <FontAwesome name={stat.icon as any} size={16} color={stat.color} />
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

        <View className="px-4">{adminMenus.map(renderMenu)}</View>

        {__DEV__ && (
          <>
            <View className="px-4 mt-6 mb-2">
              <Text className="font-ibm-bold text-sm text-amber-700">ตัวอย่าง (ข้อมูลตัวอย่าง ยังไม่เชื่อมฐานข้อมูล)</Text>
            </View>
            <View className="px-4">{sampleMenus.map(renderMenu)}</View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
