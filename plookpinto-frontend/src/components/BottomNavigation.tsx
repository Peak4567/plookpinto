import { FontAwesome } from '@expo/vector-icons';
import { Href, useNavigation, usePathname, useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

// `route` is the screen name in the (tabs) Stack, used to find an already-open instance of the tab.
const TABS: { label: string; icon: React.ComponentProps<typeof FontAwesome>['name']; href: Href; route: string; base: string }[] = [
  { label: 'หน้าแรก',      icon: 'home',          href: '/(tabs)/home',        route: 'home/index',        base: '/home' },
  { label: 'ร้านปลูกปิ่นโต', icon: 'shopping-bag',  href: '/(tabs)/manage-shop', route: 'manage-shop/index', base: '/manage-shop' },
  { label: 'แชท',           icon: 'comment-o',     href: '/(tabs)/chat',        route: 'chat/index',        base: '/chat' },
  { label: 'วิดีโอ',        icon: 'play-circle-o', href: '/(tabs)/video',       route: 'video/index',       base: '/video' },
  { label: 'บัญชี',         icon: 'user-o',        href: '/(tabs)/account',     route: 'account/index',     base: '/account' },
];

export default function BottomNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const navigation = useNavigation();

  const isActive = (base: string) => pathname === base || pathname.startsWith(`${base}/`);

  // A tab that is already in the back history is returned to (closing the screens above it)
  // instead of being pushed again, so the stack keeps at most one instance of each tab.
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
      paddingTop: 10,
    }}>
      {TABS.map((tab) => {
        const active = isActive(tab.base);
        return (
          <TouchableOpacity key={tab.label} className="flex-1 items-center" activeOpacity={0.7} onPress={() => goToTab(tab)}>
            <FontAwesome
              name={tab.icon}
              size={22}
              color={active ? '#2E7D32' : '#7A9A7E'}
            />
            <Text
              style={{
                fontFamily: active ? 'IBM-Bold' : 'IBM-Regular',
                fontSize: 9,
                marginTop: 3,
                color: active ? '#2E7D32' : '#6A8B6E',
              }}
              numberOfLines={1}
            >
              {tab.label}
            </Text>
            {active && (
              <View style={{
                width: 4, height: 4, borderRadius: 2,
                backgroundColor: '#2E7D32', marginTop: 2,
              }} />
            )}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
