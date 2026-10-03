import { FontAwesome } from '@expo/vector-icons';
import { Link, usePathname } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

const TABS: { label: string; icon: React.ComponentProps<typeof FontAwesome>['name']; href: Parameters<typeof Link>[0]['href']; base: string }[] = [
  { label: 'หน้าแรก',      icon: 'home',          href: '/(tabs)/home',        base: '/home' },
  { label: 'ร้านปลูกปิ่นโต', icon: 'shopping-bag',  href: '/(tabs)/manage-shop', base: '/manage-shop' },
  { label: 'แชท',           icon: 'comment-o',     href: '/(tabs)/chat',        base: '/chat' },
  { label: 'วิดีโอ',        icon: 'play-circle-o', href: '/(tabs)/video',       base: '/video' },
  { label: 'บัญชี',         icon: 'user-o',        href: '/(tabs)/account',     base: '/account' },
];

export default function BottomNavigation() {
  const pathname = usePathname();

  const isActive = (base: string) => pathname === base || pathname.startsWith(`${base}/`);

  return (
    <View style={{
      backgroundColor: '#fff',
      borderTopWidth: 1,
      borderTopColor: '#f0f0f0',
      flexDirection: 'row',
      paddingBottom: 16,
      paddingTop: 10,
    }}>
      {TABS.map((tab) => {
        const active = isActive(tab.base);
        return (
          <Link key={tab.label} href={tab.href} asChild>
            <TouchableOpacity className="flex-1 items-center" activeOpacity={0.7}>
              <FontAwesome
                name={tab.icon}
                size={22}
                color={active ? '#5b8c4d' : '#94a3b8'}
              />
              <Text
                style={{
                  fontFamily: active ? 'IBM-Bold' : 'IBM-Regular',
                  fontSize: 9,
                  marginTop: 3,
                  color: active ? '#5b8c4d' : '#94a3b8',
                }}
                numberOfLines={1}
              >
                {tab.label}
              </Text>
              {active && (
                <View style={{
                  width: 4, height: 4, borderRadius: 2,
                  backgroundColor: '#5b8c4d', marginTop: 2,
                }} />
              )}
            </TouchableOpacity>
          </Link>
        );
      })}
    </View>
  );
}
