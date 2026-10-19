import { FontAwesome } from '@expo/vector-icons';
import { Href, useNavigation, usePathname, useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useCart } from '../context/CartContext';
import { useInbox } from '../context/InboxContext';

const TABS: { label: string; icon: React.ComponentProps<typeof FontAwesome>['name']; href: Href; route: string; base: string; badgeKey?: 'cart' | 'chat' }[] = [
  { label: 'หน้าแรก',       icon: 'home',          href: '/(tabs)/home',        route: 'home/index',        base: '/home' },
  { label: 'ร้านปลูกปิ่นโต',  icon: 'shopping-bag',  href: '/(tabs)/manage-shop', route: 'manage-shop/index', base: '/manage-shop' },
  { label: 'แชท AI/ช่วย',   icon: 'comments-o',    href: '/(tabs)/chat',        route: 'chat/index',        base: '/chat', badgeKey: 'chat' },
  { label: 'ตะกร้า',         icon: 'shopping-cart', href: '/(tabs)/cart',        route: 'cart/index',        base: '/cart', badgeKey: 'cart' },
  { label: 'ฉัน',           icon: 'user-o',        href: '/(tabs)/account',     route: 'account/index',     base: '/account' },
];

export default function BottomNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const navigation = useNavigation();
  const { totalQty: itemCount = 0 } = useCart();
  const { unreadCount } = useInbox();

  const isActive = (base: string) => pathname === base || pathname.startsWith(`${base}/`);

  const goToTab = (tab: (typeof TABS)[number]) => {
    if (isActive(tab.base)) return;
    const openRoutes = navigation.getState()?.routes.map((r) => r.name) ?? [];
    if (openRoutes.includes(tab.route)) router.dismissTo(tab.href);
    else router.push(tab.href);
  };

  return (
    <View style={{
      backgroundColor: '#ffffff',
      borderTopWidth: 1,
      borderTopColor: '#E8F5E9',
      flexDirection: 'row',
      paddingBottom: 16,
      paddingTop: 8,
      shadowColor: '#2E7D32',
      shadowOffset: { width: 0, height: -2 },
      shadowOpacity: 0.05,
      shadowRadius: 4,
      elevation: 4,
    }}>
      {TABS.map((tab) => {
        const active = isActive(tab.base);
        const badgeNumber = tab.badgeKey === 'cart' ? itemCount : tab.badgeKey === 'chat' ? 0 : 0;

        return (
          <TouchableOpacity
            key={tab.label}
            style={{ flex: 1, alignItems: 'center', position: 'relative' }}
            activeOpacity={0.7}
            onPress={() => goToTab(tab)}
          >
            <View style={{ position: 'relative' }}>
              <FontAwesome
                name={tab.icon}
                size={21}
                color={active ? '#2E7D32' : '#7A9A7E'}
              />
              {badgeNumber > 0 && (
                <View style={{
                  position: 'absolute',
                  top: -5,
                  right: -9,
                  minWidth: 15,
                  height: 15,
                  borderRadius: 7.5,
                  backgroundColor: '#2E7D32',
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: 3,
                }}>
                  <Text style={{ color: '#fff', fontSize: 9, fontWeight: '400', lineHeight: 11 }}>
                    {badgeNumber > 99 ? '99+' : badgeNumber}
                  </Text>
                </View>
              )}
            </View>
            <Text
              style={{
                fontFamily: 'Kanit-Regular',
                fontSize: 10,
                marginTop: 3,
                fontWeight: active ? '500' : '300',
                color: active ? '#2E7D32' : '#6A8B6E',
              }}
              numberOfLines={1}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
