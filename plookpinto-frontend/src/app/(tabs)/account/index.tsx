import { FontAwesome } from '@expo/vector-icons';
import { Link } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useAppUpdate } from '../../../components/AppUpdateGate';
import BottomNavigation from '../../../components/BottomNavigation';
import { useAuth } from '../../../context/AuthContext';
import { getCurrentAppVersion } from '../../../lib/appUpdate';

export default function AccountScreen() {
  // Identity comes from the server-verified profile (get_my_profile), never from SecureStore.
  const { status, profile } = useAuth();
  const { checking: checkingUpdate, checkUpdate } = useAppUpdate();
  const currentAppVersion = getCurrentAppVersion();
  const isLoggedIn = status === 'signedIn' && profile !== null;
  const currentUsername = profile?.username ?? '-';
  const displayName = profile
    ? [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.username
    : "-";
  const avatarUrl = profile?.avatar_url ?? "";
  const userLevel = profile?.level ?? "user";

  const menuItems: { id: number; title: string; icon: any; href: string }[] = [
    { id: 1, title: 'เปิดร้านค้า', icon: 'shopping-bag', href: '/account/open-shop' },
    { id: 2, title: 'ไลฟ์ และวิดีโอ', icon: 'video-camera', href: '/video' },
    { id: 3, title: 'ศูนย์ช่วยเหลือ', icon: 'support', href: '/help-center' },
    { id: 4, title: 'แชทกับเรา', icon: 'comments', href: '/chat' },
  ];

  const purchaseItems: { id: number; title: string; icon: any; status?: string }[] = [
    { id: 1, title: 'ประวัติการซื้อ', icon: 'file-text-o' },
    { id: 2, title: 'ที่ต้องชำระ', icon: 'hourglass-half', status: 'pending' },
    { id: 3, title: 'ที่ต้องจัดส่ง', icon: 'archive', status: 'toShip' },
    { id: 4, title: 'ที่ต้องได้รับ', icon: 'truck', status: 'toReceive' },
    { id: 5, title: 'ให้คะแนน', icon: 'star-o', status: 'toRate' },
    { id: 6, title: 'อื่นๆ', icon: 'ellipsis-h', status: 'other' },
  ];

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-3 flex-row items-center justify-between border-b border-slate-100">
        <Text className="text-xl font-ibm-bold text-[#5b8c4d]">บัญชีของฉัน</Text>

        <View className="flex-row items-center" style={{ gap: 18 }}>
          <Link href="/chat" asChild>
            <TouchableOpacity>
              <FontAwesome name="comment-o" size={21} color="#475569" />
            </TouchableOpacity>
          </Link>
          <Link href="/cart" asChild>
            <TouchableOpacity>
              <FontAwesome name="shopping-bag" size={21} color="#475569" />
            </TouchableOpacity>
          </Link>
          <Link href="/account/settings" asChild>
            <TouchableOpacity>
              <FontAwesome name="cog" size={23} color="#475569" />
            </TouchableOpacity>
          </Link>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 20 }}
        showsVerticalScrollIndicator={false}
      >

        {!isLoggedIn ? (
          <View className="flex-row mx-4 mt-4 justify-between">
            <Link href="/login" asChild>
              <TouchableOpacity className="bg-[#5b8c4d] rounded-2xl py-3 flex-1 mr-1.5 flex-row items-center justify-center active:bg-[#4a733e] shadow-sm">
                <FontAwesome name="sign-in" size={14} color="white" />
                <Text className="text-xs font-ibm-bold text-white ml-1.5">เข้าสู่ระบบ</Text>
              </TouchableOpacity>
            </Link>

            <Link href="/register" asChild>
              <TouchableOpacity className="bg-white border border-[#5b8c4d] rounded-2xl py-3 flex-1 ml-1.5 flex-row items-center justify-center active:bg-slate-50 shadow-sm">
                <FontAwesome name="user-plus" size={13} color="#5b8c4d" />
                <Text className="text-xs font-ibm-bold text-[#5b8c4d] ml-1.5">สมัครสมาชิก</Text>
              </TouchableOpacity>
            </Link>
          </View>
        ) : (
          <>
            <Link href="/account/manage-account" asChild>
              <TouchableOpacity className="mx-4 mt-4 bg-white rounded-2xl border border-slate-200/90 p-4 flex-row items-center active:bg-slate-50 shadow-sm">
                <View className="w-16 h-16 rounded-full bg-[#e2edd9] items-center justify-center border-2 border-emerald-500/20 overflow-hidden">
                  {avatarUrl ? (
                    <Image source={{ uri: avatarUrl }} className="w-full h-full" resizeMode="cover" />
                  ) : (
                    <FontAwesome name="user" size={30} color="#5b8c4d" />
                  )}
                </View>
                <View className="ml-3 flex-1">
                  <View className="flex-row items-center flex-wrap">
                    <Text className="text-base font-ibm-bold text-slate-800" numberOfLines={1}>{displayName}</Text>
                    {userLevel === 'admin' ? (
                      <View className="ml-2 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300">
                        <Text className="text-[10px] font-ibm-bold text-amber-700">แอดมิน</Text>
                      </View>
                    ) : (
                      <View className="ml-2 px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300">
                        <Text className="text-[10px] font-ibm-bold text-emerald-700">สมาชิก</Text>
                      </View>
                    )}
                  </View>
                  <Text className="text-xs font-ibm text-slate-400 mt-0.5">@{currentUsername}</Text>
                  {profile?.phone ? (
                    <View className="flex-row items-center mt-1">
                      <FontAwesome name="check-circle" size={11} color="#059669" />
                      <Text className="text-[11px] font-ibm-bold text-emerald-700 ml-1">{profile.phone} (ยืนยัน OTP แล้ว)</Text>
                    </View>
                  ) : (
                    <View className="flex-row items-center mt-1">
                      <FontAwesome name="exclamation-circle" size={11} color="#d97706" />
                      <Text className="text-[11px] font-ibm text-amber-600 ml-1">ยังไม่ระบุเบอร์โทร / OTP</Text>
                    </View>
                  )}
                </View>
                <FontAwesome name="chevron-right" size={14} color="#b1c2a3" />
              </TouchableOpacity>
            </Link>

            {/* Quick Address Card */}
            <Link href="/account/manage-account" asChild>
              <TouchableOpacity className="mx-4 mt-2.5 bg-white rounded-2xl border border-slate-200/90 p-3 flex-row items-center active:bg-slate-50 shadow-sm">
                <View className="w-8 h-8 rounded-xl bg-emerald-50 items-center justify-center mr-2.5">
                  <FontAwesome name="map-marker" size={15} color="#5b8c4d" />
                </View>
                <View className="flex-1">
                  <Text className="text-xs font-ibm-bold text-slate-700">ที่อยู่จัดส่งสินค้า</Text>
                  <Text className="text-[11px] font-ibm text-slate-500 mt-0.5" numberOfLines={1}>
                    {[
                      profile?.address?.house_number,
                      profile?.address?.sub_district,
                      profile?.address?.district,
                      profile?.address?.province,
                      profile?.address?.postal_code,
                    ].filter(Boolean).join(' ') || 'แตะเพื่อเพิ่มที่อยู่จัดส่งโดยละเอียด'}
                  </Text>
                </View>
                <Text className="text-[11px] font-ibm-bold text-[#5b8c4d]">จัดการ</Text>
              </TouchableOpacity>
            </Link>
          </>
        )}

        {/* บริการทางการเงิน */}
        <Text className="mx-4 mt-6 mb-2 text-sm font-ibm-bold text-slate-800">บริการทางการเงิน</Text>
        <View className="flex-row mx-4">
          <Link href={"/account/bank-account" as any} asChild>
            <TouchableOpacity className="flex-1 bg-white rounded-xl border border-slate-200 p-3.5 mr-1.5 active:bg-slate-50">
              <View className="mb-2.5">
                <FontAwesome name="university" size={15} color="#5b8c4d" />
              </View>
              <Text className="text-xs font-ibm-bold text-slate-800">บัญชีธนาคาร</Text>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">รับเงิน/รับเงินคืน</Text>
            </TouchableOpacity>
          </Link>

          <Link href="/promotions" asChild>
            <TouchableOpacity className="flex-1 bg-white rounded-xl border border-slate-200 p-3.5 ml-1.5 active:bg-slate-50">
              <View className="mb-2.5">
                <FontAwesome name="gift" size={15} color="#d97706" />
              </View>
              <Text className="text-xs font-ibm-bold text-slate-800">โปรโมชั่น &amp; แคมเปญ</Text>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">คูปองและส่วนลด</Text>
            </TouchableOpacity>
          </Link>
        </View>

        {/* การซื้อของฉัน */}
        <View className="mx-4 mt-5 flex-row items-center justify-between">
          <Text className="text-sm font-ibm-bold text-slate-800">การซื้อของฉัน</Text>
          <Link href="/history" asChild>
            <TouchableOpacity className="flex-row items-center">
              <Text className="text-[11px] font-ibm-bold text-[#5b8c4d]">ดูทั้งหมด</Text>
              <FontAwesome name="chevron-right" size={10} color="#5b8c4d" style={{ marginLeft: 3 }} />
            </TouchableOpacity>
          </Link>
        </View>

        <View className="mx-4 mt-2 bg-white rounded-xl border border-slate-200 flex-row flex-wrap py-3">
          {purchaseItems.map((item) => (
            <Link
              key={item.id}
              href={item.status ? { pathname: '/history', params: { status: item.status } } : '/history'}
              asChild
            >
              <TouchableOpacity className="w-1/3 items-center py-2.5 active:opacity-70">
                <FontAwesome name={item.icon} size={17} color="#5b8c4d" />
                <Text className="text-[10px] font-ibm-bold text-slate-600 mt-1.5 text-center">
                  {item.title}
                </Text>
              </TouchableOpacity>
            </Link>
          ))}
        </View>

        <Text className="mx-4 mt-6 mb-2 text-sm font-ibm-bold text-slate-800">อื่นๆ</Text>
        <View className="mx-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
          {menuItems.map((item, index) => {
            const Content = (
              <TouchableOpacity
                key={item.id}
                className={`flex-row items-center justify-between p-3.5 active:bg-slate-50 ${
                  index !== menuItems.length - 1 ? 'border-b border-slate-100' : ''
                }`}
              >
                <View className="flex-row items-center">
                  <View className="w-6 items-center">
                    <FontAwesome name={item.icon as any} size={16} color="#5b8c4d" />
                  </View>
                  <Text className="text-xs font-ibm-bold text-slate-800 ml-2">
                    {item.title}
                  </Text>
                </View>
                <FontAwesome name="chevron-right" size={12} color="#b1c2a3" />
              </TouchableOpacity>
            );

            return item.href ? (
              <Link href={item.href as any} asChild key={item.id}>
                {Content}
              </Link>
            ) : (
              <React.Fragment key={item.id}>
                {Content}
              </React.Fragment>
            );
          })}
        </View>

        {/* ระบบและเวอร์ชันแอปพลิเคชัน */}
        <View className="mx-4 mt-4 bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-sm">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center flex-1 mr-2">
              <View className="w-10 h-10 rounded-xl bg-emerald-50 items-center justify-center mr-3 border border-emerald-100">
                <FontAwesome name="mobile" size={20} color="#5b8c4d" />
              </View>
              <View className="flex-1">
                <View className="flex-row items-center">
                  <Text className="text-xs font-ibm-bold text-slate-800">PlookPinto</Text>
                  <View className="ml-2 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200">
                    <Text className="text-[10px] font-ibm-bold text-[#5b8c4d]">v{currentAppVersion}</Text>
                  </View>
                </View>
                <Text className="text-[10px] font-ibm text-slate-400 mt-0.5" numberOfLines={1}>
                  ระบบอัปเดตอัตโนมัติ (OTA &amp; Version Sync)
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={() => checkUpdate(true)}
              disabled={checkingUpdate}
              activeOpacity={0.7}
              className="px-3 py-2 rounded-xl bg-[#eaf4e2] border border-[#5b8c4d]/20 flex-row items-center active:bg-[#dbebd1]"
            >
              {checkingUpdate ? (
                <ActivityIndicator size="small" color="#5b8c4d" />
              ) : (
                <>
                  <FontAwesome name="refresh" size={11} color="#5b8c4d" style={{ marginRight: 5 }} />
                  <Text className="text-[11px] font-ibm-bold text-[#5b8c4d]">ตรวจอัปเดต</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {isLoggedIn && (userLevel === 'staff' || userLevel === 'admin') && (
          <View className="mx-4 mt-4">
            <Link href={"/staff" as any} asChild>
              <TouchableOpacity className="bg-white rounded-xl py-3.5 items-center justify-center border border-slate-200 active:bg-slate-50">
                <Text className="text-xs font-ibm-bold text-slate-700 tracking-wide">งานทีมงาน</Text>
              </TouchableOpacity>
            </Link>
          </View>
        )}

        {isLoggedIn && userLevel === 'admin' && (
          <View className="mx-4 mt-4">
            <Link href="/admin" asChild>
              <TouchableOpacity className="bg-white rounded-xl py-3.5 items-center justify-center border border-slate-200 active:bg-slate-50">
                <Text className="text-xs font-ibm-bold text-slate-700 tracking-wide">เข้าสู่ระบบสั่งการแอดมิน</Text>
              </TouchableOpacity>
            </Link>
          </View>
        )}
      </ScrollView>

      <BottomNavigation />
    </View>
  );
}
