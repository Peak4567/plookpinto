// beta-v.1.0.0: Shopee-style Profile Screen with thin typography and PlookPintoPay wallet integration
import { FontAwesome } from '@expo/vector-icons';
import { Link, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAppUpdate } from '../../../components/AppUpdateGate';
import BottomNavigation from '../../../components/BottomNavigation';
import { APP_VERSION } from '../../../constants/version';
import { useAuth } from '../../../context/AuthContext';
import { walletStore } from '../../../lib/store/walletStore';

export default function AccountScreen() {
  const router = useRouter();
  const { status, profile } = useAuth();
  const { checking: checkingUpdate, checkUpdate } = useAppUpdate();
  
  const [walletBalance, setWalletBalance] = useState(walletStore.getBalance());
  const [coins, setCoins] = useState(walletStore.getCoins());

  useEffect(() => {
    return walletStore.subscribe(() => {
      setWalletBalance(walletStore.getBalance());
      setCoins(walletStore.getCoins());
    });
  }, []);

  const isLoggedIn = status === 'signedIn' && profile !== null;
  const currentUsername = profile?.username ?? 'customer';
  const displayName = profile
    ? [profile.first_name, profile.last_name].filter(Boolean).join(' ') || profile.username
    : 'ผู้ใช้งาน ปลูกปิ่นโต';
  const avatarUrl = profile?.avatar_url ?? '';
  const userLevel = profile?.level ?? 'user';

  const purchaseSteps = [
    { id: 1, title: 'ที่ต้องชำระ', icon: 'credit-card', count: 1, status: 'pending' },
    { id: 2, title: 'ที่ต้องจัดส่ง', icon: 'archive', count: 2, status: 'toShip' },
    { id: 3, title: 'ที่ต้องได้รับ', icon: 'truck', count: 0, status: 'toReceive' },
    { id: 4, title: 'ให้คะแนน', icon: 'star-o', count: 4, status: 'toRate' },
  ];

  return (
    <View className="flex-1 bg-[#f5f5f5]">
      {/* Organic Agricultural Profile Header */}
      <View className="bg-[#2E7D32] pt-12 pb-5 px-4">
        {/* Top bar icons */}
        <View className="flex-row items-center justify-end mb-3" style={{ gap: 16 }}>
          <Link href="/account/settings" asChild>
            <TouchableOpacity className="p-1">
              <FontAwesome name="cog" size={19} color="#ffffff" />
            </TouchableOpacity>
          </Link>
          <Link href="/cart" asChild>
            <TouchableOpacity className="p-1">
              <FontAwesome name="shopping-cart" size={19} color="#ffffff" />
            </TouchableOpacity>
          </Link>
          <Link href="/chat" asChild>
            <TouchableOpacity className="p-1">
              <FontAwesome name="commenting-o" size={19} color="#ffffff" />
            </TouchableOpacity>
          </Link>
        </View>

        {/* User Profile Card */}
        <View className="flex-row items-center">
          <View className="w-16 h-16 rounded-full bg-white/20 items-center justify-center border-2 border-white/40 overflow-hidden mr-3">
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} className="w-full h-full" resizeMode="cover" />
            ) : (
              <FontAwesome name="user" size={30} color="#ffffff" />
            )}
          </View>

          <View className="flex-1">
            <View className="flex-row items-center flex-wrap">
              <Text className="text-base font-ibm text-white mr-2" numberOfLines={1}>
                {displayName}
              </Text>
              <View className="px-2 py-0.5 rounded-full bg-white/20 border border-white/30">
                <Text className="text-[10px] font-ibm text-white">
                  {userLevel === 'admin' ? '🛡️ แอดมินผู้ดูแลระบบ' : '🌱 เกษตรกรอินทรีย์'}
                </Text>
              </View>
            </View>
            <Text className="text-xs font-ibm text-white/80 mt-0.5">@{currentUsername}</Text>
            {profile?.phone && (
              <Text className="text-[11px] font-ibm text-white/90 mt-0.5">
                📞 {profile.phone}
              </Text>
            )}
          </View>

          <Link href="/account/manage-account" asChild>
            <TouchableOpacity className="p-2">
              <FontAwesome name="chevron-right" size={14} color="#ffffff" />
            </TouchableOpacity>
          </Link>
        </View>
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 85 }} showsVerticalScrollIndicator={false}>
        {/* PlookPintoPay Wallet Card */}
        <View className="mx-3 -mt-2 bg-white rounded-xl border border-emerald-100 p-3.5 shadow-sm">
          <View className="flex-row items-center justify-between pb-3 border-b border-emerald-50">
            <View className="flex-row items-center">
              <View className="w-7 h-7 rounded-lg bg-[#E8F5E9] items-center justify-center mr-2">
                <FontAwesome name="google-wallet" size={15} color="#2E7D32" />
              </View>
              <View>
                <Text className="text-xs font-ibm text-slate-800">PlookPintoPay (กระเป๋าเงินเกษตร)</Text>
                <Text className="text-[10px] font-ibm text-slate-400">ชำระเงินผลผลิต คืนเงินทันที ปลอดภัย</Text>
              </View>
            </View>

            <View className="flex-row items-center">
              <Text className="text-sm font-ibm text-[#2E7D32] mr-2">
                ฿{walletBalance.toLocaleString()}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  if (userLevel === 'admin') {
                    router.push('/(tabs)/admin/wallet');
                  } else {
                    Alert.alert('เติมเงิน', 'กรุณาติดต่อเจ้าหน้าที่หรือสแกนชำระผ่าน QR PromptPay');
                  }
                }}
                className="bg-[#E8F5E9] border border-[#2E7D32]/30 px-2 py-1 rounded-md"
              >
                <Text className="text-[10px] font-ibm text-[#2E7D32]">เติมเงิน</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Quick Stats: Coins & Vouchers */}
          <View className="flex-row items-center pt-3">
            <TouchableOpacity
              onPress={() => Alert.alert('เหรียญปลูกปิ่นโต', `คุณมีเหรียญสะสมทั้งหมด ${coins} เหรียญ (ใช้เป็นส่วนลด ฿${coins})`)}
              className="flex-1 items-center border-r border-slate-100"
            >
              <Text className="text-xs font-ibm text-[#2E7D32]">🪙 {coins}</Text>
              <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">เหรียญเกษตรของฉัน</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push('/coupons' as any)}
              className="flex-1 items-center"
            >
              <Text className="text-xs font-ibm text-[#2E7D32]">🎟️ 8 ใบ</Text>
              <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">โค้ดส่งฟรี & ส่วนลด</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ปุ่มที่เห็นเฉพาะแอดมิน: ไปจัดการระบบหลังบ้าน (Admin Only Section) */}
        {userLevel === 'admin' && (
          <View className="mx-3 mt-3 bg-[#E8F5E9] rounded-xl border-2 border-[#2E7D32] p-3.5 shadow-sm">
            <View className="flex-row items-center justify-between pb-2.5 border-b border-[#C8E6C9]">
              <View className="flex-row items-center">
                <FontAwesome name="shield" size={16} color="#1B5E20" />
                <Text className="text-xs font-ibm text-[#1B5E20] ml-2">
                  ระบบสั่งการหลังบ้าน (เห็นเฉพาะแอดมิน)
                </Text>
              </View>
              <View className="bg-[#1B5E20] px-2 py-0.5 rounded-full">
                <Text className="text-[9px] font-ibm text-white">ADMIN ONLY</Text>
              </View>
            </View>

            {/* เมนูจัดการระบบแอดมินหลัก */}
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/admin' as any)}
              className="flex-row items-center justify-between py-2.5 border-b border-[#C8E6C9] active:bg-[#d8eed9]"
            >
              <View className="flex-row items-center flex-1">
                <View className="w-7 h-7 rounded-lg bg-[#2E7D32] items-center justify-center mr-2.5">
                  <FontAwesome name="cogs" size={13} color="#ffffff" />
                </View>
                <View className="flex-1">
                  <Text className="text-xs font-ibm text-[#1B5E20]">เข้าสู่แดชบอร์ดแอดมิน (Console)</Text>
                  <Text className="text-[10px] font-ibm text-[#388E3C] mt-0.5">
                    อนุมัติร้านค้า, จัดการสินค้า, ออเดอร์, ส่งประกาศ
                  </Text>
                </View>
              </View>
              <FontAwesome name="chevron-right" size={12} color="#2E7D32" />
            </TouchableOpacity>

            {/* เมนูลัดแอดมิน: เติมเงิน & จัดการกระเป๋าเงิน */}
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/admin/wallet')}
              className="flex-row items-center justify-between pt-2.5 active:bg-[#d8eed9]"
            >
              <View className="flex-row items-center flex-1">
                <View className="w-7 h-7 rounded-lg bg-[#1B5E20] items-center justify-center mr-2.5">
                  <FontAwesome name="money" size={13} color="#ffffff" />
                </View>
                <View className="flex-1">
                  <Text className="text-xs font-ibm text-[#1B5E20]">แอดมิน: เติมเงิน &amp; บัญชีกระเป๋าเงิน</Text>
                  <Text className="text-[10px] font-ibm text-[#388E3C] mt-0.5">
                    เพิ่มเครดิตเงินให้ลูกค้า, ทดสอบตัดสต็อกจำลอง
                  </Text>
                </View>
              </View>
              <FontAwesome name="chevron-right" size={12} color="#2E7D32" />
            </TouchableOpacity>
          </View>
        )}

        {/* การซื้อของฉัน (My Purchases) - 4 States */}
        <View className="mx-3 mt-3 bg-white rounded-xl border border-emerald-50 p-3.5 shadow-2xs">
          <View className="flex-row items-center justify-between pb-3 border-b border-slate-100">
            <Text className="text-xs font-ibm text-slate-800">คำสั่งซื้อผลผลิตของฉัน</Text>
            <Link href="/history" asChild>
              <TouchableOpacity className="flex-row items-center">
                <Text className="text-[11px] font-ibm text-[#2E7D32] mr-1">ดูประวัติการสั่งซื้อ</Text>
                <FontAwesome name="chevron-right" size={10} color="#2E7D32" />
              </TouchableOpacity>
            </Link>
          </View>

          <View className="flex-row items-center justify-around pt-3">
            {purchaseSteps.map((step) => (
              <Link
                key={step.id}
                href={{ pathname: '/history', params: { status: step.status } }}
                asChild
              >
                <TouchableOpacity className="items-center relative px-2">
                  <View className="w-10 h-10 rounded-full bg-[#E8F5E9] items-center justify-center mb-1">
                    <FontAwesome name={step.icon as any} size={17} color="#2E7D32" />
                  </View>
                  {step.count > 0 && (
                    <View className="absolute -top-1 right-1 bg-[#2E7D32] rounded-full min-w-4 h-4 px-1 items-center justify-center border border-white">
                      <Text className="text-[9px] font-ibm text-white">{step.count}</Text>
                    </View>
                  )}
                  <Text className="text-[10px] font-ibm text-slate-600">{step.title}</Text>
                </TouchableOpacity>
              </Link>
            ))}
          </View>
        </View>

        {/* ระบบร้านค้าเกษตรกร & ร้านปลูกปิ่นโต (Official Mall & Partner Stores) */}
        <View className="mx-3 mt-3 bg-white rounded-xl border border-emerald-50 overflow-hidden shadow-2xs">
          <View className="px-3.5 py-2.5 bg-[#F1F8F2] border-b border-emerald-100 flex-row items-center justify-between">
            <Text className="text-xs font-ibm text-[#1B5E20]">ระบบร้านค้าเกษตรอินทรีย์และการจัดการผลผลิต</Text>
            <View className="bg-[#2E7D32] px-1.5 py-0.5 rounded">
              <Text className="text-[9px] font-ibm text-white">เกษตรปลอดภัย</Text>
            </View>
          </View>

          {/* ร้านปลูกปิ่นโต (Official Store) */}
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/manage-shop')}
            className="flex-row items-center justify-between p-3.5 border-b border-slate-100 active:bg-slate-50"
          >
            <View className="flex-row items-center flex-1">
              <View className="w-8 h-8 rounded-lg bg-[#E8F5E9] items-center justify-center mr-3 border border-[#C8E6C9]">
                <FontAwesome name="shopping-bag" size={14} color="#2E7D32" />
              </View>
              <View className="flex-1">
                <View className="flex-row items-center">
                  <Text className="text-xs font-ibm text-slate-800">ร้านปลูกปิ่นโต (แปลงเกษตรหลัก)</Text>
                  <View className="ml-1.5 bg-[#1B5E20] px-1 rounded">
                    <Text className="text-[8px] font-ibm text-white">ร้านทางการ</Text>
                  </View>
                </View>
                <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">
                  จัดการสต็อกผลผลิต, เพิ่ม/ลบสินค้า, รูปภาพไม่จำกัด
                </Text>
              </View>
            </View>
            <FontAwesome name="chevron-right" size={12} color="#cbd5e1" />
          </TouchableOpacity>

          {/* ร้านเกษตรวัยเยา */}
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/manage-shop')}
            className="flex-row items-center justify-between p-3.5 active:bg-slate-50"
          >
            <View className="flex-row items-center flex-1">
              <View className="w-8 h-8 rounded-lg bg-[#E8F5E9] items-center justify-center mr-3 border border-[#C8E6C9]">
                <FontAwesome name="leaf" size={14} color="#388E3C" />
              </View>
              <View className="flex-1">
                <View className="flex-row items-center">
                  <Text className="text-xs font-ibm text-slate-800">ร้านเกษตรวัยเยา</Text>
                  <View className="ml-1.5 bg-[#2E7D32] px-1 rounded">
                    <Text className="text-[8px] font-ibm text-white">เกษตรกรรุ่นใหม่</Text>
                  </View>
                </View>
                <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">
                  ผักไฮโดรโปนิกส์ &amp; ต้นกล้าปลอดสาร
                </Text>
              </View>
            </View>
            <FontAwesome name="chevron-right" size={12} color="#cbd5e1" />
          </TouchableOpacity>
        </View>

        {/* บริการช่วยเหลือ & แชท AI */}
        <View className="mx-3 mt-3 bg-white rounded-xl border border-emerald-50 overflow-hidden shadow-2xs">
          <TouchableOpacity
            onPress={() => router.push('/chat')}
            className="flex-row items-center justify-between p-3.5 border-b border-slate-100 active:bg-slate-50"
          >
            <View className="flex-row items-center">
              <View className="w-6 items-center">
                <FontAwesome name="comments" size={15} color="#2E7D32" />
              </View>
              <View className="ml-2">
                <Text className="text-xs font-ibm text-slate-800">ศูนย์แชท AI ผู้ช่วย &amp; แอดมินหลังบ้าน</Text>
                <Text className="text-[10px] font-ibm text-slate-400">ผู้ช่วยตอบคำถามการเกษตร 24 ชม. ส่งต่อทีมงาน</Text>
              </View>
            </View>
            <FontAwesome name="chevron-right" size={12} color="#cbd5e1" />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/notification' as any)}
            className="flex-row items-center justify-between p-3.5 active:bg-slate-50"
          >
            <View className="flex-row items-center">
              <View className="w-6 items-center">
                <FontAwesome name="bell-o" size={15} color="#2E7D32" />
              </View>
              <View className="ml-2">
                <Text className="text-xs font-ibm text-slate-800">การแจ้งเตือนคำสั่งซื้อ &amp; ผลผลิต</Text>
                <Text className="text-[10px] font-ibm text-slate-400">อัปเดตสถานะจัดส่ง &amp; สิทธิประโยชน์สมาชิก</Text>
              </View>
            </View>
            <FontAwesome name="chevron-right" size={12} color="#cbd5e1" />
          </TouchableOpacity>
        </View>

        {/* เวอร์ชันและบันทึกสำหรับ Dev / AI Training */}
        <View className="mx-3 mt-4 bg-white rounded-xl border border-emerald-50 p-3.5 shadow-2xs">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center flex-1 mr-2">
              <View className="w-9 h-9 rounded-lg bg-[#E8F5E9] items-center justify-center mr-2.5 border border-[#C8E6C9]">
                <FontAwesome name="code-fork" size={16} color="#2E7D32" />
              </View>
              <View className="flex-1">
                <View className="flex-row items-center">
                  <Text className="text-xs font-ibm text-slate-800">PlookPinto</Text>
                  <View className="ml-2 px-1.5 py-0.5 rounded bg-[#E8F5E9] border border-[#A5D6A7]">
                    <Text className="text-[10px] font-ibm text-[#2E7D32]">{APP_VERSION}</Text>
                  </View>
                </View>
                <Text className="text-[10px] font-ibm text-slate-400 mt-0.5" numberOfLines={1}>
                  Organic Agriculture Green Theme &amp; Admin System
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={() => checkUpdate(true)}
              disabled={checkingUpdate}
              className="px-2.5 py-1.5 rounded-lg bg-[#E8F5E9] border border-[#2E7D32]/30 flex-row items-center active:bg-[#d8eed9]"
            >
              {checkingUpdate ? (
                <ActivityIndicator size="small" color="#2E7D32" />
              ) : (
                <>
                  <FontAwesome name="refresh" size={10} color="#2E7D32" style={{ marginRight: 4 }} />
                  <Text className="text-[10px] font-ibm text-[#2E7D32]">ตรวจอัปเดต</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      <BottomNavigation />
    </View>
  );
}
