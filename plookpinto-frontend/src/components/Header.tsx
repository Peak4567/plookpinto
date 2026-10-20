import { FontAwesome } from '@expo/vector-icons';
import { Link, useRouter } from 'expo-router';
import React from 'react';
import { Image, Text, TouchableOpacity, View } from 'react-native';
import LogoImg from '../assets/images/logo.png';
import { useCart } from '../context/CartContext';
import { useInbox } from '../context/InboxContext';

function CountBadge({ text, color }: { text: string; color: string }) {
  return (
    <View
      style={{
        position: 'absolute', top: -6, right: -8,
        minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4,
        backgroundColor: color, alignItems: 'center', justifyContent: 'center',
      }}
    >
      <Text className="font-ibm-bold text-white" style={{ fontSize: 9, lineHeight: 11 }}>{text}</Text>
    </View>
  );
}

export default function Header() {
  const router = useRouter();
  const { unreadCount } = useInbox();
  const { totalQty: itemCount } = useCart();
  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);
  const cartBadgeText = itemCount > 99 ? '99+' : String(itemCount);

  return (
    <View className="bg-white pt-14 pb-3 px-4 border-b border-plook-light">
      {/* Row 1: Logo + Brand + Notification + Cart */}
      <View className="flex-row items-center justify-between mb-3">
        <View className="flex-row items-center">
          <View className="w-8 h-8 rounded-xl overflow-hidden mr-2 bg-plook-light p-0.5">
            <Image source={LogoImg} className="w-full h-full" resizeMode="contain" />
          </View>
          <Text className="font-ibm-bold text-plook-primary text-base">ปลูกปิ่นโต</Text>
          <View className="ml-1.5 px-1.5 rounded border border-plook-mint bg-plook-light">
            <Text className="font-ibm text-[10px] text-plook-primary">เกษตรอินทรีย์</Text>
          </View>
        </View>

        <View className="flex-row items-center" style={{ gap: 16 }}>
          <Link href="/notification" asChild>
            <TouchableOpacity
              style={{ position: 'relative' }}
              accessibilityRole="button"
              accessibilityLabel={unreadCount > 0 ? `การแจ้งเตือน ยังไม่อ่าน ${unreadCount} รายการ` : 'การแจ้งเตือน'}
            >
              <FontAwesome name="bell-o" size={22} color="#2E7D32" />
              {unreadCount > 0 ? <CountBadge text={badgeText} color="#dc2626" /> : null}
            </TouchableOpacity>
          </Link>
          <Link href="/cart" asChild>
            <TouchableOpacity
              style={{ position: 'relative' }}
              accessibilityRole="button"
              accessibilityLabel={itemCount > 0 ? `ตะกร้าสินค้า ${itemCount} รายการ` : 'ตะกร้าสินค้า'}
            >
              <FontAwesome name="shopping-basket" size={22} color="#2E7D32" />
              {itemCount > 0 ? <CountBadge text={cartBadgeText} color="#2E7D32" /> : null}
            </TouchableOpacity>
          </Link>
        </View>
      </View>

      {/* Row 2: Search bar */}
      <TouchableOpacity
        onPress={() => router.push('/search')}
        className="flex-row items-center bg-plook-soft border border-plook-mint rounded-xl px-3 py-2.5"
      >
        <FontAwesome name="search" size={14} color="#2E7D32" />
        <Text className="font-ibm text-slate-500 text-sm ml-2 flex-1">ค้นหาสินค้าเกษตร...</Text>
      </TouchableOpacity>
    </View>
  );
}
