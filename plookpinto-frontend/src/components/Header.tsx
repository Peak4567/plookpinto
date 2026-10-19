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
      borderBottomColor: '#f0f0f0',
    }}>
      {/* Row 1: Logo Brand + Mall Badge + Notification + Cart */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => router.push('/(tabs)/home')}
          style={{ flexDirection: 'row', alignItems: 'center' }}
        >
          <View style={{ width: 30, height: 30, borderRadius: 8, overflow: 'hidden', marginRight: 8 }}>
            <Image source={LogoImg} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
          </View>
          <Text style={{ fontSize: 18, color: '#2E7D32', fontWeight: '500', letterSpacing: -0.3 }}>
            PlookPinto
          </Text>
          <View style={{
            backgroundColor: '#EE4D2D',
            paddingHorizontal: 6,
            paddingVertical: 1.5,
            borderRadius: 4,
            marginLeft: 6,
          }}>
            <Text style={{ color: '#fff', fontSize: 10, fontWeight: '400' }}>Mall</Text>
          </View>
        </TouchableOpacity>

        {/* Action Icons (Notification & Cart with Badges) */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
          {/* Chat Icon Shortcut */}
          <TouchableOpacity onPress={() => router.push('/(tabs)/chat')}>
            <FontAwesome name="commenting-o" size={21} color="#555" />
          </TouchableOpacity>

          {/* Notification with Badge */}
          <Link href="/(tabs)/notification" asChild>
            <TouchableOpacity style={{ position: 'relative' }}>
              <FontAwesome name="bell-o" size={21} color="#555" />
              {unreadCount > 0 && (
                <View style={{
                  position: 'absolute',
                  top: -6,
                  right: -8,
                  minWidth: 16,
                  height: 16,
                  borderRadius: 8,
                  paddingHorizontal: 4,
                  backgroundColor: '#EE4D2D',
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
              <FontAwesome name="shopping-basket" size={21} color="#555" />
              {itemCount > 0 && (
                <View style={{
                  position: 'absolute',
                  top: -6,
                  right: -8,
                  minWidth: 16,
                  height: 16,
                  borderRadius: 8,
                  paddingHorizontal: 4,
                  backgroundColor: '#EE4D2D',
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

      {/* Row 2: Search Bar (Shopee Style Curved Search Input) */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => router.push('/(tabs)/search')}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: '#F5F5F5',
          borderRadius: 20,
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderWidth: 1,
          borderColor: '#EDEDED',
        }}
      >
        <FontAwesome name="search" size={13} color="#EE4D2D" />
        <Text style={{ fontSize: 13, color: '#888', marginLeft: 8, flex: 1, fontWeight: '300' }}>
          ค้นหาในร้านปลูกปิ่นโต, เกษตรวัยเยา, ผักผลไม้สด...
        </Text>
        <FontAwesome name="camera" size={14} color="#999" />
      </TouchableOpacity>
    </View>
  );
}
