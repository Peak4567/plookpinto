import { Ionicons } from '@expo/vector-icons';
import { Href, useNavigation, usePathname, useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useInbox } from '../context/InboxContext';
import { colors } from '../theme/tokens';
import { Badge } from './ui/Badge';

// `route` is the screen name in the (tabs) Stack, used to find an already-open instance of the tab.
const TABS: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconActive: React.ComponentProps<typeof Ionicons>['name'];
  href: Href;
  route: string;
  base: string;
  badge?: 'unread';
}[] = [
  { label: 'หน้าแรก', icon: 'home-outline', iconActive: 'home', href: '/(tabs)/home', route: 'home/index', base: '/home' },
  { label: 'ร้านค้า', icon: 'storefront-outline', iconActive: 'storefront', href: '/(tabs)/manage-shop', route: 'manage-shop/index', base: '/manage-shop' },
  { label: 'ข้อความ', icon: 'chatbubble-ellipses-outline', iconActive: 'chatbubble-ellipses', href: '/(tabs)/chat', route: 'chat/index', base: '/chat', badge: 'unread' },
  { label: 'บัญชี', icon: 'person-outline', iconActive: 'person', href: '/(tabs)/account', route: 'account/index', base: '/account' },
];

export default function BottomNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const navigation = useNavigation();
  const { status } = useAuth();
  const { unreadCount } = useInbox();
  const insets = useSafeAreaInsets();

  const isActive = (base: string) => pathname === base || pathname.startsWith(`${base}/`);

  // A tab that is already in the back history is returned to (closing the screens above it)
  // instead of being pushed again, so the stack keeps at most one instance of each tab.
  const goToTab = (tab: (typeof TABS)[number]) => {
    if (isActive(tab.base)) return;
    const openRoutes = navigation.getState()?.routes.map((r) => r.name) ?? [];
    if (openRoutes.includes(tab.route)) router.dismissTo(tab.href);
    else router.push(tab.href);
  };

  const handleAddPress = () => {
    if (status !== 'signedIn') {
      router.push('/login');
      return;
    }
    // `/account/open-shop` already decides approved (-> manage, i.e. can add a product) vs. not yet
    // open (-> application form) without an extra request here.
    router.push('/account/open-shop');
  };

  const firstHalf = TABS.slice(0, 2);
  const secondHalf = TABS.slice(2);

  const renderTab = (tab: (typeof TABS)[number]) => {
    const active = isActive(tab.base);
    const badgeCount = tab.badge === 'unread' ? unreadCount : 0;
    return (
      <TouchableOpacity
        key={tab.label}
        className="flex-1 items-center"
        activeOpacity={0.7}
        onPress={() => goToTab(tab)}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        accessibilityLabel={tab.label}
      >
        <View style={{ position: 'relative' }}>
          <Ionicons name={active ? tab.iconActive : tab.icon} size={22} color={active ? colors.brand : colors.ink4} />
          {badgeCount > 0 && (
            <View style={{ position: 'absolute', top: -8, right: -10 }}>
              <Badge variant="count" value={badgeCount} />
            </View>
          )}
        </View>
        <Text
          className="text-caption mt-1"
          style={{ fontFamily: active ? 'Kanit-Medium' : 'Kanit-Regular', color: active ? colors.brand : colors.ink4 }}
          numberOfLines={1}
        >
          {tab.label}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <View
      className="bg-card border-t border-line flex-row items-center"
      style={{ paddingBottom: Math.max(insets.bottom, 10), paddingTop: 8 }}
      accessibilityRole="tablist"
    >
      {firstHalf.map(renderTab)}

      <View className="flex-1 items-center">
        <TouchableOpacity
          onPress={handleAddPress}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="ลงขาย"
          className="bg-brand rounded-full items-center justify-center"
          style={{ width: 48, height: 48, marginTop: -22, elevation: 3, shadowColor: colors.ink, shadowOpacity: 0.15, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } }}
        >
          <Ionicons name="add" size={26} color={colors.card} />
        </TouchableOpacity>
        <Text className="text-caption mt-1" style={{ color: colors.ink4 }} numberOfLines={1}>
          ลงขาย
        </Text>
      </View>

      {secondHalf.map(renderTab)}
    </View>
  );
}
