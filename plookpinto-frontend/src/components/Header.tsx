// beta-v.1.0.0: Pure Agriculture Green Organic Header
import { FontAwesome } from '@expo/vector-icons';
import { Link, useRouter } from 'expo-router';
import React from 'react';
import { Image, Text, TouchableOpacity, View } from 'react-native';
import LogoImg from '../assets/images/logo.png';
import { useCart } from '../context/CartContext';
import { useInbox } from '../context/InboxContext';

export default function Header() {
  const router = useRouter();
  const { unreadCount } = useInbox();
  const { totalQty: itemCount = 0 } = useCart();
  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);
  const cartBadgeText = itemCount > 99 ? '99+' : String(itemCount);

  return (
    <View style={{
      backgroundColor: '#ffffff',
      paddingTop: 52,
      paddingBottom: 10,
      paddingHorizontal: 16,
      borderBottomWidth: 1,
      borderBottomColor: '#E8F5E9',
    }}>
      {/* Row 1: Logo Brand + Organic Agriculture Badge + Notification + Cart */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => router.push('/(tabs)/home')}
          style={{ flexDirection: 'row', alignItems: 'center' }}
        >
          <View style={{ width: 32, height: 32, borderRadius: 10, overflow: 'hidden', marginRight: 8, backgroundColor: '#E8F5E9', padding: 2 }}>
            <Image source={LogoImg} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
          </View>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ fontSize: 18, color: '#2E7D32', fontWeight: '400', letterSpacing: -0.3 }}>
                ปลูกปิ่นโต
              </Text>
              <View style={{
                backgroundColor: '#E8F5E9',
                borderWidth: 1,
                borderColor: '#A5D6A7',
                paddingHorizontal: 6,
                paddingVertical: 1.5,
                borderRadius: 4,
                marginLeft: 6,
              }}>
                <Text style={{ color: '#2E7D32', fontSize: 10, fontWeight: '400' }}>เกษตรอินทรีย์</Text>
              </View>
            </View>
            <Text style={{ fontSize: 10, color: '#4CAF50', fontWeight: '300' }}>ส่งตรงจากแปลงเกษตรกรสู่ปิ่นโตคุณ</Text>
          </View>
        </TouchableOpacity>

        {/* Action Icons (Notification & Cart with Badges in Agriculture Green) */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
          {/* Chat Icon Shortcut */}
          <TouchableOpacity onPress={() => router.push('/(tabs)/chat')}>
            <FontAwesome name="commenting-o" size={21} color="#2E7D32" />
          </TouchableOpacity>

          {/* Notification with Badge */}
          <Link href="/(tabs)/notification" asChild>
            <TouchableOpacity style={{ position: 'relative' }}>
              <FontAwesome name="bell-o" size={21} color="#2E7D32" />
              {unreadCount > 0 && (
                <View style={{
                  position: 'absolute',
                  top: -6,
                  right: -8,
                  minWidth: 16,
                  height: 16,
                  borderRadius: 8,
                  paddingHorizontal: 4,
                  backgroundColor: '#2E7D32',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <Text style={{ color: '#fff', fontSize: 9, fontWeight: '400', lineHeight: 11 }}>
                    {badgeText}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </Link>

          {/* Cart with Badge */}
          <Link href="/(tabs)/cart" asChild>
            <TouchableOpacity style={{ position: 'relative' }}>
              <FontAwesome name="shopping-basket" size={21} color="#2E7D32" />
              {itemCount > 0 && (
                <View style={{
                  position: 'absolute',
                  top: -6,
                  right: -8,
                  minWidth: 16,
                  height: 16,
                  borderRadius: 8,
                  paddingHorizontal: 4,
                  backgroundColor: '#2E7D32',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <Text style={{ color: '#fff', fontSize: 9, fontWeight: '400', lineHeight: 11 }}>
                    {cartBadgeText}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </Link>
        </View>
      </View>

      {/* Row 2: Search Bar in Soft Green Organic Theme */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => router.push('/(tabs)/search')}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: '#F1F8F2',
          borderRadius: 20,
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderWidth: 1,
          borderColor: '#C8E6C9',
        }}
      >
        <FontAwesome name="search" size={13} color="#2E7D32" />
        <Text style={{ fontSize: 13, color: '#4A6B4E', marginLeft: 8, flex: 1, fontWeight: '300' }}>
          ค้นหาผัก ผลไม้ปลอดสาร ร้านปลูกปิ่นโต, เกษตรวัยเยา...
        </Text>
        <FontAwesome name="leaf" size={13} color="#81C784" />
      </TouchableOpacity>
    </View>
  );
}
