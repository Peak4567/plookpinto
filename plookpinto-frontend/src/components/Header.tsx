import { FontAwesome } from '@expo/vector-icons';
import { Link, useRouter } from 'expo-router';
import React from 'react';
import { Image, Text, TouchableOpacity, View } from 'react-native';
import LogoImg from '../assets/images/logo.png';
import { useInbox } from '../context/InboxContext';

export default function Header() {
  const router = useRouter();
  const { unreadCount } = useInbox();
  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <View className="bg-white pt-14 pb-2 px-4">
      {/* Row 1: Logo + Brand + Notification */}
      <View className="flex-row items-center justify-between mb-2">
        <View className="flex-row items-center">
          <View className="w-8 h-8 rounded-xl overflow-hidden mr-2">
            <Image source={LogoImg} className="w-full h-full" resizeMode="contain" />
          </View>
          <Text className="font-ibm-bold text-[#5b8c4d] text-base">plook pinto</Text>
        </View>

        <View className="flex-row items-center" style={{ gap: 16 }}>
          <Link href="/notification" asChild>
            <TouchableOpacity
              style={{ position: 'relative' }}
              accessibilityRole="button"
              accessibilityLabel={unreadCount > 0 ? `การแจ้งเตือน ยังไม่อ่าน ${unreadCount} รายการ` : 'การแจ้งเตือน'}
            >
              <FontAwesome name="bell-o" size={22} color="#475569" />
              {unreadCount > 0 ? (
                <View
                  style={{
                    position: 'absolute', top: -6, right: -8,
                    minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4,
                    backgroundColor: '#dc2626', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <Text className="font-ibm-bold text-white" style={{ fontSize: 9, lineHeight: 11 }}>{badgeText}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          </Link>
          <Link href="/cart" asChild>
            <TouchableOpacity>
              <FontAwesome name="shopping-bag" size={22} color="#475569" />
            </TouchableOpacity>
          </Link>
        </View>
      </View>

      {/* Row 2: Search bar */}
      <TouchableOpacity
        onPress={() => router.push('/search')}
        className="flex-row items-center bg-[#f5f5f5] rounded-xl px-3 py-2.5"
      >
        <FontAwesome name="search" size={14} color="#94a3b8" />
        <Text className="font-ibm text-slate-400 text-sm ml-2 flex-1">ค้นหาสินค้าเกษตร...</Text>
        <View className="h-4 w-px bg-slate-300 mx-2" />
        <FontAwesome name="camera" size={14} color="#94a3b8" />
      </TouchableOpacity>
    </View>
  );
}
