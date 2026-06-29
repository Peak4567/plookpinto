import { FontAwesome } from '@expo/vector-icons';
import { Link, usePathname } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

const TABS = [
  { label: 'หน้าแรก',      icon: 'home',          href: '/(tabs)/home'        },
  { label: 'ร้านปลูกปิ่นโต', icon: 'shopping-bag',  href: '/(tabs)/manage-shop' },
  { label: 'แชท',           icon: 'comment-o',     href: '/(tabs)/chat'        },
  { label: 'วิดีโอ',        icon: 'play-circle-o', href: '/(tabs)/video'       },
  { label: 'บัญชี',         icon: 'user-o',        href: '/(tabs)/account'     },
] as const;

export default function BottomNavigation() {
  const pathname = usePathname();

  const isActive = (href: string) => {
    if (href === '/(tabs)/home')        return pathname.includes('/home');
    if (href === '/(tabs)/video')       return pathname.includes('/video');
    if (href === '/(tabs)/manage-shop') return pathname.includes('/manage-shop');
    if (href === '/(tabs)/chat')        return pathname.includes('/chat');
    if (href === '/(tabs)/account')     return pathname.includes('/account');
    return false;
  };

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
        const active = isActive(tab.href);
        return (
          <Link key={tab.label} href={tab.href as any} asChild>
            <TouchableOpacity className="flex-1 items-center" activeOpacity={0.7}>
              <FontAwesome
                name={tab.icon as any}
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
