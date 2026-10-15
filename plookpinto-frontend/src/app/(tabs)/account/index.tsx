import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useState } from 'react';
import { Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import BottomNavigation from '../../../components/BottomNavigation';
import { supabase } from '../../../lib/supabase';

export default function AccountScreen() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [currentUsername, setCurrentUsername] = useState('-');
  const [displayName, setDisplayName] = useState('-');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [userLevel, setUserLevel] = useState('user');
  const [hasUnreadChat, setHasUnreadChat] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const fetchUserDataFromDB = async () => {
        try {
          const token = await SecureStore.getItemAsync('userToken');
          const storedName = await SecureStore.getItemAsync('username'); // Use username or ID reference

          if (token === 'isLoggedIn_True' && storedName) {

            const { data: user, error } = await supabase
              .from('users')
              .select('id, username, level, first_name, last_name, email, phone, address, avatar_url, house_number, village, soi, road, sub_district, district, province, postal_code')
              .eq('username', storedName)
              .maybeSingle();

            if (user && !error) {
              setIsLoggedIn(true);
              setCurrentUsername(user.username);
              setUserLevel(user.level);
              const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ');
              setDisplayName(fullName || user.username);
              setAvatarUrl(user.avatar_url || '');

              await SecureStore.setItemAsync('userLevel', user.level);

              // Check unread chats
              if (user.level === 'admin') {
                const { count } = await supabase
                  .from('messages')
                  .select('id', { count: 'exact', head: true })
                  .eq('sender_type', 'user')
                  .eq('is_read', false);
                setHasUnreadChat(Boolean(count && count > 0));
              } else {
                const { data: conv } = await supabase
                  .from('conversations')
                  .select('id')
                  .eq('user_id', user.id)
                  .maybeSingle();

                if (conv) {
                  const { count } = await supabase
                    .from('messages')
                    .select('id', { count: 'exact', head: true })
                    .eq('conversation_id', conv.id)
                    .in('sender_type', ['admin', 'ai'])
                    .eq('is_read', false);
                  setHasUnreadChat(Boolean(count && count > 0));
                } else {
                  setHasUnreadChat(false);
                }
              }
            } else {
              setIsLoggedIn(false);
              setCurrentUsername('-');
              setDisplayName('-');
              setUserLevel('user');
              setHasUnreadChat(false);
            }

          } else {
            setIsLoggedIn(false);
            setCurrentUsername('-');
            setDisplayName('-');
            setUserLevel('user');
          }
        } catch (error) {
          console.error('Network Error หรือหลังบ้านยังไม่เปิด:', error);
          const backupName = await SecureStore.getItemAsync('username');
          const backupLevel = await SecureStore.getItemAsync('userLevel');
          if (backupName) {
             setIsLoggedIn(true);
             setCurrentUsername(backupName);
             setDisplayName(backupName);
             setUserLevel(backupLevel || 'user');
          }
        }
      };

      fetchUserDataFromDB();
    }, [])
  );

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
            <TouchableOpacity style={{ position: 'relative' }}>
              <FontAwesome name="comment-o" size={21} color="#475569" />
              {hasUnreadChat && (
                <View style={{
                  position: 'absolute', top: -3, right: -4,
                  width: 8, height: 8, borderRadius: 4,
                  backgroundColor: '#ef4444',
                }} />
              )}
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
              <TouchableOpacity className="bg-[#5b8c4d] rounded-xl py-2.5 flex-1 mr-1.5 flex-row items-center justify-center active:bg-[#4a733e]">
                <FontAwesome name="sign-in" size={14} color="white" />
                <Text className="text-xs font-ibm-bold text-white ml-1.5">เข้าสู่ระบบ</Text>
              </TouchableOpacity>
            </Link>

            <Link href="/register" asChild>
              <TouchableOpacity className="bg-white border border-[#5b8c4d] rounded-xl py-2.5 flex-1 ml-1.5 flex-row items-center justify-center active:bg-slate-50">
                <FontAwesome name="user-plus" size={13} color="#5b8c4d" />
                <Text className="text-xs font-ibm-bold text-[#5b8c4d] ml-1.5">สมัครสมาชิก</Text>
              </TouchableOpacity>
            </Link>
          </View>
        ) : (
          <Link href="/account/manage-account" asChild>
            <TouchableOpacity className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 p-4 flex-row items-center active:bg-slate-50">
              <View className="w-16 h-16 rounded-full bg-[#e2edd9] items-center justify-center border-2 border-white overflow-hidden">
                {avatarUrl ? (
                  <Image source={{ uri: avatarUrl }} className="w-full h-full" resizeMode="cover" />
                ) : (
                  <FontAwesome name="user" size={30} color="#5b8c4d" />
                )}
              </View>
              <View className="ml-3 flex-1">
                <Text className="text-base font-ibm-bold text-slate-800" numberOfLines={1}>{displayName}</Text>
                <Text className="text-xs font-ibm-bold text-slate-400 mt-0.5">@{currentUsername} · แตะเพื่อดูโปรไฟล์</Text>
              </View>
              <FontAwesome name="chevron-right" size={14} color="#b1c2a3" />
            </TouchableOpacity>
          </Link>
        )}

        {/* Financial Services */}
        <Text className="mx-4 mt-6 mb-2 text-sm font-ibm-bold text-slate-800">บริการทางการเงิน</Text>
        <View className="flex-row mx-4">
          <Link href="/wallet" asChild>
            <TouchableOpacity className="flex-1 bg-white rounded-xl border border-slate-200 p-3.5 mr-1.5 active:bg-slate-50">
              <View className="mb-2.5">
                <FontAwesome name="credit-card" size={15} color="#5b8c4d" />
              </View>
              <Text className="text-xs font-ibm-bold text-slate-800">MyWallet</Text>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">กระเป๋าเงินของฉัน</Text>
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

        {/* My Purchases */}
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
            const isChat = item.href === '/chat';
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

                <View className="flex-row items-center">
                  {isChat && hasUnreadChat && (
                    <View className="bg-red-500 rounded-full px-2 py-0.5 mr-2">
                      <Text className="text-[10px] font-ibm-bold text-white">ข้อความใหม่</Text>
                    </View>
                  )}
                  <FontAwesome name="chevron-right" size={12} color="#b1c2a3" />
                </View>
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
